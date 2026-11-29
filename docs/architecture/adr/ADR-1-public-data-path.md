# ADR-1: Visitors read activity data from the owner's backend over REST at runtime

Status: accepted

## Context
The portfolio front end is a Next.js static export (`output: 'export'`) hosted on Netlify. The owner's backend (Express + SQLite) and the new usage database run on the owner's own machine (BR-7). Visitors need the heatmap to load without a login (BR-2). Data up to one day old is fine (BR-8). The page must still load, and show the last known data, when the machine is unreachable (FR-19). The owner answered that visitors should get the data through a REST call to the backend, not through a published file.

Because the site is a static export, a build-time fetch would freeze the data at the last deploy. A runtime fetch from the browser is needed for the data to move without a redeploy.

## Options considered
### Option A: Browser fetches a read-only REST endpoint on the owner's backend at runtime
- Pros: matches the owner's choice; data is as fresh as the last import without redeploys; reuses the existing Express backend; one source of truth.
- Cons: the owner's machine is reachable from the internet (handled by ADR-2); the page depends on the machine being up (handled by ADR-5 fallback).

### Option B: Daily job publishes a JSON snapshot to static hosting
- Pros: nothing on the owner's machine is exposed; always available.
- Cons: not what the owner chose; adds a publish step and a second copy of the data.

### Option C: Fetch at build time and rebuild daily
- Pros: no runtime dependency.
- Cons: needs a daily Netlify build trigger; data can be up to a day plus build time old; build fails or uses stale data when the machine is off.

## Decision
Option A. Add a single read-only `GET /activity` endpoint to the existing backend. It returns the pre-grouped daily dataset for a date range (default: the most recent 12 months, FR-20; an optional range parameter supports FR-21). The browser calls it after the page renders, never during the static build.

## Consequences
- Positive: simple; fresh within one day; no deploy coupling.
- Negative or accepted trade-offs: the API base URL is baked in at build time (`NEXT_PUBLIC_API_URL`) and must point at the public tunnel hostname for the production build; downtime shows cached or empty data (ADR-5).

## Related
Requirements: FR-1, FR-16, FR-18, FR-19, FR-20, FR-21, BR-2, BR-7, BR-8. NFRs: NFR-1, NFR-2, NFR-3, NFR-4. Supersedes: none.
