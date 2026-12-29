# Design: US-13 Docker packaging for api and importer

Status: approved

## Story and traceability

Story: `docs/product/stories/US-13-docker-packaging-api-importer.md` (Status: approved). Component: Importer — the story lives in the architecture "Importer" row (the Components table carries no numeric IDs, so components are referenced by name). The "Activity API" component is consumed unchanged; no component is added, removed or re-wired. Requirements: FR-15, FR-16 (packaging half; the daily trigger is US-14). BR: BR-7. NFRs: NFR-6, NFR-12 (temp-copy cleanup after failed runs only), NFR-14 (copy-to-temp hygiene only — the real-database budget measurement stays architect feedback, story Out of scope). ADRs: ADR-6 (accepted — implements Option A), ADR-2 and ADR-3 as unchanged context. Tool mount facts: `docs/product/findings/us-1-tool-log-inspection.md` §3.1 3a, §3.2 3a.

Based on: agent/backlog-us13-automation 83b414f (content-identical to origin/main 3870c32; verified with an empty `git diff HEAD origin/main`).

## Analysis

- **Domain concepts and responsibilities:**
  - *One image, two roles* (ADR-6 Option A): the runtime image carries the API entry point (`dist/index.js`), the importer entry point (`dist/import/cli.js` — already compiled by `tsc` from `src/import/cli.ts`) and the task-rules config (`config/task-rules.json`).
  - *Compose contract*: two core services — `api` (long-running) and `importer` (profile-gated one-off) — sharing the named `activity-data` volume; tool data mounted read-only into `importer` only.
  - *Env-var contract*: every machine-specific value arrives through environment variables documented in a committed `.env.example` and filled in a git-ignored `deploy/.env`.
  - *Privilege split* (BR-7, NFR-6): the `api` service declares no tool-data mount at all; `importer` opens no listener.
  - *Non-root + temp hygiene* (AC-4, NFR-14 copy-step half): the image runs as a non-root user; the adapters' existing copy-before-read (`sourceCopy.ts`, cleanup in each adapter's `finally`) is pinned by tests, not re-implemented.
- **Existing code to reuse (no behaviour changes to any of it):**
  - `backend/src/import/cli.ts` — `main(argv, io)` is the composition root, prints exactly one stdout summary line, exits 0/1/2. It becomes the image's importer entry point verbatim.
  - `backend/src/import/runImport.ts` — Unit of Work, `--fail-after` test seam, end-of-run WAL checkpoint (ADR-6 Decision), abandoned-run sweep.
  - `backend/src/import/sourceCopy.ts` + both adapters — copy (+`-wal`, never `-shm`) into `os.tmpdir()`, read-only open, `copy.cleanup()` in `finally`; this already gives per-run temp-dir removal on success and failure.
  - `backend/src/import/taskRules.ts` — config path precedence arg > `TASK_RULES_CONFIG_PATH` > `<backend>/config/task-rules.json`; the image path `/app/config/task-rules.json` matches the default from `dist/import`.
  - `backend/src/hardening/publicActivityApp.ts` (`createHardenedActivityApp({ dbPath })`) — the US-5 hardened `/activity` surface used as the API-handler test vehicle (never listens).
  - `backend/src/activity/activityRepository.ts` — opens `activity.db` read-only (`ACTIVITY_READ_OPTIONS`).
  - Test fixtures `tests/fixtures/opencodeDb.ts` (`writeOpencodeFixture`) and `tests/fixtures/agentToolDb.ts` (`writeAgentToolFixture`); the scan idiom of `tests/tunnelConfig.test.ts`.
