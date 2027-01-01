# Runbook: the activity heatmap Docker stack

One image, two services (ADR-6): a long-running `api` reader and an
on-demand `importer`, sharing the `activity-data` volume. All commands are
run from this `deploy/` directory with a compose v2-capable Docker CLI.

## First-time setup

1. Copy the documented example and fill it in:

   ```sh
   cp .env.example .env
   ```

   Edit `.env`: replace every `REPLACE-ME` placeholder with the real
   host-side value (the opencode data directory, the Agent-tool data
   directory, the Agent-tool database filename inside its read-only mount,
   and the Chat-tool's existing named-volume name). `.env` is git-ignored —
   real host paths and account names never leave this file. Required
   variables left unset make compose refuse to start the container before
   any code runs.

2. Build the single image from `backend/` (API entry point, importer entry
   point and the versioned task-rules config are all baked in):

   ```sh
   docker compose build
   ```

## Start the public reader

```sh
docker compose up -d api
```

`api` serves `GET /activity` (and `OPTIONS` for CORS preflight) on
`127.0.0.1:${API_PORT}` only, reading `activity.db` from the shared volume.
It has no tool-data mount: the public-facing process can never read the
tool logs.

## Run the daily import

```sh
docker compose run --rm importer
```

This is the single daily import command — the exact command US-14's
scheduler wrapper will call. The `importer` service is profile-gated, so
`docker compose up` never starts it; `docker compose run` auto-enables its
profile (compose v2). It exits 0 with a one-line summary of counts and
dates, or 1 after a failed run (zero partial rows; the next run's sliding
window recovers). It opens no listener and publishes no port.

## Daily schedule (Agent-tool registration)

Nothing in this repository keeps time: the schedule belongs entirely to the
owner's Agent-tool (ADR-6). Register one job there that runs the wrapper
script in this directory — and only that script:

```sh
deploy/run-import.sh
```

- **When:** once daily, shortly after midnight `Asia/Singapore` — the site's
  zone, not the host's. The minute is the owner's choice (`00:15 SGT` is the
  worked example here). The script does no time arithmetic of its own, so any
  minute works.
- **What the agent receives:** the command's exit code and the importer's one
  already-sanitised summary line (counts and dates only), plus a single
  `wrapper:exit=<code>` line on stderr when the run failed. No database path,
  no row content and no container detail — that is the whole report.
- **What the script may do:** nothing else. It cds to its own directory, runs
  the single importer command of the section above exactly once, never
  forwards its own arguments and names no other executable, so the scheduler
  that calls it gains no general Docker access. That narrowness is the reason
  the wrapper exists.
- **A failed day:** the run leaves an `import_run` row with status `failed`
  and a sanitised error while the `activity.db` already in the volume keeps
  being served. The next day's run reads back at least seven days, so one
  missed night re-imports itself; no manual step is needed.
- **Daily budget:** the run's wall time belongs inside NFR-3's one minute. A
  run that takes clearly longer is worth a look at the tool databases it reads.

The script changes into its own directory before it runs anything, so compose
finds its file and `.env` whatever working directory the scheduler starts it
from; register it by the repo-relative path above (or its absolute equivalent
on the owner's host).

## One-off backfill and reclassify (operator timing)

US-15 ships two on-demand commands beside the daily import: the first-run
`import:backfill` (history load) and `import:reclassify` (re-run the current
task rules over the stored span). Both write the same `activity.db` as the
daily import and follow the same single-writer discipline (ADR-7 Concurrency).

- **When:** run them **outside the US-14 daily window** — not in the minutes
  around the scheduled `deploy/run-import.sh` run shortly after midnight
  `Asia/Singapore`. Nothing in the stack coordinates the two kinds of run: an
  import and a reclassify overlapping means two writers on one
  `activity.db`, which both designs forbid. Pick a minute the schedule never
  uses. The daily schedule itself is unchanged and stays the owner's
  Agent-tool job (section above).
- **How:** through the compose `importer` service (ADR-6) — same image, same
  read-only tool mounts, same environment; only the entry point and flags
  change. From `deploy/`:

  ```sh
  docker compose run --rm importer \
    node dist/import/backfillCli.js \
    --tool opencode --db /tool-data/opencode/${OPENCODE_DB_FILENAME:-opencode.db} \
    --tool agent-tool --db /tool-data/agent/${AGENT_TOOL_DB_FILENAME}
  ```

  ```sh
  docker compose run --rm importer \
    node dist/import/reclassifyCli.js \
    --tool opencode --db /tool-data/opencode/${OPENCODE_DB_FILENAME:-opencode.db} \
    --tool agent-tool --db /tool-data/agent/${AGENT_TOOL_DB_FILENAME}
  ```

  Reclassify reads the same versioned task-rules config as the daily import
  (`TASK_RULES_CONFIG_PATH`, or a `--rules-config <path-in-container>` flag
  that takes precedence over it) — point it at a rules file already visible
  inside the importer container. It never writes that file.
- **What you report back:** the command's exit code and its single sanitised
  summary line — counts, window dates and day list, plus ` wall_ms=` and,
  for a reclassify that aged rows, ` sources_aged=` as a bare `name=number`.
  Counts and shapes only: no row content, no config content, no database
  path ever appears in the output.
- **What is safe to repeat:** a second backfill over the same window changes
  0 rows, and a second reclassify under unchanged rules changes 0 rows; both
  are safe to rerun after a failure. A malformed rules config makes
  reclassify exit 1 with one line naming the config file and the failure
  kind — before it opens `activity.db`, so a refused run changes nothing.

## Activity database backups (US-21)

After every **successful import** run the importer writes exactly one verified
copy of `activity.db` to a destination **outside** the `activity-data` volume,
through SQLite's own online-backup route (the same `.backup` path the owner's
host probes use) — never a raw file copy of a live WAL database. The copy is
then opened read-only and has to answer the integrity check with `ok` before
it counts. A reclassify run never backs up, and a failed import run touches
no backup at all: the step runs only after the run has committed.

- **Destination.** Two variables, one per side:
  - `ACTIVITY_BACKUP_DIR_HOST` (compose side, **required**, in the git-ignored
    `.env`): the host directory the copies land in, outside the volume. compose
    mounts it into the importer at the fixed container path `/backup`, which is
    where the step writes; unset, compose refuses to start an importer run.
  - `ACTIVITY_BACKUP_DIR` (process side): the destination for
    compose-independent runs and tests. It overrides nothing in compose — the
    container's destination is the `/backup` mount, present exactly when the
    host directory is mounted there. Unset and unmounted, the step is simply
    not configured: no copy, and the summary line stays as it is today.
- **Retention:** the seven newest copies the step created itself, named
  `activity-<UTC date-time>-<run id>.db` (e.g.
  `activity-20261127T160000Z-000042.db`) so the name order is the chronological
  order. Anything older than the seventh is removed, oldest first, and only
  among the step's own names — a file it did not create in that directory is
  never deleted, listed for pruning, or counted, and the newest copy is never
  removed while the count is at or below seven.
- **A failed backup never fails an import.** The data is already committed on
  the volume, so a run whose copy could not be written still exits 0 and says
  so on its one summary line: ` backups_failed=<n>` beside
  `backup_failure=ACTIVITY_BACKUP_DIR:<kind>`, where `<kind>` is one of
  `destination_missing`, `destination_unwritable`, `integrity_failed` or
  `backup_error`. That message names the destination variable and the kind
  only — never a path, never the operating system's reason.
- **Integrity check** — the check the copy was written and verified with, run
  on the host against the owner's directory (`.env` variable, never a literal
  path in this file):

  ```sh
  sqlite3 "$ACTIVITY_BACKUP_DIR_HOST"/<chosen>.db "PRAGMA integrity_check;"
  ```

  It prints `ok` for a verified copy.

