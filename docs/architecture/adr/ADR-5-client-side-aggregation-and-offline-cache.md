# ADR-5: One pre-grouped dataset, aggregated in the browser, with a browser-cached fallback

Status: accepted

## Context
The section needs a heatmap, a measure switch (tokens or prompts), per-day details, totals, streaks, model and task splits, and model and task filters (FR-2 to FR-11). The page is a static export, must not slow the home page, must work on phones, and must still show data when the backend is unreachable (FR-19). The owner chose a browser cache plus a notice for the offline case.

## Options considered
### Option A: API returns one pre-grouped dataset per range; the browser filters and aggregates
- Pros: one request; filter and measure changes are instant with no further requests; the same payload can be cached whole for offline use; the API stays simple.
- Cons: the payload grows with the number of distinct (day, model, task type, tool) combinations; the aggregation logic lives in the front end.

### Option B: Server-side aggregation per filter combination
- Pros: small responses.
- Cons: every filter change is a tunnel round trip to the owner's machine; the offline cache would hold only the views the visitor already opened.

## Decision
Option A.
- **API:** `GET /activity` returns metadata (time zone, as-of date, last-updated timestamp, the task type list, the models and tools seen) and rows of daily usage grouped by day, model, task type and tool, each with input tokens, output tokens and prompt count. Days with no usage are absent; the client fills them as empty cells (FR-3). The response contains no prompt or response content (NFR-5).
- **Client:** a client-side section under the hero. It fetches after first render with a short timeout. It computes totals, splits, streaks, filters and the five shading levels (empty plus four levels based on quartiles of the non-zero days in view, as in GitHub). Streaks are measured against the dataset's as-of date, so an offline view is consistent with the cached data.
- **Fallback:** after each successful fetch the client stores the payload in `localStorage`. If a later fetch fails or times out, it renders the stored copy with its last-updated date and an "offline, showing last known data" notice. A first-time visitor with no copy sees a friendly empty state. The rest of the page is unaffected. The section reserves its height to avoid layout shift.
- **Earlier periods and tools (FR-21, FR-22, in the first release per the owner):** the client lets the visitor pick a period; each period is a separate `GET /activity` request cached under its own key, and the offline copy is used for whichever periods were previously loaded. A tool breakdown and filter work the same way as the model and task type ones, from the same payload.
- **Rendering:** a purpose-built grid (SVG or CSS grid) with no charting library, to keep script weight small. Details open on tap or Enter, not only on hover. Cells have text alternatives and the same data is available as a table (NFR-9).

## Consequences
- Positive: fast interaction; one tunnel call per visit; graceful degradation without server work.
- Negative or accepted trade-offs: the offline copy is per browser, not shared, so a first-time visitor during downtime sees nothing; the aggregation logic needs thorough unit tests; if usage grows to many models and task types the payload could exceed the target in NFR-2, and the grouping would then need coarsening.

## Related
Requirements: FR-2 to FR-11, FR-18 to FR-22. NFRs: NFR-1, NFR-2, NFR-4, NFR-8, NFR-9. Supersedes: none.
