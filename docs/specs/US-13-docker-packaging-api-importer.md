# Spec: US-13 Docker packaging for api and importer

Status: approved

## Goal

US-13: package the API and the importer as one Docker image composed into two services (long-running `api`, on-demand `importer`) sharing an `activity-data` volume, with tool data mounted read-only into the importer only, per ADR-6 Option A.

## Design

`docs/design/US-13-docker-packaging-api-importer.md` (approved decisions: keep `ACTIVITY_ALLOWED_ORIGINS`; compose `command` calls `dist/import/cli.js` directly; no `cloudflared` service — host-daemon README route).

## Scope

- Extend `backend/Dockerfile` (unified stage bases, `config/` into the image, `/data` seed, non-root `USER`).
- New `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/RUNBOOK.md`; `.gitignore` exception for the example file.
- New Jest suites: `backend/tests/dockerCompose.test.ts`, `backend/tests/importerEntrypoint.test.ts`; devDependencies `js-yaml` + `@types/js-yaml`.

## Out of scope

- Wrapper script / schedule registration / failure reporting (US-14); `activity.db` backups (US-21); production tunnel hostname, real CORS origins, cloudflared configuration (US-16, ADR-2); any adapter behaviour change (`backend/src/import/**` unchanged — instant parsing, grain, counts are US-24–27); NFR-14 real-database budget measurement (architect feedback); moving tool data onto volumes; any `usage_event` schema change (ADR-3).

## Acceptance criteria