### Restoring a copy

1. **Stop the importer.** The importer is on-demand and profile-gated (it is
   never started by `docker compose up`); make sure no
   `docker compose run --rm importer` is in flight — one writer per
   `activity.db` (ADR-3/ADR-7).
2. **Restore the chosen verified copy** over the live file and clear the WAL
   sidecars, through the same image:

   ```sh
   docker compose run --rm importer \
     sh -c 'cp /backup/<chosen>.db /data/activity.db && rm -f /data/activity.db-wal /data/activity.db-shm'
   ```

3. **Restart the api** so it drops its handle on the replaced file:

   ```sh
   docker compose restart api
   ```

4. **Verify** `GET /activity` — status and counts only, never values — and
   then the run history (the `import_run` tail):

   ```sh
   curl -s "http://127.0.0.1:${API_PORT:-8080}/activity"
   ```

   ```sh
   docker compose run --rm importer node -e \
     "const D=require('better-sqlite3');const db=new D('/data/activity.db',{readonly:true});console.log(db.prepare('SELECT id, started_at, status FROM import_run ORDER BY id DESC LIMIT 5').all());db.close()"
   ```

   The served `GET /activity` per-day figures should equal the restored copy's
   own per-day sums.

**CI/dev hygiene:** the step is env-driven, so a shell that exports
`ACTIVITY_BACKUP_DIR` during `npm test` lets the spawned importer runs in the
suite write real (bounded, seven-max) copies into it. Success lines are
unaffected; keep the variable unset when running the suite.