- **Impact analysis (files and modules affected):**
  | File | Change |
  |---|---|
  | `backend/Dockerfile` | extended: both stages on one libc family, `config/` copied, `/data` prepared for the non-root user, `USER` directive |
  | `deploy/docker-compose.yml` | new — the compose contract below |
  | `deploy/.env.example` | new — AC-3 documentation file (needs a `.gitignore` un-ignore exception, see risks) |
  | `.gitignore` | add `!deploy/.env.example` (existing `.env*` rule would otherwise swallow it) |
  | `deploy/RUNBOOK.md` | new — AC-7 runbook |
  | `backend/tests/dockerCompose.test.ts` | new — compose/Dockerfile/secret content assertions (AC-1, AC-2, AC-3, config half of AC-4, config half of AC-6) |
  | `backend/tests/importerEntrypoint.test.ts` | new — in-process entry-point runs (AC-4, AC-5) |
  | `backend/package.json` | devDependencies only: `js-yaml`, `@types/js-yaml` (AC-1's "dev-dependency YAML parser"); no runtime dependency changes |
  | `backend/src/**` | **unchanged** — no adapter, CLI, hardening or config-code edits; the CORS env name stays `ACTIVITY_ALLOWED_ORIGINS` (see Deviations/Open questions) |
- **Coupling and cohesion notes:** the compose file is the only place that maps machine facts (host paths, volume names, origins) to container facts (`/data`, `/tool-data/...`); the code keeps knowing nothing about Docker. The two new test files are the only consumers of the compose YAML shape, keeping the deploy contract's test surface cohesive. `cli.ts` remains the single composition root; the compose `command` merely supplies argv.
- **Risks:**
  1. *Current Dockerfile mixes libc families* — builder `node:22-alpine` (musl) compiles `better-sqlite3`'s native module, runtime `node:22-slim` (glibc) copies `node_modules` across; the binding cannot load at container runtime. Host CI cannot catch this (this container cannot build images). Design fix: keep the `node:22-slim` runtime base and move the builder to the same Debian/glibc family (`node:22-bookworm` with `python3 make g++` via `apt-get`). Verified by AC-8 (Manual (user)).
  2. *Named-volume ownership under non-root* — the first container to mount `activity-data` initializes it from the image's mount-point content; the Dockerfile therefore creates `/data` owned by the non-root user so the importer can write `activity.db` and its WAL sidecars.
  3. *Required env unset* — compose interpolation yields an empty mount source and compose refuses to start the container (fail-fast before any process runs); the CLI additionally exits 2 on a missing `--db` path. The runbook orders the steps so this is visible.
  4. *Killed process may leave mkdtemp copies in the container's `/tmp`* — acceptable: `/tmp` is container-local and `docker compose run --rm` removes the container; `import_run` rows are swept by the next run (`markAbandonedRuns`). Documented as a limit in the runbook.
  5. *`.gitignore` `.env*` rule* also ignores `.env.example`; the exception must be added in the same change or AC-3's committed file would silently not exist on a fresh checkout.

## Use case

| Field | Content |
|---|---|
| Actor | Site owner (builds and runs the stack); visitor (reads the merged data through the API) |
| Goal | One command builds everything; one command imports; the public-facing process can never read the tool logs |
| Preconditions | Fresh checkout with the merged deploy artifacts; `deploy/.env` filled from `deploy/.env.example` with the real host paths, db filename and Chat-tool volume name; tool containers running so their databases exist; tools' data reachable per the US-1 findings (bind mount / named volume) |
| Main flow | 1. Owner runs `docker compose build` in `deploy/` (one image from `backend/` with API entry, importer entry and task-rules config). 2. Owner runs `docker compose up -d api`; `api` serves `GET /activity` read-only from the shared volume. 3. Daily (this story delivers the command US-14's wrapper will call): `docker compose run --rm importer`. 4. The importer copies each mounted source database (with `-wal`) into the container's temp dir, reads the copies, upserts all events in one transaction into `activity.db`, checkpoints WAL, removes the temp dir, prints one summary line, exits 0. 5. A visitor's browser reads combined per-day totals via the tunnel to `api`. |
| Alternative flows | 3a. Mid-run failure: the run leaves 0 partial rows, records `import_run` status `failed` with sanitized error, removes the temp dir (adapter `finally`), exits 1; `api` keeps serving the old data. 3b. Required env unset: compose refuses to start the importer with a variable-not-set error before any code runs. 3c. `ACTIVITY_DB_PATH` unset/unreachable: config error before any run row, exit 1 (existing CLI behaviour). |
| Postconditions | `activity.db` on `activity-data` holds merged events from more than one tool, each keeping its `tool` value; no files exist outside the `activity-data` volume and the container-local temp dir; the `api` container has no tool-data mount |
| Acceptance criteria | AC-1 … AC-8 of the story |

Use case view (Mermaid has no use-case diagram type; flowchart with FR IDs):

```mermaid
flowchart LR
    owner(["Site owner"])
    visitor(["Visitor"])
    subgraph System["Docker stack (ADR-6 Option A)"]
        uc1(["UC-1 Build one image (FR-16)"])
        uc2(["UC-2 Start api service (FR-15)"])
        uc3(["UC-3 Run one-off import (FR-16)"])
        uc4(["UC-4 Read merged per-day totals (FR-15)"])
    end
    owner --- uc1
    owner --- uc2
    owner --- uc3
    visitor --- uc4
```

## Design

**Components and responsibilities (all artifacts, no new software components):**

- `backend/Dockerfile` (extended, two stages):
  - Stage `builder`: `FROM node:22-bookworm AS builder` (same libc family as the runtime — risk 1), `apt-get install python3 make g++` for the `better-sqlite3` native build, `npm ci`, `COPY . .`, `npm run build` (emits `dist/`, including `dist/import/cli.js`).
  - Stage runtime: `FROM node:22-slim`; `WORKDIR /app`; production-only `node_modules` copied from the builder (`npm prune --omit=dev`), `dist/` **and `config/`** copied with `--chown=node:node`; `RUN mkdir -p /data && chown node:node /data` (named-volume seed, risk 2); `ENV NODE_ENV=production`; `EXPOSE 8080`; `USER node`; `CMD ["node", "dist/index.js"]`.
  - The `USER` directive sits after the final `FROM` (build stage above it) and names the image's uid-1000 user; AC-4's content test pins this.
- `deploy/docker-compose.yml` (new) — the normative contract (raw-YAML form; `${...}` are compose interpolations resolved from `deploy/.env`, and Jest reads them unsubstituted):

  ```yaml
  name: activity-heatmap
  services:
    api:
      build:
        context: ../backend
      image: activity-heatmap-api:${IMAGE_TAG:-latest}
      restart: unless-stopped                # owner wants the feed up at boot
      ports:
        - "127.0.0.1:${API_PORT:-8080}:8080" # loopback only, for the host tunnel (ADR-2 README route)
      environment:
        ACTIVITY_DB_PATH: ${ACTIVITY_DB_PATH:-/data/activity.db}
        ACTIVITY_ALLOWED_ORIGINS: ${ACTIVITY_ALLOWED_ORIGINS:-}
        TZ: ${TZ:-Asia/Singapore}
      volumes:
        - activity-data:/data
        # no tool-data mount at all (AC-2, BR-7) — enforced by the config test
    importer:
      image: activity-heatmap-api:${IMAGE_TAG:-latest}
      profiles: ["import"]                   # never started by `docker compose up`;
                                             # `docker compose run importer` auto-enables it
      # no restart key, no ports key (AC-1)
      environment:
        ACTIVITY_DB_PATH: ${ACTIVITY_DB_PATH:-/data/activity.db}
        TASK_RULES_CONFIG_PATH: ${TASK_RULES_CONFIG_PATH:-/app/config/task-rules.json}
        TZ: ${TZ:-Asia/Singapore}
      command:
        - node
        - dist/import/cli.js
        - --tool
        - opencode
        - --db
        - /tool-data/opencode/${OPENCODE_DB_FILENAME:-opencode.db}
        - --tool
        - agent-tool
        - --db
        - /tool-data/agent/${AGENT_TOOL_DB_FILENAME}
      volumes:
        - activity-data:/data
        - ${OPENCODE_DATA_DIR_HOST}:/tool-data/opencode:ro
        - ${AGENT_TOOL_DATA_DIR_HOST}:/tool-data/agent:ro
        - chat-tool-data:/tool-data/chat:ro
  volumes:
    activity-data:
      name: activity-data
    chat-tool-data:
      external: true
      name: ${CHAT_TOOL_DATA_VOLUME}
  ```

  Design notes: exactly two services (AC-1); a future `cloudflared` service, if ever added, must be profile-gated and port-less — the host-daemon route of `deploy/cloudflared/README.md` is the adopted alternative (owner decision 2026-12-29). Both services reference the **same** `image:`; only `api` carries `build:`, so `docker compose build` produces the one image and `importer` consumes it. `TMPDIR` is deliberately **not** set from the host (a host value would be interpolated into the container and could leak a host path); the container's built-in `/tmp` is already container-local and the AC-4 test injects its own temp root via the adapters' `tempRootHint` path precedence (`os.tmpdir()`). The Chat-tool adapter does not exist yet (US-18 territory), so the `agent-tool`+`opencode` argv pair is the complete import command today; the Chat-tool mount exists so the mount contract (AC-2) is in place and a later tool adds one `--tool/--db` flag pair (NFR-10).
- `deploy/.env.example` (new) — AC-3 documentation file: every variable below with a placeholder value and a comment; no real values. `deploy/.env` itself is owner-local and git-ignored by the existing `.env*` rule.
- `deploy/RUNBOOK.md` (new) — AC-7, repo-relative only; content spec in Test strategy.
- `backend/tests/dockerCompose.test.ts` and `backend/tests/importerEntrypoint.test.ts` (new) — see Test strategy.

**Env-var contract (AC-3).** Defaults shown are the compose-level documented defaults; `.env.example` carries placeholder values.

| Variable | Consumed by | Default | Notes |
|---|---|---|---|
| `ACTIVITY_DB_PATH` | both services (code: `openActivityDb`) | `/data/activity.db` | volume mount point + file |
| `ACTIVITY_ALLOWED_ORIGINS` | `api` (US-5 `activitySurface`) | *(empty → deny all)* | comma-separated origins; real values are US-16 |
| `TZ` | both containers (process clock) | `Asia/Singapore` | day-cutting authority stays the task-rules config (BR-4); see Open questions Q1 |
| `TASK_RULES_CONFIG_PATH` | `importer` (code: `taskRules.ts`) | `/app/config/task-rules.json` | file baked into the image |
| `API_PORT` | `api` host-side mapping | `8080` | loopback bind `127.0.0.1` fixed in the file |
| `IMAGE_TAG` | both services (`image:`) | `latest` | keeps one image reference |
| `OPENCODE_DATA_DIR_HOST` | importer mount source | *required* | real bind-mount source on the host |
| `OPENCODE_DB_FILENAME` | importer `--db` tail | `opencode.db` | filename inside the read-only mount |
| `AGENT_TOOL_DATA_DIR_HOST` | importer mount source | *required* | real path embeds an account name (US-1 findings §3a) — git-ignored file only |
| `AGENT_TOOL_DB_FILENAME` | importer `--db` tail | *required* | real db filename committed nowhere; placeholder in `.env.example` |
| `CHAT_TOOL_DATA_VOLUME` | top-level external volume | *required* | named volume per US-1 findings §3.2 3a |
| `ACTIVITY_TUNNEL_NAME` / `ACTIVITY_TUNNEL_HOSTNAME` / `ACTIVITY_TUNNEL_CREDENTIALS_FILE` | host tunnel route (`deploy/cloudflared/README.md`, ADR-2) | *(not compose)* | tunnel hostname never committed; `tunnelConfig.test.ts` already pins placeholder-only |

**Interfaces.** No production interface changes. Reused signatures, verbatim from the merged code:

- `main(argv: readonly string[], io?: CliIo): number` — `backend/src/import/cli.ts`; the compose `command` is argv. Errors surface as exit codes (0/1/2) plus the single sanitized stderr line.
- `runImport(options: ImportRunOptions): ImportRunSummary` — never throws for run-level errors; `failAfter` is the injected-failure seam AC-4 uses.
- `copySourceDatabase(srcPath: string, opts?: CopySourceDatabaseOptions): SourceCopy` — `cleanup(): void` idempotent; adapters call it in `finally`.
- `openActivityDb(options?: ActivityDbOptions): Database.Database` — path precedence option > `ACTIVITY_DB_PATH` > throw; `readonly: true` opens (AC-5's read-only API side).
- `createHardenedActivityApp(options?: HardenedAppOptions): Express` — the `GET /activity` handler under supertest.

New, test-only types (in `dockerCompose.test.ts`; the compose schema the deploy artifacts must satisfy):

```ts
interface ComposeDoc {
  name?: string;
  services: Record<string, ComposeService>;
  volumes?: Record<string, { name?: string; external?: boolean }>;
}
interface ComposeService {
  image?: string;
  build?: { context: string };
  profiles?: string[];
  restart?: string;
  ports?: string[];
  environment?: Record<string, string>;
  command?: string[];
  volumes?: string[];
}
function loadComposeDoc(): ComposeDoc          // js-yaml, relative to backend/tests
function serviceNames(doc: ComposeDoc): string[]
```

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Command object (one image, two roles) | Two lifecycles (long-running server, one-off job) from one buildable artifact, kept in step by ADR-6 | `Dockerfile` `CMD` = API role; compose `importer.command` argv = importer role | two images (drift, double build); one container with built-in scheduler (ADR-6 Option B — rejected: public process would see tool logs) | one build; both roles share dependency versions; compose must keep the argv contract correct (test-pinned in AC-5) |
| Externalized configuration (env with documented defaults) | No machine-specific value, path or hostname in committed files; same image on any host | compose `environment`/mount `${VAR}`-interpolations + `deploy/.env.example` + existing code-level env reads (`ACTIVITY_DB_PATH`, `TASK_RULES_CONFIG_PATH`) | baking config into the image (AC-3 breach); CLI flags for host paths (flags exist for db paths, but mount *sources* must be env) | required vars fail fast at compose start; AC-3 scan guards committed artifacts; `.env.example` is the single documentation source |
| Profile-gated one-off (Compose job) | `importer` must never start on `up` yet run with one plain command (US-14's contract) | `importer.profiles: ["import"]`; `docker compose run --rm importer` auto-enables the target's profile | no profile (up would start it); `restart: "no"` hack (AC-1 forbids a restart key); cron outside compose (US-14's remit) | the daily command is exactly the string US-14's wrapper will call; a profile-gated service that is only ever `run` is compose's documented one-off idiom |
| Composition Root (existing — reused, not re-applied) | argv→adapter wiring stays in one file | `cli.ts` unchanged as the image's importer entry point | a compose-only shell wrapper (`sh -c`) — quoting/escaping and shell surface in the contract, rejected | AC-4/AC-5 Jest tests call the literal same `main()` the image runs (owner decision 2026-12-29) |

## Diagrams

Main import flow (sequence between deploy artifacts and modules — no architecture components are drawn):

```mermaid
sequenceDiagram
    actor Owner as Site owner
    participant Compose as "deploy/docker-compose.yml"
    participant Imp as "importer container (node dist/import/cli.js)"
    participant Tools as "read-only tool mounts (/tool-data/*)"
    participant Vol as "activity-data volume (/data/activity.db)"
    Owner->>Compose: docker compose build
    Compose->>Compose: "one image from backend/ (api + importer entry points + config)"
    Owner->>Compose: docker compose up -d api
    Owner->>Compose: docker compose run --rm importer
    Compose->>Imp: "start (profile auto-enabled, no ports, no restart)"
    Imp->>Tools: "copy database + -wal into container-local temp dir"
    Tools-->>Imp: "read-only copies"
    Imp->>Vol: "one transaction: upsert events + import_run"
    Imp->>Vol: "WAL checkpoint(TRUNCATE)"
    Imp->>Imp: "temp dir cleanup in finally (success or failure)"
    Imp-->>Owner: "exit 0 + one-line summary (counts and dates only)"
```

Runbook process (activity diagram):

```mermaid
flowchart TD
    s0([Start]) --> c1["cp .env.example .env and fill placeholders"]
    c1 --> c2{"All required vars set?"}
    c2 -- No --> e1(["compose fails before any container starts"])
    c2 -- Yes --> b1["docker compose build"]
    b1 --> a1["docker compose up -d api"]
    a1 --> i1["docker compose run --rm importer"]
    i1 --> d1{"Run failed mid-way?"}
    d1 -- Yes --> f1["0 partial rows; import_run failed row; temp dir removed; exit 1"]
    d1 -- No --> ok1["events upserted; summary line; exit 0"]
    f1 --> a2["api keeps serving last good data"]
    ok1 --> a2
    a2 --> fin([End])
```

Static structure (class diagram — new test harness around existing modules):

```mermaid
classDiagram
    class compose_config_test {
        <<new test harness>>
        +loadComposeDoc() ComposeDoc
        +serviceNames(doc) string[]
    }
    class importer_entrypoint_test {
        <<new test harness>>
        +stageMountLayout() void
        +composeArgvForFixtures() string[]
    }
    class Cli {
        <<existing>>
        +main(argv, io) number
    }
    class RunImport {
        <<existing>>
        +runImport(options) ImportRunSummary
        +failAfterSeam
    }
    class SourceCopy {
        <<existing>>
        +copySourceDatabase(srcPath, opts) SourceCopy
        +cleanup() void
    }
    class OpenCodeAdapter {
        <<existing>>
        +readEvents(since, until) RawUsageRecord[]
    }
    class AgentToolAdapter {
        <<existing>>
        +readEvents(since, until) RawUsageRecord[]
    }
    class PublicActivityApp {
        <<existing>>
        +createHardenedActivityApp(options) Express
    }
    compose_config_test --> Cli : "asserts entry points baked into image"
    importer_entrypoint_test --> Cli : "runs the image CMD-equivalent"
    importer_entrypoint_test --> PublicActivityApp : "GET /activity on the merged file"
    Cli --> RunImport : "wires adapters, calls runImport"
    RunImport --> OpenCodeAdapter : "reads events"
    RunImport --> AgentToolAdapter : "reads events"
    OpenCodeAdapter --> SourceCopy : "copy-before-read"
    AgentToolAdapter --> SourceCopy : "copy-before-read"
```

## Data model

**No schema delta.** `usage_event` and `import_run` stay exactly as defined by `ACTIVITY_SCHEMA_DDL` (`backend/src/import/activityDb.ts`) and the logical model in `docs/architecture/architecture.md`; US-13 changes no table, column, constraint or index (story Out of scope; ADR-3 is the architect's remit). The only *storage* facts this story fixes are where the file lives (`/data/activity.db` on the named `activity-data` volume), who may write it (only the `importer` role; the `api` role opens read-only connections on a directory that stays writable for SQLite's `-shm`, per ADR-6 Decision) and migration: none — an existing `activity.db` from pre-Docker runs is picked up unchanged by pointing `ACTIVITY_DB_PATH` at its location on the volume.

## Error handling and edge cases

- **Required env unset** (`*_DATA_DIR_HOST`, `AGENT_TOOL_DB_FILENAME`, `CHAT_TOOL_DATA_VOLUME`): compose interpolation yields an empty mount source and refuses to start the container (fail-fast, no code runs); the CLI's existing checks (exit 2 on missing/unreadable `--db`, exit 1 on config errors) cover anything that does start.
- **Mid-run failure**: existing behaviour — 0 partial rows, `import_run` `failed` + sanitized error, `--fail-after` seam; AC-4's test adds the temp-directory absence assertion.
- **Killed run**: possible orphaned `usage-src-*` dirs in the container-local `/tmp` only, removed with the container by `--rm`; `import_run` rows left `running` are swept by the next run's `markAbandonedRuns`. Documented as a runbook note.
- **WAL sources**: the Chat-tool database is WAL (US-1 findings §3.2); the `-shm` failure mode is why adapters copy with `-wal` and never `-shm` — pinned (not re-implemented) by AC-4.
- **Non-root volume permissions**: `/data` is created in the image owned by the runtime user so the named volume initializes writable by that uid; a pre-existing volume owned by root is a runbook troubleshooting note (chown on host).
- **libc mismatch of the current Dockerfile** (risk 1): fixed by unifying stage bases; AC-8 (Manual (user)) is the runtime proof.
- **Empty allowlist**: unset `ACTIVITY_ALLOWED_ORIGINS` denies all cross-origin requests (US-5 deny-by-default) — the documented default, never a wildcard.

## Security and privacy

- `api` declares no tool-data mount (AC-2 test asserts the mount list equals the single `activity-data:/data` entry); `importer` has no `ports:` and opens no listener (AC-6 diff review + compose test).
- Public surface unchanged: `GET`/`OPTIONS` `/activity` behind the US-5 hardening; the compose loopback port mapping exposes only the existing listener to the host-local tunnel.
- AC-3 scan (in `dockerCompose.test.ts`, mirroring the `tunnelConfig.test.ts` idiom): no `/home/`, `/root/`, `/Users/`, `/var/lib/docker/volumes/` or any other absolute host path in the Dockerfile, compose file or `.env.example`; mount sources and the Chat volume name are pure `${VAR}` placeholders; no credential-shaped material (`token|secret|password|api_key|bearer` assignments, `BEGIN PRIVATE KEY`, long base64 blobs); hostnames limited to RFC 2606 / loopback / `${...}`.
- Aliasing: committed artifacts say Agent-tool/Chat-tool; the only literal tool name is `opencode` (open-source, already used in tracked code). The real Agent-tool host path (embeds an account name) exists only in `deploy/.env` (git-ignored). Tests use generated fixtures only.
- Secrets: none baked in; tunnel credentials stay on the host per the existing README route.

## Test strategy

- **Static config tests** — `backend/tests/dockerCompose.test.ts` (Jest + `js-yaml` devDependency; no Docker, no network): parses the compose YAML and scans the Dockerfile text. Covers **AC-1** (services ⊆ {api, importer}, exactly the two core ones present; `api.build.context === ../backend`; runtime `CMD` = API entry; importer `command[0..1] === ["node","dist/import/cli.js"]`; Dockerfile `COPY`s `config/`; importer has no `restart`/`ports` and a non-empty `profiles`), **AC-2** (both services mount `activity-data:/data`; importer's tool mounts all end `:ro` and reference only `${...}` sources; `api.volumes === ["activity-data:/data"]`), **AC-3** (env-var names present with defaults; forbidden-literal scan over Dockerfile + compose + `.env.example`; `.gitignore` carries the `!deploy/.env.example` exception) and the Dockerfile half of **AC-4** (`USER` directive after the final `FROM`, non-root) and **AC-6** (no `ports` for importer, no new listener-shaped keys).
- **In-process entry-point tests** — `backend/tests/importerEntrypoint.test.ts`: **AC-4** runs `main()` twice against generated fixture dbs with the process temp root redirected to a probe directory (once with `--fail-after`): exit codes 0/1, `import_run` statuses, and the probe directory empty after each run. **AC-5** stages `writeOpencodeFixture` + `writeAgentToolFixture` copies into a directory layout mirroring the compose mount contract, builds argv from the *parsed compose file's* `importer.command` (substituting the `${...}` filename placeholders with the fixture paths — the test therefore runs the literal entry point and argv shape the image uses), asserts `activity.db` holds events from both tools with `tool` values preserved, then calls `createHardenedActivityApp({ dbPath })` via supertest and checks combined per-day totals. Mocks: none beyond the existing fixture generators.
- **Regression** — **AC-6**: the full `backend/` Jest suite with the US-4 and US-5 suites unmodified; dependency delta reviewed (`js-yaml` + `@types/js-yaml`, devDependencies only — no runtime/network-surface dependency added).
- **Review** — **AC-7**: `deploy/RUNBOOK.md` reviewed after merge; content spec: repo-relative commands only — `docker compose build`, `docker compose run --rm importer` (flagged as the exact command US-14's wrapper calls), `docker compose up -d api`, the full AC-3 env table with defaults, the copy-before-read note, the killed-run temp limit, and the pointer to `deploy/cloudflared/README.md` for the ADR-2 tunnel route; no absolute host paths, no real tool names beyond `opencode`.
- **Manual (user)** — **AC-8** (also the NFR-14 budget guard per the story's scope line; this container cannot build or run images): owner on their host runs `docker compose build` in `deploy/`; `docker compose run --rm importer` (expect exit 0 and `events_written > 0` in the summary); `docker compose up -d api` then `GET /activity` (status + record counts only); `docker compose exec api id -u` (non-zero uid); `docker compose exec api ls /tool-data` (must fail — no tool mount in `api`); `docker compose port importer 8080` / `docker ps` port listing (importer shows no published port). Reports statuses and shapes only.

## Deviations from architecture

None — the design implements ADR-6 Option A (one image, two roles, shared volume, read-only tool mounts, non-root, env configuration), ADR-2 (tunnel stays on the host README route; path allowlist unchanged) and ADR-3 (importer semantics untouched). The only requirement-side conflict found is AC-6's parenthetical "the `CORS_ORIGINS` env var": the merged US-5 policy module and its suites pin `ACTIVITY_ALLOWED_ORIGINS`, and AC-6 itself requires those suites to run unchanged; the owner confirmed (2026-12-29) that the design keeps `ACTIVITY_ALLOWED_ORIGINS` and AC-6/ADR-6's naming goes to requirement feedback (see Q1).

## Open questions

- **Q1 (requirement/ADR wording):** AC-6 and ADR-6 name the CORS env var `CORS_ORIGINS`; shipped US-5 code pins `ACTIVITY_ALLOWED_ORIGINS` (`backend/src/hardening/activityHardening.ts`, frozen policy + suites AC-6 forbids touching). Resolution adopted: keep `ACTIVITY_ALLOWED_ORIGINS`; recommend the business analyst/architect align the AC-6 and ADR-6 wording. Related: AC-3's "time zone from environment variables" is satisfied by the `TZ` container variable plus `TASK_RULES_CONFIG_PATH`; the *day-cutting* authority remains the versioned task-rules config (BR-4 fixed zone) — the AC-3 config assertion checks both env names.
- **Q2:** `deploy/.env.example` relies on the new `!deploy/.env.example` gitignore exception (existing `.env*` rule). Accepted, or prefer a differently named file (e.g. `deploy/env.example`) to avoid touching `.gitignore`? AC-3 names `.env.example`, so the design keeps that name.
- **Q3:** image name `activity-heatmap-api` and compose project name `activity-heatmap` are design choices; any owner preference before implementation bakes them into the runbook?

## Change log

| Change | Reason |
|---|---|
| Initial version | Drafted from the approved story, ADR-6 (accepted), US-1 findings and the merged backend code |