- AC-1: Given the compose file and the extended Dockerfile, when the automated compose-config assertion test parses them, then one image builds from `backend/` including the API entry point, the importer entry point and the task-rules config; the compose file defines exactly the two core services — `api` (long-running) and `importer` (run on demand, not started by `docker compose up`, no `restart`, no published ports) — with a `cloudflared` service optional per ADR-2 (the host-daemon README route is the alternative); and no other service exposes a reachable path. (Verified by: Jest test parsing the compose YAML and Dockerfile content with a dev-dependency YAML parser; FR-16, ADR-6, ADR-2.)
- AC-2: Given the compose service definitions, when the privilege split is checked, then both services mount one shared `activity-data` volume; the `importer` mounts the tools' data directories read-only (the `:ro` flag, per the US-1 findings: the Agent-tool's bind-mounted host directory and the Chat-tool's named volume, referenced only via env-var placeholders); and the `api` service declares no tool-data mount at all. (Verified by: the same Jest config test asserting mount lists and `:ro` flags, plus `git diff origin/main...HEAD` review; NFR-6, ADR-6, BR-7.)
- AC-3: Given the image and compose file, when the secrets-and-paths scan runs, then every machine-specific or environment-specific value — database path, CORS origins, time zone, tool mount source paths, tunnel hostname — comes from environment variables with documented defaults; no real host path, account name, hostname or secret appears in the Dockerfile, compose file or any committed default (the tools' real host paths are held in a git-ignored local file, per the US-1 findings precedent); a `.env.example` documents each variable with a placeholder value. (Verified by: Jest scan over the committed deploy artifacts for forbidden literal patterns (absolute host paths, account names, tunnel hostnames, key-material shapes) plus config assertions on the env-var names; NFR-6, ADR-6.)
- AC-4: Given the extended image, when it runs, then it runs as a non-root user, and the importer's copy-before-read step (already the adapters' rule) writes its temporary copies only to a container-local temp directory that is removed at the end of every run — success or failure — leaving no files outside the `activity-data` volume and that temp directory. (Verified by: Dockerfile content test asserting the `USER` directive sits after the build stage and sets a non-root uid; in-process Jest test running the importer entry point twice (once with an injected mid-run failure) asserting the temp directory is absent after each run; NFR-14 copy-step hygiene, ADR-6, NFR-12.)
- AC-5: Given a seeded set of generated tool database copies mounted as the compose contract prescribes, when the importer entry point the image uses runs once, then `activity.db` on the volume holds a single merged series carrying events from more than one configured tool (opencode plus the Agent-tool at minimum), each event keeping its `tool` value, and the API handler serves combined per-day totals over that file opened read-only. (Verified by: Jest test invoking the same CLI entry point the image CMD/run command uses, against generated fixtures, then querying `activity.db` and calling the `GET /activity` handler; FR-15, ADR-3.)
- AC-6: Given the repackaged API, when the existing US-4 and US-5 suites run unchanged and the merged diff is reviewed, then no new route, listener or dependency with a network surface was added: the public surface stays `GET`/`OPTIONS` on `/activity` with the US-5 hardening (helmet, CORS allowlist fed by the `CORS_ORIGINS` env var, trust proxy, 60/min rate limit) intact, and `importer` opens no listener. (Verified by: full `backend/` Jest suite run with those suites unmodified, plus diff review of `package.json` dependency deltas; NFR-6, BR-7, ADR-6.) *(Naming note: shipped US-5 pins `ACTIVITY_ALLOWED_ORIGINS`; design Open questions Q1 records the wording conflict — the suite stays untouched.)*
- AC-7: Given a fresh checkout, when the owner follows the runbook added by this story, then it documents, repo-relative only: building the image, `docker compose run --rm importer` as the single daily import command (the exact command US-14's wrapper will call), starting `api`, every env var from AC-3 with its default, and the copy-before-read note; no absolute host paths and no real tool names appear (aliasing rule). (Verified by: review of the merged runbook; FR-16, ADR-6.)
- AC-8: Manual (user): Given this story merged on the owner's host, when the owner builds the image and brings the stack up, then the build succeeds; `docker compose run --rm importer` exits 0 with a one-line summary carrying `events_written > 0`; `docker compose up -d api` answers `GET /activity` for the volume's data (status and record counts only reported, never values); a run-as check prints a non-zero uid; a check from inside the `api` container shows no tool-data mount present; and `importer` appears with no published port in the running-container listing. The owner reports counts and shapes only, never raw values, paths or hostnames. (FR-15, FR-16, NFR-6, ADR-6.)

## Files likely touched

- `backend/Dockerfile` (edit)
- `backend/package.json` (devDependencies only: `js-yaml`, `@types/js-yaml`)
- `deploy/docker-compose.yml` (new)
- `deploy/.env.example` (new)
- `deploy/RUNBOOK.md` (new)
- `.gitignore` (add `!deploy/.env.example`)
- `backend/tests/dockerCompose.test.ts` (new)
- `backend/tests/importerEntrypoint.test.ts` (new)

**Not touched:** `backend/src/**` (all import/activity/hardening modules and tests stay as merged), `backend/config/task-rules.json`, `docs/requirements/**`, `docs/architecture/**`, `docs/ux/**`.

## Tasks

Ordered; each task is small and ends with its verification and the ACs it serves. Follow the design's artifact layout in dependency order.

1. **Extend `backend/Dockerfile`** — builder stage to the runtime's libc family (`node:22-bookworm`, `apt-get` for `python3 make g++`); runtime stage: `--chown=node:node` copies of `package*.json`, pruned `node_modules` (`npm prune --omit=dev`), `dist/` **and `config/`**; `RUN mkdir -p /data && chown node:node /data`; keep `ENV NODE_ENV=production`, `EXPOSE 8080`; add `USER node` after the final `FROM`; keep `CMD ["node","dist/index.js"]`. No `package.json` runtime-dependency change.
   *Verify:* `npm run build` passes locally and `dist/import/cli.js` + `dist/index.js` exist; `grep -c '^USER node' backend/Dockerfile` = 1 and it appears after the last `FROM`; `docker build` is **Manual (user)** — covered by AC-8's build step (owner runs `docker compose build` on their host; this container cannot build images). Serves AC-1, AC-4, AC-6.
2. **Add the dev-dependency YAML parser** — `npm install --save-dev js-yaml @types/js-yaml` in `backend/`.
   *Verify:* `npx jest tests/tunnelConfig.test.ts` still green; `git diff backend/package.json` shows changes under `devDependencies` only. Serves AC-1 (test tooling), AC-6 (dependency-delta review).
3. **Write `deploy/docker-compose.yml`** exactly per the design's contract — `name: activity-heatmap`; `api` (build `../backend`, shared `image:` key, `restart: unless-stopped`, loopback `ports`, env `ACTIVITY_DB_PATH`/`ACTIVITY_ALLOWED_ORIGINS`/`TZ`, sole volume `activity-data:/data`); `importer` (`profiles: ["import"]`, same `image:`, no `restart`, no `ports`, env `ACTIVITY_DB_PATH`/`TASK_RULES_CONFIG_PATH`/`TZ`, `command:` argv calling `node dist/import/cli.js` with the two `--tool/--db` pairs, mounts: `activity-data:/data` + three `:ro` tool mounts whose sources are pure `${...}` placeholders / a fixed container path); top-level `volumes`: `activity-data` (fixed `name: activity-data`) and `chat-tool-data` (`external: true`, `name: ${CHAT_TOOL_DATA_VOLUME}`). Do **not** set `TMPDIR` from the host.
   *Verify:* `npx js-yaml deploy/docker-compose.yml` parses (or `node -e` load via js-yaml); visual pass against the design block. Serves AC-1, AC-2, AC-3.
4. **Write `deploy/.env.example` + `.gitignore` exception** — every variable from the design's env table with a placeholder value and a comment line (RFC 2606 example origins; fake-but-obvious mount-source placeholders; `AGENT_TOOL_DB_FILENAME` placeholder with an "replace with the real filename inside the read-only mount" comment); add `!deploy/.env.example` next to the existing `.env*` rule.
   *Verify:* `git check-ignore deploy/.env.example` reports **not ignored** and `git check-ignore deploy/.env` reports ignored. Serves AC-3, AC-7.
5. **Write `backend/tests/dockerCompose.test.ts`** — js-yaml parse + content assertions per the design's Test strategy: AC-1 service set/entry points/config-copy/importer gating (no `restart`, no `ports`, `profiles` present), AC-2 mount lists and `:ro` flags and `api` mount list === `["activity-data:/data"]`, AC-3 env names + defaults + forbidden-literal scan (absolute host-path patterns, account-name shapes, credential shapes, non-placeholder hostnames beyond RFC 2606/loopback) over Dockerfile, compose and `.env.example`, AC-4 `USER` directive position and non-root, AC-6 importer portlessness.
   *Verify:* `npx jest tests/dockerCompose.test.ts` green; deliberately introduce a literal `/home/...` mount source in a scratch copy and confirm the scan fails (then revert the scratch copy). Serves AC-1, AC-2, AC-3, AC-4, AC-6.
6. **Write `backend/tests/importerEntrypoint.test.ts` — temp lifecycle (AC-4):** redirect the process temp root to a probe dir (`TMPDIR`), stage `writeOpencodeFixture` + `writeAgentToolFixture`, run `main()` from `src/import/cli` twice — once plain (`--now` fixed), once with `--fail-after` — asserting exit codes 0/1, `import_run` `success`/`failed` rows, and probe dir empty after each run.
   *Verify:* `npx jest tests/importerEntrypoint.test.ts -t 'temp'` green. Serves AC-4, AC-6 (NFR-12 half).
7. **Extend the same file — merged import (AC-5):** stage fixture dbs into a layout mirroring the compose mount contract; derive argv from the **parsed compose file's `importer.command`** (substitute `${...}` filename tokens with fixture paths); run `main()` once; query `activity.db`: distinct `tool` values ⊇ `{opencode, agent-tool}`, per-tool row counts match fixtures; then `createHardenedActivityApp({ dbPath })` under supertest `GET /activity` and assert combined per-day totals equal the summed fixture values (read-only open via the repository).
   *Verify:* `npx jest tests/importerEntrypoint.test.ts` green. Serves AC-5, AC-1 (the command the test runs is the compose file's own).
8. **Write `deploy/RUNBOOK.md` (AC-7):** repo-relative commands — copy `.env.example` to `.env` and fill it, `docker compose build`, `docker compose up -d api`, `docker compose run --rm importer` (labelled as the single daily command US-14's wrapper will call); the full env table with defaults; copy-before-read note (WAL, `-shm`, adapter `finally` cleanup); killed-run temp-dir limit note; pointer to `deploy/cloudflared/README.md` (ADR-2 host route); no absolute host paths, no real tool names beyond `opencode`.
   *Verify:* review pass (grep for `/home/`, `/Users/`, `/root/`, `var/lib/docker` → none); a second reader follows it verbatim on paper. **Manual (user)** final check is AC-8. Serves AC-7, AC-3.
9. **Full regression (AC-6):** run the complete `backend/` Jest suite with the US-4/US-5 suites untouched; review `git diff origin/main...HEAD` — confirm `backend/src/**` untouched and dependency delta is the two devDependencies only.
   *Verify:* `npm test` fully green; `git diff --stat origin/main...HEAD` lists only the Files-likely-touched set. Serves AC-6.
10. **Manual (user) — host stack check (AC-8, also the NFR-14 copy-budget guard per the story's scope line):** owner, on their host, in `deploy/`: `docker compose build` (exit 0); `docker compose run --rm importer` (exit 0, `events_written > 0` in the one-line summary); `docker compose up -d api` then `curl -s 'http://127.0.0.1:8080/activity' | head -c 200` (status + counts only); `docker compose exec api id -u` (non-zero); `docker compose exec api ls /tool-data` (must fail); `docker ps --format '{{.Names}} {{.Ports}}'` (importer: no published port). Report statuses and shapes only.
    *Verify:* owner confirmation recorded in the PR. Serves AC-8, AC-4, AC-6.

## Test plan

- Static config/content tests: `tests/dockerCompose.test.ts` (AC-1, AC-2, AC-3, Dockerfile half of AC-4, portless importer).
- In-process integration through the real entry point: `tests/importerEntrypoint.test.ts` (AC-4, AC-5) — generated fixtures only, no mocks beyond the fixture generators; temp root and `ACTIVITY_DB_PATH` redirected per test; no network, no Docker access needed in CI.
- Regression: whole existing `backend/` suite unchanged (AC-6).
- Manual (user): AC-7 review + AC-8 host run (this container cannot build or run images).
- Coverage gate: no `collectCoverageFrom` change needed (new modules are all under `src/import`/`src/activity` and already covered by existing suites).

## Assumptions

- CORS env name stays `ACTIVITY_ALLOWED_ORIGINS` (owner-adopted resolution of AC-6's `CORS_ORIGINS` wording; design Open questions Q1 — requirement feedback to the analyst/architect).
- Importer stays profile-gated (`profiles: ["import"]`); `docker compose run` auto-enables the target service's profile (verified against the official Compose profiles documentation, 2026-12-29), so `docker compose up` never starts it while the AC-7 daily command stays exactly `docker compose run --rm importer`.
- No `cloudflared` compose service (owner decision); the tunnel stays on the `deploy/cloudflared/README.md` host route (AC-1 names it as the accepted alternative); the compose test tolerates a future profile-gated `cloudflared` service.
- The Chat-tool has no adapter yet, so the import command covers opencode + Agent-tool (AC-5's "at minimum"); the Chat-tool `:ro` mount is already in place for US-18 to hook a `--tool/--db` pair into (NFR-10).
- Unified stage bases on the Debian/glibc family fix the musl/glibc native-module mismatch in the current Dockerfile; `USER node` (uid 1000, shipped by `node:22-slim`) is the non-root user.
- `TZ` satisfies the AC-3 "time zone" env item at container level; the day-cutting zone remains the versioned task-rules config (BR-4), overridable per machine only via `TASK_RULES_CONFIG_PATH`.
- `js-yaml`/`@types/js-yaml` are the only dependency additions and are devDependencies (no runtime network surface; AC-6 diff review documents this).

## Risks

- The image cannot be built in this container: the libc fix and non-root volume permissions are only proven by AC-8 (Manual (user)) — the PR must not claim runtime verification.
- A pre-existing root-owned `activity-data` volume on the owner's host would block the non-root importer; runbook carries the `chown` troubleshooting note.
- Compose interpolation silently passes an unset optional var; the required ones fail fast at mount validation — runbook orders `.env` fill before any command.
- If the owner's Docker Compose version predates profile-targeting on `run` (very old v1), the daily command needs `--profile import`; runbook states the compose v2 requirement.

## Branch name

`agent/us-13-docker-packaging-api-importer` (from the story)

## Progress log

- Task 1 (Dockerfile): `npm run build` passed; `dist/index.js` + `dist/import/cli.js` exist; `grep -c '^USER node' backend/Dockerfile` = 1, after the last `FROM`. `docker build` not runnable here → Manual (user), AC-8. Commit `b952d65`. Serves AC-1, AC-4, AC-6.
- Task 2 (devDeps): `npx jest tests/tunnelConfig.test.ts` green (12 passed); `git diff backend/package.json` shows `js-yaml` + `@types/js-yaml` under `devDependencies` only. Commit `dfbe01e`. Serves AC-1, AC-6.
- Task 3 (compose): js-yaml load succeeded and the parsed doc matched the design block (services, env maps, command argv, volumes, top-level volumes); visual pass done. Commit `83841c1`. Serves AC-1, AC-2, AC-3.
- Task 4 (.env.example + gitignore): `git check-ignore deploy/.env.example` → not ignored; `git check-ignore deploy/.env` → ignored. Commit `cfb5f5e`. Serves AC-3, AC-7.
- Task 5 (dockerCompose.test.ts): `npx jest tests/dockerCompose.test.ts` green (26 passed). Negative check: with a literal `/home/...` mount source injected into a scratch copy, the scan failed 2 tests; after revert, green again. Commit `6f65acd`. Serves AC-1, AC-2, AC-3, AC-4, AC-6.
- Task 6 (temp lifecycle): `npx jest tests/importerEntrypoint.test.ts -t 'temp'` green; plain run exit 0 + success row, `--fail-after` run exit 1 + failed row, probe temp dir empty after each run. Commit `4281788`. Serves AC-4, AC-6.
- Task 7 (merged import): full `npx jest tests/importerEntrypoint.test.ts` green (4 passed); argv derived from the parsed compose `importer.command`; `activity.db` tools ⊇ {opencode, agent-tool}, per-tool counts = `IN_WINDOW_COUNTS.events` / `agentInfo.expectedEvents`; hardened `GET /activity` per-day totals equal the file totals and the agent-tool contribution equals summed `EXPECTED_ROWS` fixture values. Commit `4281788`. Serves AC-5, AC-1.
- Task 8 (RUNBOOK): grep for `/home/`, `/Users/`, `/root/`, `var/lib/docker` → 0 hits each; daily command string `docker compose run --rm importer` present verbatim; aliased tool names only. Second-reader paper pass + owner AC-8 = Manual (user). Commit `f31f44d`. Serves AC-7, AC-3.
- Task 9 (regression): `npm test` fully green — 37 suites, 580 tests, US-4/US-5 suites untouched (`git diff --name-only origin/main...HEAD` lists 0 files under `backend/src/`); diff stat lists exactly the Files-likely-touched set; dependency delta = the two devDependencies. Serves AC-6.
- Task 10 (host stack check): Not tested in this container (cannot build or run images) → Manual (user), AC-8.
- Review round: addressed SHOULD R1 (positive mkdtemp/`os.tmpdir` probe pin — see Deviations; surfaced a previously vacuous AC-4 assertion), SHOULD R2 (added `backend/.dockerignore`, owner-approved — see Deviations), NIT R3 (replacer function for the `mountRoot` substitution), NIT R4 (AC-5 run now also asserts its temp root clean — suite now 5 tests), NIT R5 (host-path scan widened with `/opt/`, `/mnt/`, `/srv/`, `/private/`). Reviewer re-check: PASS. Second NIT round: R6 (counts below) and R7 (`backend/.dockerignore` added to the AC-3 scanned artifacts, +3 scan cases). Final `npm test`: 37 suites, 584 tests green.

### Acceptance criteria evidence

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC-1 | Met | `npx jest tests/dockerCompose.test.ts` green — two-service set, api build context `../backend`, shared image key, CMD/CLI entry points, `config/` COPY, importer profile-gated with no `restart`/`ports` |
| AC-2 | Met | Same suite — both services mount `activity-data:/data`; importer tool mounts all `:ro` with pure `${...}`/external-volume sources; `api.volumes === ["activity-data:/data"]`; diff review shows no tool mount for api |
| AC-3 | Met | Same suite — env maps deep-equal the contract with defaults; forbidden-literal scan (absolute host paths, credential shapes, long base64, non-placeholder hostnames) over Dockerfile + compose + `.env.example`; `.env.example` carries every variable; gitignore exception asserted |
| AC-4 | Met (automated halves) | `USER node` after the final `FROM`, exactly once (`dockerCompose.test.ts`); `importerEntrypoint.test.ts` runs `main()` twice incl. injected mid-run failure — source copies pinned under the probe temp root (mkdtemp spy + `os.tmpdir` stub) and the probe dir empty after each run. Runtime non-root/volume behaviour: Manual (user) via AC-8 |
| AC-5 | Met | `importerEntrypoint.test.ts` — compose-derived argv through `main()` on staged fixtures; both tool values preserved; per-tool counts = fixture facts; hardened `GET /activity` handler serves combined per-day totals equal to the summed fixture/file values (read-only open) |
| AC-6 | Met | `npm test` — 37 suites / 584 tests green (final run after both review rounds) with US-4/US-5 suites unmodified; `git diff --name-only origin/main...HEAD` shows no `backend/src/**` change; dependency delta = `js-yaml` + `@types/js-yaml` (devDependencies) only |
| AC-7 | Met (review; final check Manual (user)) | `deploy/RUNBOOK.md` review + grep pass (0 forbidden-path hits); repo-relative commands, daily command labelled, full env table, copy-before-read + killed-run notes, tunnel README pointer |
| AC-8 | Manual (user) | Owner run on their host: build, `run --rm importer`, `up -d api` + `GET /activity`, `id -u`, `ls /tool-data` (must fail), port listing. Not tested in this container (no image builds possible) |

## Deviations

- **Added `backend/.dockerignore`** (not in Files-likely-touched): the builder runs `npm ci` then `COPY . .`, so a host-side `backend/node_modules` (e.g. a macOS-built `better-sqlite3` binary from the owner running `npm test` locally) would clobber the image's pruned `node_modules` and break the runtime at startup — directly threatening the AC-8 host run. Owner-approved 2026-12-29; the file excludes `node_modules/`, `dist/`, `coverage/`, `data/`, `tests/`, `.env*` and `*.log` from the build context. Task 9's "lists only the Files-likely-touched set" is read as that set plus this approved addition.
- **AC-4 test strengthened beyond the spec's letter** (reviewer R1, owner-accepted): the temp-lifecycle runs additionally spy `fs.mkdtempSync` and stub `os.tmpdir()` to prove at least one source copy was created *under* the pinned probe temp root (not merely that the probe dir is empty afterwards). `os.tmpdir()` must be stubbed because Node caches it process-wide and jest sandboxes `process.env`, so a late `TMPDIR` assignment alone does not move the adapters' copies — empirically proven during this story: with only the empty-probe assertion the copies silently landed in `/tmp` and the test stayed green; with the probe pinned as the real copy root, an off-probe copy fails the suite.