## Environment variables

Every machine-specific value comes from `.env`; compose documents the
defaults.

| Variable | Consumed by | Default | Notes |
| --- | --- | --- | --- |
| `ACTIVITY_DB_PATH` | both services | `/data/activity.db` | path on the shared `activity-data` volume |
| `ACTIVITY_ALLOWED_ORIGINS` | `api` | *(empty → deny all)* | comma-separated browser origins (US-5 allowlist); the real public origin arrives with US-16 |
| `TZ` | both containers | `Asia/Singapore` | container process clock; day-cutting authority stays the versioned task-rules config |
| `TASK_RULES_CONFIG_PATH` | `importer` | `/app/config/task-rules.json` | config baked into the image; override per machine only to point at a different rules file |
| `API_PORT` | `api` host mapping | `8080` | loopback (`127.0.0.1`) bind is fixed in the compose file |
| `IMAGE_TAG` | both services | `latest` | keeps one image reference for both roles |
| `OPENCODE_DATA_DIR_HOST` | importer mount | *required* | host directory holding the opencode database |
| `OPENCODE_DB_FILENAME` | importer `--db` | `opencode.db` | filename inside the read-only mount |
| `AGENT_TOOL_DATA_DIR_HOST` | importer mount | *required* | host directory holding the Agent-tool database (bind-mounted data dir) |
| `AGENT_TOOL_DB_FILENAME` | importer `--db` | *required* | database filename inside the read-only mount |
| `CHAT_TOOL_DATA_VOLUME` | top-level volume | *required* | name of the existing Chat-tool named volume |
| `ACTIVITY_BACKUP_DIR_HOST` | importer mount | *required* | host directory **outside** the `activity-data` volume holding the verified `activity.db` copies; compose mounts it at the fixed container path `/backup` (US-21) |
| `ACTIVITY_BACKUP_DIR` | the backup step, process side | *(unset → not configured)* | not a compose value: the destination override for compose-independent runs and tests; the compose importer needs none (US-21) |

Tunnel variables (`ACTIVITY_TUNNEL_NAME`, `ACTIVITY_TUNNEL_HOSTNAME`,
`ACTIVITY_TUNNEL_CREDENTIALS_FILE`) are not compose values — see below.

## How the importer reads the tool databases

Copy-before-read (ADR-6): a live tool database is never opened by SQLite.
Each adapter copies the database plus its `-wal` sidecar into a
container-local temp directory, opens only the copy read-only, and removes
the temp directory in a `finally` block — success or failure alike. The
`-shm` shared-memory sidecar is deliberately never copied: it is invalid
out of the live writer's context, and SQLite recovers the WAL without it.

**Known limit — killed runs.** A run killed mid-way (not merely failed) may
leave copy directories in the container's own `/tmp`; `run --rm` removes
the container and with it those copies. The `import_run` rows left
`running` by a killed process are swept to `failed` (`abandoned run`) by
the next run.

## Publishing the feed (tunnel)

No tunnel runs in compose. The tunnel is a host daemon following the
`cloudflared/README.md` route in this directory (ADR-2): it forwards only
`/activity` to the loopback port above, with the documented path allowlist
and an `http_status:404` catch-all.

## Production profiles and bring-up (US-16)

Real hostnames and real origins never enter this repository — they live in
the git-ignored profile files named below, on the owner's host. Everything
here is bring-up procedure; the records the checks produce are written by
the owner under `docs/product/` (see "Where each record is written"), never
by an implementation PR.

### The two compose profile files (full-copy rule)

Alongside the machine's `deploy/.env` live two git-ignored files, each a
**complete copy** of it differing **only** in `ACTIVITY_ALLOWED_ORIGINS`:

- `deploy/.env.internal` — the allowlist carries the loopback frontend
  origin (the origin the internal check serves the frontend from, e.g.
  `http://localhost:3000`).
- `deploy/.env.production` — the allowlist carries the portfolio origin:
  the `https://` origin of the real tunnel hostname (the committed
  placeholder shape is `https://activity.example.com`, an RFC 2606 domain).

Create both (as full copies of the machine's `.env`, itself made from
`.env.example` per First-time setup above) after every change to it:

```sh
cp .env .env.internal
cp .env .env.production
```

then edit `ACTIVITY_ALLOWED_ORIGINS` in each and nothing else. The
full-copy rule exists because compose `--env-file` *replaces* `deploy/.env`
for **all** interpolations: a partial profile fails on the no-default
mount variables, which is at least a loud failure, not a silent one.

### Bring the api up per profile

