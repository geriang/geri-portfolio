# US-16: Production tunnel hostname and build

Status: approved

## Story

As the site owner, I want the production frontend build pointed at my tunnel hostname (which now exists — owner confirmed 2026-12-31), the CORS allowlist set to the real portfolio origins, and the cross-origin path proven on the live stack, so that visitors on my public site see the activity section fed by the containerised API — and the last deferred public-surface check from sprint-2 (US-5/AC-5) finally runs against the real tunnel.

Origin: backlog US-16, unblocked by the owner's tunnel domain existing (the backlog's "blocked on the owner creating a domain" risk — resolved at sprint-7 planning). US-5 delivered the tunnel **rule** as an example artifact (PR #30) and its US-5/AC-5 host check was deferred here; US-13 delivered the compose stack (PR #77); every check so far ran against `localhost` and placeholder origins. The hostname value itself stays out of every committed file — the tunnel config and env files carry placeholders, the real values live in the git-ignored local file (aliasing/hygiene rule).

## Requirements

FR: — (no new functional behaviour; this story makes the existing section serve from production). BR: BR-2, BR-7. NFR: NFR-1, NFR-6. ADR: ADR-2 (tunnel exposure), ADR-5 (client-side aggregation/cache).

## Acceptance criteria

- AC-1: Given the compose and deploy configuration after this story, when the committed-file scan and config assertions run, then the frontend production build takes the API base URL solely from the build-time env variable (US-6's fetch already reads it — no URL literals added), the api's CORS allowlist is fed solely from the `CORS_ORIGINS` env var (US-5's mechanism) now wired through the compose env contract, the tunnel config artifact carries only the `/activity` route rule and hostname **placeholders**, and no real hostname, origin or credential appears in any committed file (scan extends US-13's forbidden-literal test to the frontend build config and `.env.example` additions). (Verified by: Jest config assertions on the compose/tunnel YAML and the scan test; BR-2, BR-7, NFR-6, ADR-2.)
- AC-2: Manual (user): Given the production stack running on the owner's host (compose api + tunnel daemon on the real hostname, frontend served from the portfolio origin over HTTPS), when the owner opens the home page as a fresh visitor, then the activity section renders below the hero with real data fetched **cross-origin** from the tunnel hostname, the hero and text render before any activity data arrives (the US-6 after-render rule holds in production), the browser console shows no CORS or mixed-content errors, and the offline cache still stores and replays the payload (US-11's notice path reproducible by stopping the api); the owner reports agreement and observable behaviour only, never values. (BR-2, ADR-2, ADR-5.)
- AC-3: Manual (user), closing US-5/AC-5's deferred check (record the pass in both this story's file and US-5's record): against the **real tunnel hostname**, from outside the host: `GET /activity` returns 200 with the metadata+rows payload shape; every other path (`/`, `/import_run`, `/activity/deep`, one random path) returns 404 at the tunnel; `POST`/`PUT`/`DELETE` on `/activity` are rejected; and the 61st request within a minute from one address returns HTTP 429, then recovers. Report status codes and counts only. (NFR-6, BR-2, ADR-2.)
- AC-4: Given the production frontend build, when the size report runs on the home route, then the activity section's added client JavaScript is within the +30 KB gzipped planning stand-in (size-report artifact attached to the PR — same report the sprint-3 exit accepted) and the build contains no request from the section before first paint (the US-6 after-render rule holds in the production bundle). (Verified by: the merged frontend build size-report script on the production build, artifact on the PR; NFR-1, ADR-5.) Manual (user): when the owner runs the paired Lighthouse runs on the production URL (with and without the section — container-side checks cannot reach the deployed page), then the home-page performance score drops by at most 3 points and no section request precedes first paint in the report; the owner reports the score delta only. (NFR-1, ADR-5.)
- AC-5: Given the merged diff, when reviewed, then it adds no new route, listener, dependency with a network surface, or frontend fetch behaviour: the api's public surface is exactly what US-5 hardened (helmet, CORS allowlist, trust proxy, rate limit) with only config values changed, and the US-4/US-5/US-6/US-13/US-14 suites pass unchanged. (Verified by: full backend and frontend suite runs with those suites unmodified plus diff review of dependency deltas; NFR-6, BR-7.)

## Out of scope

- TLS certificate, DNS and tunnel-provider configuration (owner's host, already in place per the 2026-12-31 confirmation; ADR-2 owns the mechanism, not the provider console).
- Any hostname, origin or IP value committed anywhere (AC-1's scan is the guard — placeholders in tracked files only).
- Analytics, SEO, or anything outside the activity section on the home page.
- US-19/US-20/US-22 (Could set — re-confirmed unscheduled 2026-12-31).
- Earlier periods, tool split, or the site-wide accent change — unchanged backlog positions.
- Any new API behaviour: `GET /activity` stays exactly as US-4 serves it.

## Dependencies

US-5 (hardening + example tunnel rule, PR #30) and US-6 (section fetches from the env-configured base URL, PR #35), plus the compose stack (US-13, PR #77) and daily cadence (US-14, PR #81) — all merged; the owner's tunnel domain (exists — owner confirmed at sprint-7 planning, values in the git-ignored local file). No design pass and no spec beyond a short config spec under `docs/specs/` (config wiring only — spec before implementation, US-14 precedent). AC-2/AC-3/AC-4's owner halves depend on the live host.

## Design needed

no: every mechanism exists (US-5's CORS allowlist and tunnel rule, US-6's env-driven fetch, US-13's compose env contract) — this story wires real values through placeholder-shaped config and proves them on the host; the config spec settles which env vars and files change.

## Branch name

agent/us-16-production-tunnel-hostname

## Notes

- Where the work lives: the compose/env contract under `deploy/` (real CORS origins wired through the existing `CORS_ORIGINS` variable), the tunnel config artifact (example → production shape, values still placeholdered), the frontend build's env wiring (`NEXT_PUBLIC_API_URL` per ADR-1's contract), `.env.example` documentation, and a short config spec.
- Merge-timing note for the owner: flipping `CORS_ORIGINS` to production origins while the internal stack still shares the same compose file can lock out the internal check — the config spec must give both origins their own env profile (host-specific env files, not committed lists), so internal and production verification coexist; review this explicitly.
- AC-3's negative probes run from **outside** the host (the point of US-5/AC-5 was the tunnel edge, not the node process); the US-5 story's own rate-limit/404 tests stay as the automated gate — this AC is the record of them working through the real edge.
- AC-4's Lighthouse pair is the NFR-1 "before and after" the requirements name; the +30 KB figure remains the owner-confirmed planning stand-in (backlog assumption) — the owner re-confirms it with this production pair and that confirmation is recorded in the sprint file.
- Public hygiene: no absolute paths, no real hostnames anywhere in commits, PR text or commits — same scan US-13 added covers deploy and frontend config files.

## Type

enabler

## UX needed

no: no screens or visual changes; the section ships as designed to production. (If AC-2's fresh-visitor pass surfaces a visual/UX mismatch, it is recorded and sliced separately, not fixed here.)
