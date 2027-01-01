# Spec: US-16 Production tunnel hostname and build (config spec)

Status: draft

Story: `docs/product/stories/US-16-production-tunnel-hostname.md` (approved). Sprint: sprint-7, **merged last** (it flips real CORS origins and the production hostname onto the stack the other three stories change — sprint-7 exit condition).
Design: **none** — the story's "Design needed: no" holds: every mechanism already exists (US-5's CORS allowlist and tunnel rule, US-6's env-driven fetch, US-13's compose env contract). This config spec settles which env vars and files change.
Component ownership: the changes live in the existing Components rows "Tunnel", "Activity API" (config only) and "Activity section" (build config only) of `docs/architecture/architecture.md` — no new component, no new inter-component dependency, no new data store, no deployment change.
Requirements carried: BR-2, BR-7; NFR-1, NFR-6; ADR-1 (build-time `NEXT_PUBLIC_API_URL` contract), ADR-2 (tunnel exposure), ADR-5 (client-side aggregation/cache).

## Goal

US-16: point the production frontend build at the owner's tunnel hostname, feed the api's CORS allowlist the real portfolio origins, and prove the cross-origin path on the live stack — by wiring values through the **existing placeholder-shaped config only**: no new route, listener, network dependency or fetch behaviour. This spec settles the env contract, the dual-profile mechanism and the extended forbidden-literal scan before implementation.

## The settled env contract

No env-var **names** are added, renamed or removed by this story. The names below are the complete surface; only the git-ignored host-side files behind them gain real values.

