# US-13: Docker packaging for api and importer

Status: approved

## Story

As the site owner, I want the API and the importer packaged as one Docker image and composed into two services on my host — a long-running `api` and an on-demand `importer` sharing a data volume, with the tools' data mounted read-only into the importer only — so that one command builds everything, one command imports, and the public-facing process can never read my tool logs, per ADR-6.

Origin: ADR-6 (Option A) is `accepted` — the owner accepted it on 2026-12-29 at sprint-6 planning (recorded in `docs/product/backlog.md` §Assumptions) and made the file's Status edit to `accepted` themselves (owner's own edit, merged as PR #73, 2026-12-29; per the ID scheme only the owner sets an ADR to `accepted`), satisfying this story's ADR start gate. The current `backend/Dockerfile` builds only the API and ships `dist/`; it has no importer entry point, no rules config and no volume story (ADR-6 Context).

## Requirements

FR: FR-15, FR-16 (packaging half — the daily trigger itself is US-14). BR: BR-7. NFR: NFR-6, NFR-12 (temp-copy cleanup after failed runs only), NFR-14 (copy-to-temp hygiene only; the real-database budget measurement stays architect feedback). ADR: ADR-6 (`accepted` — owner's own Status edit on main, 2026-12-29, PR #73); ADR-2, ADR-3 as context, unchanged.

## Acceptance criteria

- AC-1: Given the compose file and the extended Dockerfile, when the automated compose-config assertion test parses them, then one image builds from `backend/` including the API entry point, the importer entry point and the task-rules config; the compose file defines exactly the two core services — `api` (long-running) and `importer` (run on demand, not started by `docker compose up`, no `restart`, no published ports) — with a `cloudflared` service optional per ADR-2 (the host-daemon README route is the alternative); and no other service exposes a reachable path. (Verified by: Jest test parsing the compose YAML and Dockerfile content with a dev-dependency YAML parser; FR-16, ADR-6, ADR-2.)
- AC-2: Given the compose service definitions, when the privilege split is checked, then both services mount one shared `activity-data` volume; the `importer` mounts the tools' data directories read-only (the `:ro` flag, per the US-1 findings: the Agent-tool's bind-mounted host directory and the Chat-tool's named volume, referenced only via env-var placeholders); and the `api` service declares no tool-data mount at all. (Verified by: the same Jest config test asserting mount lists and `:ro` flags, plus `git diff origin/main...HEAD` review; NFR-6, ADR-6, BR-7.)
- AC-3: Given the image and compose file, when the secrets-and-paths scan runs, then every machine-specific or environment-specific value — database path, CORS origins, time zone, tool mount source paths, tunnel hostname — comes from environment variables with documented defaults; no real host path, account name, hostname or secret appears in the Dockerfile, compose file or any committed default (the tools' real host paths are held in a git-ignored local file, per the US-1 findings precedent); a `.env.example` documents each variable with a placeholder value. (Verified by: Jest scan over the committed deploy artifacts for forbidden literal patterns (absolute host paths, account names, tunnel hostnames, key-material shapes) plus config assertions on the env-var names; NFR-6, ADR-6.)
- AC-4: Given the extended image, when it runs, then it runs as a non-root user, and the importer's copy-before-read step (already the adapters' rule) writes its temporary copies only to a container-local temp directory that is removed at the end of every run — success or failure — leaving no files outside the `activity-data` volume and that temp directory. (Verified by: Dockerfile content test asserting the `USER` directive sits after the build stage and sets a non-root uid; in-process Jest test running the importer entry point twice (once with an injected mid-run failure) asserting the temp directory is absent after each run; NFR-14 copy-step hygiene, ADR-6, NFR-12.)
- AC-5: Given a seeded set of generated tool database copies mounted as the compose contract prescribes, when the importer entry point the image uses runs once, then `activity.db` on the volume holds a single merged series carrying events from more than one configured tool (opencode plus the Agent-tool at minimum), each event keeping its `tool` value, and the API handler serves combined per-day totals over that file opened read-only. (Verified by: Jest test invoking the same CLI entry point the image CMD/run command uses, against generated fixtures, then querying `activity.db` and calling the `GET /activity` handler; FR-15, ADR-3.)
- AC-6: Given the repackaged API, when the existing US-4 and US-5 suites run unchanged and the merged diff is reviewed, then no new route, listener or dependency with a network surface was added: the public surface stays `GET`/`OPTIONS` on `/activity` with the US-5 hardening (helmet, CORS allowlist fed by the `CORS_ORIGINS` env var, trust proxy, 60/min rate limit) intact, and `importer` opens no listener. (Verified by: full `backend/` Jest suite run with those suites unmodified, plus diff review of `package.json` dependency deltas; NFR-6, BR-7, ADR-6.)
- AC-7: Given a fresh checkout, when the owner follows the runbook added by this story, then it documents, repo-relative only: building the image, `docker compose run --rm importer` as the single daily import command (the exact command US-14's wrapper will call), starting `api`, every env var from AC-3 with its default, and the copy-before-read note; no absolute host paths and no real tool names appear (aliasing rule). (Verified by: review of the merged runbook; FR-16, ADR-6.)
- AC-8: Manual (user): Given this story merged on the owner's host, when the owner builds the image and brings the stack up, then the build succeeds; `docker compose run --rm importer` exits 0 with a one-line summary carrying `events_written > 0`; `docker compose up -d api` answers `GET /activity` for the volume's data (status and record counts only reported, never values); a run-as check prints a non-zero uid; a check from inside the `api` container shows no tool-data mount present; and `importer` appears with no published port in the running-container listing. The owner reports counts and shapes only, never raw values, paths or hostnames. (FR-15, FR-16, NFR-6, ADR-6.)

## Out of scope

- The wrapper script, the schedule registration and failure reporting to the owner's Agent-tool (US-14, which depends on this story).
- Backup copies of `activity.db` outside the live volume (US-21, which depends on US-13 and US-14).
- The production tunnel hostname, real CORS origins and the cross-origin proof (US-16); the `cloudflared` configuration itself (US-5 delivered the tunnel rule, ADR-2).
- Any adapter behaviour change: instant parsing, grain, count columns (US-24/US-25 done; US-26/US-27 are this sprint's separate accuracy track).
- NFR-14's real-database budget measurement and its "needs target" clause — requirement feedback for the architect (backlog Open questions).
- Moving the Chat-tool's or Agent-tool's data onto volumes (ADR-6 fallback route — the US-1 findings show both are already reachable read-only, so it should not be needed).
- Any change to `usage_event`'s schema or unique key (ADR-3 — architect's remit).

## Dependencies

US-3 (importer CLI, PR #23) and US-4 (read-only API, PR #29), both merged; US-5's hardening is regression-pinned by AC-6. Start gate: the owner's `accepted` edit to `docs/architecture/adr/ADR-6-docker-deployment-of-api-and-importer.md` — **satisfied** (owner's own Status edit on main, 2026-12-29, PR #73) — **and** a `/design` pass plus implementation spec merged before implementation starts, which remains the only open gate. Tool mount facts from `docs/product/findings/us-1-tool-log-inspection.md` (bind mount / named volume, copy-before-read).

## Design needed

yes: a new image-and-compose structure (two services from one image, the `activity-data` volume, the read-only tool mounts and the non-root/temp hygiene) that the tech lead must lay out — file layout, service definitions, env-var contract and the importer entry point in the image — in a new design document before implementation.

## Branch name

agent/us-13-docker-packaging-api-importer

## Notes

- Where the work lives: `backend/Dockerfile` (currently builder stage + `dist/` API only — must include the importer entry point and the task-rules config per ADR-6 Decision), a compose file and a runbook under `deploy/` (exact names the design's call), and the config/env layer under `backend/config` and `backend/src`. No adapter code changes: `backend/src/import/**` stays as US-24/US-25/US-26/US-27 leave it.
- The compose file must reference tool data only through env-var placeholders: the Agent-tool's real host path embeds an account name (US-1 findings §3.1 3a), so a literal committed there would breach the aliasing and hygiene rules — AC-3's scan is the guard.
- WAL note (ADR-6 Context): the Chat-tool database is WAL (US-1 findings §3.2) — read-only mounts of WAL databases fail on the `-shm` requirement, which is why the adapters copy with `-wal` before reading (AC-4 pins the temp-dir lifecycle around that existing behaviour, it does not re-implement it).
- The `api` volume is mounted read-write while the connection is opened read-only (ADR-6 Decision: SQLite needs the directory writable for `-shm`); "read-only API" in AC-5 means the connection mode, not the mount flag.
- Runs on the owner's host under Docker; this container cannot build or run images, so every docker-CLI check is Manual (user) in AC-8, and the automated ACs are content/config assertions plus in-process tests through the same entry points the image uses.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). Tests and demo mounts use generated fixtures only.

## Type

enabler

## UX needed

no: no screens are added or changed; the deliverable is build, compose and privilege configuration.
