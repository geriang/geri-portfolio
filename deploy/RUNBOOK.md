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