| Variable | Consumed by | Committed shape (this repo) | Real values live in (git-ignored, owner's host) |
| --- | --- | --- | --- |
| `ACTIVITY_ALLOWED_ORIGINS` | `api` container (US-5 allowlist, `backend/src/hardening/activityHardening.ts`) | compose interpolation `${ACTIVITY_ALLOWED_ORIGINS:-}` — **already wired, compose unchanged**; `.env.example` keeps one RFC 2606 example origin | `deploy/.env.internal` (internal/loopback origins) / `deploy/.env.production` (production portfolio origins) |
| `NEXT_PUBLIC_API_URL` | frontend build time (ADR-1: baked at build) | read only via `process.env` in `useActivity.ts` — no URL literal may be added; `frontend/.env.example` keeps the loopback dev default | `frontend/.env.production` (tunnel origin) |
| `ACTIVITY_TUNNEL_NAME`, `ACTIVITY_TUNNEL_HOSTNAME`, `ACTIVITY_TUNNEL_CREDENTIALS_FILE` | host tunnel daemon reading its private config copy | `deploy/cloudflared/activity-tunnel.example.yml` stays **byte-identical**: the single `/activity` route rule, the `http_status:404` catch-all and `${...}` hostname placeholders — that placeholder shape already *is* the production rule, so there is no second committed "production" artifact (renaming or adding one would break the AC-5-pinned US-5 tunnel suite and AC-1's placeholder-only rule) | the owner's private copy of the example, filled outside the repository (README's standing instruction) |
| `ACTIVITY_RATE_LIMIT_PER_MINUTE` | `api` (optional override) | untouched — default stays the backlog figure | — |

The api's public surface (helmet, CORS allowlist, trust proxy, 60/min rate limit — US-5) changes **no code**: the US-13 compose test already pins `api.environment` to `ACTIVITY_ALLOWED_ORIGINS: '${ACTIVITY_ALLOWED_ORIGINS:-}'`, so AC-1's "wired through the compose env contract" is satisfied by the merged file; this story changes only what feeds it (the profile files below).

## The dual-profile mechanism (story merge-timing note — review this explicitly)

Flipping `ACTIVITY_ALLOWED_ORIGINS` to production origins while the internal stack shares the same compose file would deny the internal check (the api denies any origin not on the allowlist). The mechanism keeps both alive:

- **New git-ignored host files, full copies:** `deploy/.env.internal` and `deploy/.env.production`, each a **complete copy** of the machine's `deploy/.env` variable set (compose `--env-file` *replaces* the default file for interpolation, so a partial profile would fail interpolation of the no-default mount variables). The files differ **only** in `ACTIVITY_ALLOWED_ORIGINS`: internal carries the loopback frontend origin(s); production carries the portfolio origin(s). Real values never appear in the repo — only these filenames and RFC 2606 example origins are committed, in comments.
- **Profile selection, api only:** `docker compose --env-file .env.production up -d api` (production) / `docker compose --env-file .env.internal up -d api` (internal verification), run from `deploy/`. `deploy/docker-compose.yml` itself is untouched.
- **Daily cadence unaffected:** `deploy/run-import.sh` keeps plain `docker compose run --rm importer` against the default `deploy/.env` — the importer consumes no allowlist value, and the scheduler registration (US-14) does not learn about profiles.
- **Frontend profiles (Next.js convention):** `frontend/.env.production` (git-ignored) feeds `NEXT_PUBLIC_API_URL` to `next build`; real process env **outranks** `.env` files, so the committed loopback-prefixed scripts (`size-report`, `test:e2e`) keep building the internal profile unchanged. Pitfall documented in `frontend/.env.example` and the runbook: `frontend/.env.local` must not hold `NEXT_PUBLIC_API_URL` when a production build runs — it would silently outrank the production profile.
- **Ignore rules:** `.env*` already ignores `deploy/.env.internal`, `deploy/.env.production` and `frontend/.env.production` (verified with `git check-ignore`). The one gap is a filled tunnel copy under `deploy/cloudflared/` — closed by two explicit `.gitignore` lines (Files likely touched).

## Extended forbidden-literal scan (extends US-13's test; US-13's suite stays byte-identical)

US-13's `backend/tests/dockerCompose.test.ts` scans the Dockerfile, compose file, `deploy/.env.example` and `.dockerignore`. US-16's AC-5 pins that suite (and US-4/US-5/US-6/US-14) unchanged, so the extension lands as a **new** suite, `backend/tests/productionConfig.test.ts`, applying the same three scans (absolute host paths, credential shapes, hostname allowlist = `${...}` placeholders, `127.0.0.1`/`localhost` and RFC 2606 domains only) plus two new guards:

- **Coverage extended to the frontend build config and every file this story edits:** `frontend/package.json`, `frontend/next.config.js`, `frontend/.env.example`, `deploy/RUNBOOK.md` and the (re-edited) `deploy/.env.example`.
- **No bare IPv4 literal** outside `127.0.0.1` (optional port) in any scanned file.
- **Tunnel directory:** `deploy/cloudflared/` contains exactly one committed `*.yml` — `activity-tunnel.example.yml` — so a filled private copy can never be committed; `.gitignore` carries the copy-ignore lines.

## Acceptance criteria

Verbatim from the story. AC-2, AC-3 and AC-4's Lighthouse half are Manual (user) — the container cannot reach the deployed page, the tunnel edge from outside, or the owner's host files.

- AC-1: Given the compose and deploy configuration after this story, when the committed-file scan and config assertions run, then the frontend production build takes the API base URL solely from the build-time env variable (US-6's fetch already reads it — no URL literals added), the api's CORS allowlist is fed solely from the `CORS_ORIGINS` env var (US-5's mechanism) now wired through the compose env contract, the tunnel config artifact carries only the `/activity` route rule and hostname **placeholders**, and no real hostname, origin or credential appears in any committed file (scan extends US-13's forbidden-literal test to the frontend build config and `.env.example` additions). (Verified by: Jest config assertions on the compose/tunnel YAML and the scan test; BR-2, BR-7, NFR-6, ADR-2.)
  *Naming note:* the shipped US-5 mechanism is named `ACTIVITY_ALLOWED_ORIGINS` (`backend/src/hardening/activityHardening.ts`); the story's `CORS_ORIGINS` wording is the same variable — the merged name stands (US-13's spec records the same wording conflict). Renaming it would touch the code and suites AC-5 pins unchanged.
  *Verification:* automated — new `backend/tests/productionConfig.test.ts` green, `dockerCompose.test.ts` and `tunnelConfig.test.ts` green unmodified.
- AC-2: Manual (user): Given the production stack running on the owner's host (compose api + tunnel daemon on the real hostname, frontend served from the portfolio origin over HTTPS), when the owner opens the home page as a fresh visitor, then the activity section renders below the hero with real data fetched **cross-origin** from the tunnel hostname, the hero and text render before any activity data arrives (the US-6 after-render rule holds in production), the browser console shows no CORS or mixed-content errors, and the offline cache still stores and replays the payload (US-11's notice path reproducible by stopping the api); the owner reports agreement and observable behaviour only, never values. (BR-2, ADR-2, ADR-5.)
  *Verification:* Manual (user) on the owner's host following the runbook section added by task 5; the record is written by the owner into the story/sprint files (PO-owned files — the implementation PR never edits `docs/product/**`).
- AC-3: Manual (user), closing US-5/AC-5's deferred check (record the pass in both this story's file and US-5's record): against the **real tunnel hostname**, from outside the host: `GET /activity` returns 200 with the metadata+rows payload shape; every other path (`/`, `/import_run`, `/activity/deep`, one random path) returns 404 at the tunnel; `POST`/`PUT`/`DELETE` on `/activity` are rejected; and the 61st request within a minute from one address returns HTTP 429, then recovers. Report status codes and counts only. (NFR-6, BR-2, ADR-2.)
  *Verification:* Manual (user) — the probe command list (statuses/counts only, hostname filled from the private file) is documented in the runbook (task 5); probes run from **outside** the host. The pass records go in the US-16 and US-5 story files (owner-written). The US-5 rate-limit/404 suites stay as the automated gate.
- AC-4: Given the production frontend build, when the size report runs on the home route, then the activity section's added client JavaScript is within the +30 KB gzipped planning stand-in (size-report artifact attached to the PR — same report the sprint-3 exit accepted) and the build contains no request from the section before first paint (the US-6 after-render rule holds in the production bundle). (Verified by: the merged frontend build size-report script on the production build, artifact on the PR; NFR-1, ADR-5.) Manual (user): when the owner runs the paired Lighthouse runs on the production URL (with and without the section — container-side checks cannot reach the deployed page), then the home-page performance score drops by at most 3 points and no section request precedes first paint in the report; the owner reports the score delta only. (NFR-1, ADR-5.)
  *Verification:* split — automated half: `npm run size-report` (loopback profile) green in the PR with its stdout artifact attached, and the full frontend suite unchanged proves the after-render rule in the built section; Manual (user) half: `npm run size-report:production` on the owner's host (only there can the real build-time origin be baked in — ADR-1) with the report output attached to the PR as the production artifact, plus the paired Lighthouse runs (score delta only). The +30 KB figure stays the owner-confirmed planning stand-in, re-confirmed with this pair (recorded in the sprint file by the owner).
- AC-5: Given the merged diff, when reviewed, then it adds no new route, listener, dependency with a network surface, or frontend fetch behaviour: the api's public surface is exactly what US-5 hardened (helmet, CORS allowlist, trust proxy, rate limit) with only config values changed, and the US-4/US-5/US-6/US-13/US-14 suites pass unchanged. (Verified by: full backend and frontend suite runs with those suites unmodified plus diff review of dependency deltas; NFR-6, BR-7.)
  *Verification:* automated — full `npx jest` in `backend/` and `frontend/` with those suites untouched, plus `git diff origin/main...HEAD` review: no change under `backend/src/**` or `frontend/src/**`, no change under `frontend/scripts/**`, `deploy/docker-compose.yml` or `deploy/cloudflared/**`, and `package.json` deltas limited to one added script line (no dependency entries).

## Scope

- `deploy/.env.example` — comment block documenting the two compose profile files (names + placeholder origins only).
- `frontend/.env.example` — comment note: production builds read `NEXT_PUBLIC_API_URL` solely from git-ignored `frontend/.env.production`; the `.env.local` outranking pitfall.
- `.gitignore` — two lines ignoring any filled `deploy/cloudflared/*.yml` copy except the committed example.
- `frontend/package.json` — one added script `size-report:production` (profile-file guard → `next build` → the merged `scripts/sizeReport.js`, which is not touched); existing scripts and dependencies unchanged.
- `deploy/RUNBOOK.md` — "Production profiles and bring-up" section (profile files, `--env-file` invocations, frontend production build, outside-host probe command list, record locations).
- `backend/tests/productionConfig.test.ts` — new extended forbidden-literal scan (js-yaml dev-dep already present from US-13).

## Out of scope

- Any change to `deploy/docker-compose.yml`, `deploy/cloudflared/**` (the example is already the placeholder-shaped production rule), `deploy/run-import.sh`, `backend/src/**`, `frontend/src/**`, `frontend/scripts/**` — and to any US-4/US-5/US-6/US-13/US-14 suite.
- TLS/DNS/tunnel-provider configuration (owner's host); scheduler registration (US-14, unchanged).
- Owner-written records under `docs/product/**` (the PR documents where they go; the owner writes them).
- Analytics/SEO; US-19/US-20/US-22; any `GET /activity` behaviour change (US-4 stands).
- Committing any real hostname, origin, IP or credential anywhere (AC-1's scan is the guard).

## Files likely touched

- `deploy/.env.example` (edit — comments)
- `frontend/.env.example` (edit — comments)
- `.gitignore` (edit — tunnel-copy ignore lines)
- `frontend/package.json` (edit — one added script; no dependency change)
- `deploy/RUNBOOK.md` (edit — new production-profile section)
- `backend/tests/productionConfig.test.ts` (new — extended scan)

**Not touched:** `deploy/docker-compose.yml`, `deploy/run-import.sh`, `deploy/cloudflared/*`, `backend/src/**`, `backend/Dockerfile`, `frontend/src/**`, `frontend/scripts/*`, `frontend/next.config.js`, all US-4/US-5/US-6/US-13/US-14 suites and fixtures, `docs/requirements/**`, `docs/architecture/**`, `docs/product/**`.

## Tasks

Ordered; config-only — no task may touch runtime source. Each ends with its verification and the ACs it serves.

1. **`deploy/.env.example` profile comments** — extend the `ACTIVITY_ALLOWED_ORIGINS` entry: name the two git-ignored profile files `deploy/.env.internal` / `deploy/.env.production`, state that each is a full copy of the machine's `.env` differing only in this variable, and that the api is started with `docker compose --env-file <profile> up -d api` while `run-import.sh` keeps the default `.env`. Example values: one loopback origin for internal, one RFC 2606 origin for production — nothing else.
   *Verify:* `cd backend && npx jest tests/dockerCompose` green (its `.env.example` content assertions unchanged); `git check-ignore deploy/.env.internal deploy/.env.production` reports both ignored. Serves AC-1, AC-5.
2. **`frontend/.env.example` profile note** — comments only: production builds take `NEXT_PUBLIC_API_URL` solely from git-ignored `frontend/.env.production`; the committed loopback value here is the dev/internal default; do not leave `NEXT_PUBLIC_API_URL` in `frontend/.env.local` when running `npm run build` or `npm run size-report:production` (it outranks the profile file). No new variable names.
   *Verify:* `cd frontend && npx jest` green (no suite reads the file); `git check-ignore frontend/.env.production` reports ignored. Serves AC-1.
3. **`frontend/package.json` — add `size-report:production`** — `"size-report:production": "test -f .env.production && grep -q '^NEXT_PUBLIC_API_URL=' .env.production && next build && node scripts/sizeReport.js"`. The guard fails the script when the profile file or the variable is missing, so a production report can never be produced from a loopback or unset base URL; no URL or hostname literal appears anywhere in the script text; `size-report` and `test:e2e` keep their committed loopback prefixes untouched; no dependency changes.
   *Verify:* `npm run size-report:production` exits non-zero with no `frontend/.env.production` present; with a scratch profile file carrying an RFC 2606 origin it builds and prints the `[size-report]` PASS line (scratch file deleted after); `npm run size-report` (loopback) still green. Serves AC-1, AC-4 (automated half).
4. **`deploy/RUNBOOK.md` — "Production profiles and bring-up" section** — repo-relative only: create the two compose profile files from `.env.example` (full-copy rule); bring the api up per profile with `--env-file`; run the internal check from the internal profile and the production check from the production profile; build the frontend for production from `frontend/` via `npm run size-report:production` (report output to the PR — AC-4's production artifact); the AC-3 outside-host probe list as commands the owner runs from **outside** the host against the hostname taken from the private tunnel config — `GET /activity` (expect 200, metadata+rows shape), `GET /`, `GET /import_run`, `GET /activity/deep`, one random path (expect 404 at the tunnel), `POST`/`PUT`/`DELETE /activity` (expect rejection), and a 61-request burst from one address (expect HTTP 429 on the 61st, recovery after the window) — reporting status codes and counts only; the paired Lighthouse runs (score delta only); and where each record is written (US-16 and US-5 story files, the sprint file — owner-written).
   *Verify:* manual read-through against this spec's env contract table; no absolute path, port other than the documented loopback default, hostname outside the placeholder vocabulary, or credential-shaped text (pre-checked by task 5's scan). Serves AC-2, AC-3, AC-4 (manual-half instructions), AC-1.
5. **`backend/tests/productionConfig.test.ts` — extended scan** — new Jest suite (js-yaml already a devDependency): scans `frontend/package.json`, `frontend/next.config.js`, `frontend/.env.example`, `deploy/.env.example`, `deploy/RUNBOOK.md`, `deploy/docker-compose.yml` for (a) the US-13 absolute-host-path patterns, (b) the credential-shape patterns (token/secret/password/api key/bearer assignments, private-key headers, long base64 runs), (c) URL/hostname tokens restricted to `${...}`, `127.0.0.1`/`localhost` (optional port) and RFC 2606 domains, (d) no bare IPv4 literal outside `127.0.0.1`; plus structural pins: `deploy/cloudflared/` holds exactly one committed `*.yml` (`activity-tunnel.example.yml`, `http_status:404` catch-all present, `${ACTIVITY_TUNNEL_HOSTNAME}` the only hostname token); `frontend/package.json` carries `size-report:production` with the profile guard and contains no `NEXT_PUBLIC_API_URL=` literal carrying a value; the existing loopback-prefixed scripts are intact; `.gitignore` contains the two tunnel-copy ignore lines.
   *Verify:* `cd backend && npx jest tests/productionConfig` green; fault injection — a scratch copy of a scanned file carrying a non-allowlisted hostname token, a non-loopback IPv4 literal and a filled `deploy/cloudflared/activity-tunnel.yml` make the scan fail (each scratch change reverted); `npx jest tests/dockerCompose tests/tunnelConfig tests/importWrapperScript` green unmodified. Serves AC-1, AC-5.
6. **Automated gate + artifact** — full suite runs and diff review.
   *Verify:* `cd backend && npx jest` and `cd frontend && npx jest` fully green with the US-4/US-5/US-6/US-13/US-14 suites unmodified; `cd frontend && npm run size-report` green with its stdout attached to the PR (loopback artifact); `git diff origin/main...HEAD` shows only the Files-likely-touched list, `frontend/package.json`'s diff limited to the one added script, no `backend/src/**` or `frontend/src/**` hunk. Serves AC-5, AC-4 (automated half).
7. **Owner-host verification sequence — Manual (user)** (runs on the owner's host; nothing here is automated in CI): create the profile files with real values; `docker compose --env-file .env.production up -d api`; confirm the tunnel daemon serves the private config copy; run AC-2 (fresh visitor, console clean, offline replay via api stop/restart); run AC-3's probe list from outside the host and record the statuses/counts in the US-16 and US-5 story files (closing US-5/AC-5's deferred check in both records); run `npm run size-report:production` and attach its report output to the PR; run the paired Lighthouse runs and record the score delta; re-confirm the +30 KB stand-in (sprint file). Report agreement, statuses, counts and score delta only — never values.
   *Verify:* owner's records in the story/sprint files at sprint exit. Serves AC-2, AC-3, AC-4 (owner halves).

## Test plan

- **Unit/config (Jest, this container):** new `productionConfig.test.ts` (scan + structural pins) alongside the untouched `dockerCompose.test.ts`, `tunnelConfig.test.ts`, `importWrapperScript.test.ts` and the whole backend suite; full frontend suite (US-6 after-render and offline-cache behaviour proven in components, mocked fetch — nothing mocked or changed by this story).
- **Build (this container):** `npm run size-report` loopback regression (artifact on PR); `size-report:production` guard behaviour proven with an RFC 2606 scratch profile file.
- **Owner's host (Manual):** compose bring-up per profile, fresh-visitor pass, outside-host tunnel probes, production size report, Lighthouse pair — all per task 7.
- **AC → verification map:** AC-1 → tasks 1–3, 5 (automated); AC-2 → task 4 (docs) + task 7 (Manual, user); AC-3 → task 4 (docs) + task 7 (Manual, user); AC-4 → tasks 3, 6 (automated half) + task 7 (Manual, user halves); AC-5 → tasks 5–6 (automated) + diff review.
- **NFR-1 budget:** the size report is the measurement against the +30 KB planning stand-in; the Lighthouse pair (≤ 3 points) is a Manual (user) host check on the owner's host — no container-side stand-in exists or is invented.

## Assumptions

- The owner's tunnel domain exists (owner-confirmed 2026-12-31) and TLS/DNS/provider config is in place on the host (story out-of-scope note); real values live only in the git-ignored files named above.
- `ACTIVITY_ALLOWED_ORIGINS` is the allowlist variable AC-1's "`CORS_ORIGINS`" wording refers to (US-13 spec records the identical naming note); the shipped name stands.
- The real tunnel origin cannot be baked into any build produced in this container (its value is host-only), so AC-4's production-build size-report artifact is a Manual (user) run attached to the PR; the loopback artifact covers the script path in CI.
- Profile files are hand-maintained full copies of `deploy/.env`; the runbook says so and the review note flags drift risk.
- Owner (or product owner) writes the records under `docs/product/**`; this PR documents where they belong and never edits those files.

## Risks

- **Profile drift:** `deploy/.env.internal` / `deploy/.env.production` diverging from the machine's `.env` in variables other than the allowlist breaks interpolation at start time. Mitigation: full-copy rule in `.env.example` and runbook; compose fails loudly on missing no-default variables.
- **`.env.local` outranking the frontend production profile** silently bakes the loopback URL into a production bundle. Mitigation: explicit note in `frontend/.env.example` and runbook; AC-2's fresh-visitor pass catches a wrong baked URL (cross-origin fetch fails); the `size-report:production` guard requires the profile file to define the variable.
- **Wrong profile at bring-up locks out verification.** Mitigation: dual-profile mechanism itself (sprint-7 exit condition) — internal and production checks are one `--env-file` flag apart.
- **Committed-file hygiene** — the one new script line and the edited comments are commit material. Mitigation: task 5's extended scan plus the pre-merge `git diff --cached` review.

## Deviations from architecture

None. No new component, inter-component dependency, data store or deployment change; ADR-1/ADR-2/ADR-5 are followed as written.

## Open questions

- **OQ-1 (wording, for owner/PO):** AC-1 names the allowlist variable `CORS_ORIGINS`; the merged US-5 mechanism is `ACTIVITY_ALLOWED_ORIGINS`. This spec settles on the shipped name (AC-5 forbids touching its code/suites). Confirm the AC refers to that variable.
- **OQ-2 (verification placement, for owner):** AC-4's size-report "on the production build, artifact on the PR" needs the real hostname baked in at build time, which only the owner's host has; allocated as Manual (user) with the artifact attached to the PR before merge. Confirm.
- **OQ-3 (records ownership, for owner):** AC-3 requires the pass recorded "in both this story's file and US-5's record" — `docs/product/**` files are owner/PO-owned; the owner writes both records after the probes.

## Branch name

`agent/us-16-production-tunnel-hostname` (from the story; this config spec itself ships on the gate branch `agent/us-16-config-spec`, US-14 precedent — spec merges before implementation starts).

## Progress log

- Task 1 DONE — `deploy/.env.example` profile comments added; `npx jest tests/dockerCompose` green (29 tests); `git check-ignore` reports `deploy/.env.internal` and `deploy/.env.production` ignored. Commit 31d43f8.
- Task 2 DONE — `frontend/.env.example` profile note added; `npx jest` in `frontend/` matches the main baseline (557 passed / 2 pre-existing ChatOverlay failures, identical on a clean origin/main tree — see Deviations); `git check-ignore frontend/.env.production` ignored. Commit dedd460.
- Task 3 DONE — `size-report:production` script added verbatim; exits 1 with no `frontend/.env.production`; with a scratch RFC 2606 profile file it builds and prints the `[size-report]` PASS line (scratch deleted after); `npm run size-report` loopback green (delta +13679 B vs +30000 B budget). Commit 45b239e.
- Task 4 DONE — RUNBOOK "Production profiles and bring-up (US-16)" section added (profile files + full-copy rule, per-profile `--env-file` api bring-up, production build, outside-host probe list with statuses/counts only, Lighthouse pair, owner-written record locations); manual read-through against the env-contract table done; forbidden-pattern pre-check clean (formal scan is task 5). Commit ef4b4e3.
- Task 5 DONE — `backend/tests/productionConfig.test.ts` green (31 tests); fault injection all caught and reverted: non-allowlisted hostname token in the runbook fails the hostname-allowlist case, non-loopback IPv4 in `frontend/.env.example` fails the IPv4 case, a filled `deploy/cloudflared/activity-tunnel.yml` (git-ignored, still caught by the directory pin) fails the tunnel-directory case; `tests/dockerCompose tests/tunnelConfig tests/importWrapperScript` green unmodified (4 suites / 86 tests with the new suite); `.gitignore` carries the two tunnel-copy lines (example stays un-ignored per `git check-ignore`). Commit c0e4d93.
- Task 6 PARTIAL — diff review Met: `git diff origin/main...HEAD` touches exactly the six Files-likely-touched files, `frontend/package.json` delta is the one added script line (no dependency entries), no `backend/src/**`/`frontend/src/**`/`frontend/scripts/**`/compose/cloudflared hunk; pinned suites run green unmodified (backend hardening/deploy suites 10 suites / 139 tests; frontend activity suites 31 suites / 544 tests); loopback size-report PASS retained as the PR artifact. Full-suite totals: backend 901 passed / 1 skipped / 1 failed, frontend 557 passed / 2 failed — the 3 failures reproduce identically on a fresh origin/main (e86b07c) checkout in this container (see Deviations) and are not fixable in scope.
- Task 7 — owner's Manual host sequence; not attempted in the container, per the spec. Runbook documents it (task 4).

Acceptance-criteria evidence:

| AC | Status | Evidence |
| --- | --- | --- |
| AC-1 | Met | `npx jest tests/productionConfig` green (31 tests, commit c0e4d93); `tests/dockerCompose` (29) and `tests/tunnelConfig` green unmodified; `git check-ignore` covers both compose profile files, the frontend production profile and filled tunnel copies; fault injections (bad hostname, bare IPv4, filled tunnel copy) each fail the scan |
| AC-2 | Manual (user) | Runbook section documents the fresh-visitor check (task 4); the container cannot reach the deployed page/tunnel edge — not attempted |
| AC-3 | Manual (user) | Probe list (statuses/counts only) documented in the runbook (task 4); probes must run outside the owner's host — not attempted |
| AC-4 | Automated half Met; production/Lighthouse half Manual (user) | `npm run size-report` PASS stdout (loopback artifact, delta +13679 B vs +30000 B budget); `size-report:production` guard proven non-zero without the profile file and PASS with an RFC 2606 scratch profile; production build with the real origin + Lighthouse pair run on the owner's host (task 7) — not attempted here |
| AC-5 | Met for the runs in scope; full-suite "fully green" Not met in this container (pre-existing) | Diff review as above; pinned US-4/US-5/US-6/US-13/US-14 suites run green with empty diffs except `importerEntrypoint.test.ts` (1 test) and frontend `ChatOverlay.test.tsx` (2 tests), which fail identically on fresh origin/main e86b07c in this container (see Deviations) |

## Deviations

- Task 6's "fully green" full-suite gate is not attainable in this container at the
  base commit: `backend/tests/importerEntrypoint.test.ts` (US-13 suite, 1 test —
  per-day totals mismatch against its pinned `--now` fixture) and
  `frontend/src/components/__tests__/ChatOverlay.test.tsx` (2 tests —
  `jest.spyOn(global, 'fetch')` cannot work: the lockfile-pinned jsdom 26.1.0
  provides no `fetch` and `jest-environment-jsdom` 30.5.2 installs none) fail
  identically on a clean origin/main (e86b07c) checkout (verified in a fresh
  worktree and after `git stash` + strict `npm ci`). Both suites are outside
  this story's scope (fixing them would edit `backend/src`-adjacent pinned
  fixtures or `frontend/src/**`), so they are reported, not fixed; every other
  suite passes.