From `deploy/` (`deploy/docker-compose.yml` itself is untouched — only the
env file feeding its interpolation changes):

```sh
docker compose --env-file .env.internal up -d api    # internal checks
```

```sh
docker compose --env-file .env.production up -d api  # production checks
```

Run the internal check (the local frontend against the api) while the api
runs from the internal profile, and the production checks while it runs
from the production profile — flipping the allowlist to the portfolio
origins otherwise denies the internal check (deny-all on unknown origins).
The daily cadence is unaffected: `deploy/run-import.sh` keeps plain
`docker compose run --rm importer` against the default `.env` — the
importer consumes no allowlist value, and the US-14 scheduler registration
does not learn about profiles.

### Production frontend build (AC-4's production artifact)

The frontend's production origin is baked at build time (ADR-1) from the
git-ignored `frontend/.env.production`, which defines
`NEXT_PUBLIC_API_URL` as the `https://` origin of the real tunnel hostname.
From `frontend/`:

```sh
npm run size-report:production
```

The script's guard (`test -f` + `grep`) fails when the profile file or the
variable is missing, so a production report can never be produced from a
loopback or unset base URL. Attach the report output to the PR as AC-4's
production artifact; the loopback artifact comes from `npm run size-report`
in CI. Pitfall: do not leave `NEXT_PUBLIC_API_URL` in `frontend/.env.local`
when this runs — it outranks the profile file and silently bakes the
loopback URL into the production bundle.

### Public-surface probes (AC-3) — from **outside** the host

First confirm the host tunnel daemon serves its private config copy (the
filled copy of `cloudflared/activity-tunnel.example.yml`, per the README
route in that directory; the hostname comes from the owner's private
tunnel config — never from a committed file). Then run the probes below
from **outside** the host, reporting **status codes and counts only** —
never headers, payload values or config content:

```sh
for p in /activity / /import_run /activity/deep /<one-random-path>; do
  curl -s -o /dev/null -w "%{http_code} $p\n" \
    "https://${ACTIVITY_TUNNEL_HOSTNAME}$p"
done
```

Expect `GET /activity` = `200` with the metadata+rows payload shape, and
`404` at the tunnel for every other path (the catch-all).

```sh
for m in POST PUT DELETE; do
  curl -s -o /dev/null -w "%{http_code} $m\n" -X "$m" \
    "https://${ACTIVITY_TUNNEL_HOSTNAME}/activity"
done
```

Expect all three rejected — the public surface serves reads only (US-5).

```sh
for i in $(seq 61); do
  curl -s -o /dev/null -w "%{http_code}\n" \
    "https://${ACTIVITY_TUNNEL_HOSTNAME}/activity"
done | sort | uniq -c
```

Expect the 61st request within one minute from the same address to answer
`429` (the 60-per-minute limit), then, after the window has passed, a
re-probe of `GET /activity` to answer `200` again (recovery).

### Paired Lighthouse runs (AC-4, Manual (user) half)

On the production URL, run Lighthouse twice on the home page — with the
activity section and without it. Report the **score delta only**: the
home-page performance score may drop at most 3 points, and no request
from the section may precede first paint in the report. The +30 KB
gzipped figure stays the owner-confirmed planning stand-in, re-confirmed
with this pair.

### Where each record is written (owner-written)

`docs/product/**` files are owner/PO-owned; an implementation PR only
documents where records belong. The owner writes:

- the AC-2 fresh-visitor pass and the AC-3 probe list (statuses and
  counts) into `docs/product/stories/US-16-production-tunnel-hostname.md`,
  and — closing US-5/AC-5's deferred check — the same AC-3 pass into
  `docs/product/stories/US-5-public-surface-hardening.md`;
- the Lighthouse score delta and the +30 KB stand-in re-confirmation into
  the sprint-7 file under `docs/product/sprints/`.

## Troubleshooting

- **`importer` cannot write `/data/activity.db` (permission denied):** a
  pre-existing `activity-data` volume created by a root run is owned by
  root. On the host, remove the volume (`docker volume rm activity-data`
  — the data is re-imported from the tool databases) or `chown` it to the
  runtime user (uid 1000) via a throwaway container.
- **`docker compose run importer` says no such service:** an old compose v1
  does not auto-enable a profile on `run`; add `--profile import` to the
  command (compose v2, current Docker Desktop/Docker Engine, does not need
  it).
- **`api` answers with an empty dataset until the first import:** expected
  — run the daily import command once to seed `activity.db`.
- **All CORS requests are denied after US-16:** `ACTIVITY_ALLOWED_ORIGINS`
  is empty by default (deny-all); set the real public origin in `.env`.
