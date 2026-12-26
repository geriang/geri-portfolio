# Spec: US-11 Offline fallback and empty states

Status: approved (owner, 2026-12-26)

## Goal

US-11 — the activity section keeps rendering the last successfully fetched payload (with its own last-updated date and an offline notice) when the API is unreachable, times out, returns 5xx or 429, and shows an approved empty state when there is no data at all, so the home page always presents a complete, honest section.

## Design

`docs/design/US-11-offline-fallback-empty-states.md` (approved, owner 2026-12-26) — cache module (`activityCache.ts`), failure taxonomy (`activityFailure.ts`), pure band-model resolver (`statusBand.ts`) and the notice/empty-state component pattern (`StatusBand.tsx`, `UnavailableNotice.tsx`, `ActivityRetryButton.tsx`).

## Scope

- Client-side only, inside `frontend/src/components/activity/` plus its tests and `frontend/tests/e2e/`.
- One new `localStorage` key (`activity.payload.last-12m`) holding the exact parsed payload JSON.
- The 5 s fetch timeout, the ≤ 6 s settle bound and the four failure classes, as named constants and a taxonomy module.
- The status band (R-N) between the US-9 measure block and the US-8 totals block, with its five variants, and the in-grid unavailable notice.
- The visitor-activated Retry control — the only retry that exists.

## Out of scope

- Any change to what the API serves or when imports run (US-4, US-14); no backend file is touched.
- Per-period cache keys for the earlier-period picker (US-19) — the key already derives from a logical period id so US-19 extends it without a migration.
- Keyboard grid navigation and the table alternative (US-12); the measure switch and splits themselves (US-9) — this story only renders them from a cached payload.
- Automatic retry, background refresh, polling, cache TTL or eviction.
- Filters (US-10), tool split (US-20), period picker (US-19), component/deployment changes, any `docs/ux/`, `docs/requirements/`, `docs/architecture/` or `docs/product/` edit.

## Acceptance criteria

Copied verbatim from `docs/product/stories/US-11-offline-fallback-empty-states.md`; never added to, dropped or reworded.

- AC-1: Given a successful `GET /activity` response, when the payload renders, then the exact payload JSON is written to `localStorage` under the documented activity key, and the "last updated" line shows the payload's last-updated metadata in both the live and later cached renders. (Verified by: RTL test asserting the stored JSON equals the fetched payload and the last-updated line matches its metadata; FR-18, ADR-5.)
- AC-2: Given a previously cached payload, when the API is unreachable, times out (5 s), returns 5xx or 429, then the section renders the cached heatmap, totals and splits with their original last-updated date plus the approved offline notice within 6 s of the failed attempt; every other home-page section renders; the console has no uncaught errors. (Verified by: Playwright with the API route aborted, delayed past 5 s, and stubbed to 500/429, with a pre-seeded cache; FR-19, NFR-4, ADR-5. Closes the interim "reserved placeholder with no message" state recorded in the sprint-3 Risks.)
- AC-3: Given no cached payload and a failed API attempt, when the section settles, then it shows the approved first-visit empty state inside its reserved blocks — other sections unaffected, no layout shift, no uncaught console errors — and never renders `NaN`, blank tiles or a spinner that outlives the 6 s bound. (Verified by: Playwright with storage cleared and the route aborted; FR-19, NFR-4.)
- AC-4: Given a valid response with `rows: []` (tracked but no usage), when the section settles, then the zero-data state is visibly the approved empty-state variant distinct from the offline notice, with the payload's last-updated date still shown. (Verified by: RTL test over an empty-rows payload asserting the distinct state and the last-updated line; FR-18, FR-19.)
- AC-5: Given `localStorage` is unavailable or its write throws (quota exceeded, disabled storage), when a fetch succeeds, then the section still renders live data, the failure is swallowed without an uncaught error, and no prompt- or response-like content ever appears in what is cached — a marker-text payload fails the cache-content assertion. (Verified by: RTL tests stubbing `Storage.prototype.setItem` to throw, plus a cached-value marker scan; NFR-4, NFR-5, BR-1.)
- AC-6: Given a cached payload from a previous day, when the owner reloads with the API blocked, then the offline notice states the cache's own last-updated date, not today's date, and a subsequent successful fetch replaces the cache and clears the notice. (Verified by: RTL test with a stale seeded cache, blocked then unblocked route; FR-18, FR-19.)
- AC-7: Given the offline notice (cached render) or the first-visit unavailable message, when the visitor activates its Retry control, then exactly one new `GET /activity` request is issued (no automatic or background retry exists), a success replaces the notice with live data and updates the cache (AC-1 behaviour), and a further failure returns to the same notice state within the 6 s bound with no uncaught errors. (Verified by: RTL test with a fetch spy counting one request per activation and stubbed success/failure outcomes; FR-19, NFR-4, ADR-5; the control follows the Retry affordance in UX flows F-2, its final form settled at the sprint start gate.)
- AC-8: Manual (user): Given the merged branch and the dev server at `http://localhost:3000`, when the owner (a) loads once with the API up, then blocks the API port in DevTools and reloads, and (b) clears site storage, blocks the API and reloads, then observation (a) shows cached data with the offline notice (and working Retry) and (b) shows the empty state, both matching the approved wireframes; the owner reports agreement only, never values. (FR-19, NFR-4.)

## UI criteria

Copied verbatim from `docs/ux/screens/US-11-offline-fallback-empty-states.md` (Status: approved, owner 2026-12-26).

| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given a successful fetch, when the payload renders, then `localStorage` holds the response JSON string-equal under the activity payload key (test reads the single `activity.payload.*` key; its exact naming follows the OQ-U11-4 decision) and the band shows `Last updated {metadata.lastUpdated → D Mon YYYY, HH:mm} (Singapore time)`. | US-11/AC-1 (FR-18, ADR-5) | RTL + storage spy |
| UI-2 | Given a seeded cache, when the route is aborted, delayed past 5 s, and stubbed 500 and 429, then within 6 s of the attempt the section renders the cached heatmap, tiles and splits with the warning notice (`Showing the last saved data. …`) and a Retry button; other home-page sections render; the console has no uncaught errors. | US-11/AC-2 (FR-19, NFR-4) | Playwright (4 failure classes) |
| UI-3 | Given cleared storage, when the route is aborted, then the band is empty, the grid block shows the info notice `Activity data is not available right now. Please try again later.` + Retry, toolbar/tiles/splits contain no text, no `NaN`/spinner persists past 6 s, and the band/grid heights are 74/95/139 px (≥ 768 / 640–767 / < 640) and 122/184 px (fine/coarse). | US-11/AC-3 (FR-19, NFR-4) | Playwright with storage cleared |
| UI-4 | Given `rows: []`, when the section settles, then the band shows `No activity recorded yet. …` **plus** the last-updated line, no Retry button is present (distinct from the offline notice), the grid is all level-0, tiles show the US-8 zero state, and split headings render with empty row areas. | US-11/AC-4 (FR-18, FR-19) | RTL empty-rows |
| UI-5 | Given `Storage.prototype.setItem` throws (and `localStorage` accessor throws), when a fetch succeeds, then live data still renders, no uncaught error is recorded, and the written cache value (when writable) contains no fixture marker text. | US-11/AC-5 (NFR-4, NFR-5, BR-1) | RTL storage stubs + marker scan |
| UI-6 | Given a cache seeded with `lastUpdated` = yesterday and the route blocked, when the section settles, then the notice states yesterday's date (not today's); when the route unblocks and Retry is activated, then the notice clears, the band shows the fresh payload's last-updated and storage holds the new JSON. | US-11/AC-6 (FR-18, FR-19) | RTL stale-cache → unblock → Retry |
| UI-7 | Given the offline or unavailable notice, when Retry is activated (click, and second click while in flight), then the fetch spy counts exactly one request, the button shows `Retrying…` + `aria-busy` and ignores the second click; on success the notice is replaced by the last-updated line and `document.activeElement` is the grid scroll container; on failure the same notice shows and focus is back on Retry; no further requests occur without activation. | US-11/AC-7 (FR-19, ADR-5) | RTL fetch spy + focus assertions |
| UI-8 | Given a fixture whose first active day is `asOfDate − 40 days`, then the band shows `Tracking started recently, so earlier months are empty.` + last-updated; given `asOfDate − 200 days`, then only the last-updated line shows. | §9 early-data note (US-6 deferral; FR-19 support) — placement OQ-U11-1 | RTL table-driven |
| UI-9 | Given the five settled states (live, zero-data, offline, unavailable, retrying-frozen) plus loading at one pointer mode, then the band height (74 px ≥ 768 · 95 px 640–767 · 139 px < 640) and the grid block height (122/184 px fine/coarse) are identical across states and the card-bottom bounding y is equal (±0) at viewports 1440, 700 and 360 px. | design-system §1.5, US-6 no-shift convention; NFR-4 | Playwright geometry suite |
| UI-10 | Given the merged branch and the dev server at `http://localhost:3000`, when the owner (a) loads once with the API up, blocks the API port, reloads, and (b) clears site storage, blocks the API and reloads, then (a) shows cached data with the offline notice and a working Retry and (b) shows the unavailable notice + Retry, both matching this wireframe; agreement only, never values. | US-11/AC-8 | Manual (user) |

## Files likely touched

New:
- `frontend/src/components/activity/activityCache.ts`
- `frontend/src/components/activity/activityFailure.ts`
- `frontend/src/components/activity/statusBand.ts`
- `frontend/src/components/activity/StatusBand.tsx`
- `frontend/src/components/activity/UnavailableNotice.tsx`
- `frontend/src/components/activity/ActivityRetryButton.tsx`
- `frontend/src/components/activity/__tests__/activityCache.test.ts`
- `frontend/src/components/activity/__tests__/activityFailure.test.ts`
- `frontend/src/components/activity/__tests__/statusBand.test.ts`
- `frontend/src/components/activity/__tests__/StatusBand.test.tsx`
- `frontend/src/components/activity/__tests__/UnavailableNotice.test.tsx`
- `frontend/src/components/activity/__tests__/ActivityRetryButton.test.tsx`
- `frontend/src/components/activity/__tests__/OfflineFallback.test.tsx`
- `frontend/tests/e2e/offline-fallback.spec.ts`

Modified:
- `frontend/src/components/activity/useActivity.ts`
- `frontend/src/components/activity/ActivitySection.tsx`
- `frontend/src/components/activity/ActivityGrid.tsx` (one optional `scrollRef` prop)
- `frontend/src/components/activity/activityCopy.ts`
- `frontend/src/components/activity/activityTokens.ts`
- `frontend/src/components/activity/dayGrid.ts` (additive `daysBetween`)
- `frontend/src/components/activity/summaryStats.ts` (export `formatDateInText`, add `formatLastUpdated`)
- `frontend/src/components/activity/activity.css`
- `frontend/src/components/activity/__fixtures__/activityFixture.ts`
- `frontend/src/components/activity/__tests__/ActivitySection.test.tsx` (four interim-placeholder assertions, OQ-D4)

## Tasks

Ordered by dependency; each ends with its verification and the criteria it serves. Follow the design's interfaces exactly; deviations are recorded in the Progress log, not silently absorbed.

1. **Re-sync after US-9 merges.** `git switch main && git pull --ff-only`, then branch `agent/us-11-offline-fallback-empty-states`. Confirm `.activity-measure-block`, `.activity-totals-block` and `.activity-splits-block` exist in `activity.css` and that the band's insertion point sits between the first two; confirm `ActivityGrid`'s props still match the design's `scrollRef` assumption (design OQ-D7). Verify: `git log -1 --oneline` shows the US-9 merge in main's history and `npm test` in `frontend/` is green before any edit. Serves: precondition for AC-2 ("cached heatmap, totals and splits").
2. **Failure taxonomy module.** Create `activityFailure.ts` (`FETCH_TIMEOUT_MS = 5000`, `SETTLE_LIMIT_MS = 6000`, `FetchFailureClass`, `classifyFetchFailure`) per the design signature, import-free. Verify: `npx jest activityFailure` green over the full classification table (abort → `timeout`, reject → `network`, 429/500/404 → `http`, bad JSON / failed parse / over-cap range → `parse`) and the two constants asserted equal to 5000/6000. Serves: AC-2, AC-3 (the four failure classes exist and are distinguishable in tests).
3. **Cache module.** Create `activityCache.ts` (`ACTIVITY_CACHE_KEY_PREFIX`, `DEFAULT_PERIOD_ID`, `MAX_CACHED_VALUE_BYTES`, `StorageLike`, `activityCacheKey`, `readCachedPayload`, `writeCachedPayload`, `resolveStorage`) with `parseActivityPayload` re-validation on write **and** read, and no operation able to throw. Verify: `npx jest activityCache` green — key derivation, round trip, `getItem`/`setItem` throwing stubs, absent storage, corrupt JSON, unknown-key value → `null`, `FIXTURE_MARKER` absent from every written value, and the 12-month fixture's serialized value under `MAX_CACHED_VALUE_BYTES` (raw-char size pin derived from NFR-2's ≤ 100 KB gzip response cap — the cached value must stay the smaller of the two). Serves: AC-1, AC-5, AC-6.
4. **Day-distance helper.** Add `daysBetween(from, to)` to `dayGrid.ts` (UTC-ms difference, `RangeError` on invalid/inverted endpoints). Verify: `npx jest dayGrid` green with new cases for 0, 59, 60, 61 and an inverted range. Serves: AC-4 support (UI-8 threshold).
5. **Date/time labels.** In `summaryStats.ts` export the existing `dateInText` as `formatDateInText` (it is the `MONTH_SHORT` table's only public door — the tables themselves stay private in `summaryStats.ts` and `dayDetails.ts`), add `formatLastUpdated(lastUpdated)` using the `dayGrid` `Intl.DateTimeFormat({ timeZone: CLIENT_TIME_ZONE })` precedent, and add `formatCachedDate(lastUpdated)` returning the Singapore **calendar day** (`Ymd`) of the payload's instant through the existing `dayGrid.todayInTimeZone(new Date(lastUpdated))`. Verify: `npx jest summaryStats` green — `2026-11-27T16:15:00.000Z` → `formatLastUpdated` gives `28 Nov 2026, 00:15` and `formatCachedDate` gives `2026-11-28` (the UTC date differs from the Singapore date, so a naive `slice(0, 10)` fails this case), minutes zero-padded, `null`/garbage → `null`, **including a non-date string such as `'not-a-date'`** (both formatters pre-guard with `Number.isNaN(new Date(value).getTime())` because `todayInTimeZone` does not throw on an `Invalid Date`), and no output ever contains `NaN` or `Invalid Date`. Serves: AC-1, AC-4, AC-6.
6. **Copy.** Add the nine constants to `activityCopy.ts` exactly as specified in the design (`OFFLINE_NOTICE_LEAD`, `UNAVAILABLE_NOTICE`, `NO_DATA_YET`, `EARLY_DATA_NOTE`, `LAST_UPDATED_PREFIX`, `SINGAPORE_TIME_SUFFIX`, `NOTICE_SENTENCE_END`, `RETRY`, `RETRYING`). Verify: `npx jest activityCopy` (new copy-purity case, reading `docs/ux/design-system.md`) confirms each constant appears verbatim in the §9 approved set or is a byte-exact fragment of one, that no constant introduces a sentence absent from §9, and `npm run lint` is clean. Serves: AC-2, AC-3, AC-4 (approved strings only, §7 "never show codes").
7. **Status colours.** Add `StatusSurfaceName` + `statusColor(name)` to `activityTokens.ts`. Verify: `npx jest tokenPurity` green (no new hex outside the facade) and a new assertion that `statusColor('warning')`/`('info')` equal the `tokens.json` values. Serves: AC-2, AC-3 (notice styling, contrast pair from tokens).
8. **Band model resolver.** Create `statusBand.ts` (`EARLY_DATA_THRESHOLD_DAYS`, the four band interfaces, `BandModel`, `resolveBandModel`, `firstActiveDay`, `isEarlyData`) — pure, no `Date.now()`. `resolveBandModel` is also the **only** place the offline `noticeLabel` and the last-updated line are composed, from the design's fragments (`OFFLINE_NOTICE_LEAD + ' ' + LAST_UPDATED_PREFIX + formatDateInText(formatCachedDate(lastUpdated)) + NOTICE_SENTENCE_END`), so no punctuation or spacing literal ever appears in JSX. Verify: `npx jest statusBand` green over the whole UX priority table, including cache+rows → `offline`, `rows: []` → `zero-data`, first active day at 59/60/61 days before `asOf`, `asOfDate`/`to` null → no early-data note, loading/`unavailable` → `null`, and `noticeLabel` byte-equal to the §9 sentence (closing period included) for an instant whose Singapore date differs from its UTC date. Serves: AC-1, AC-3, AC-4, AC-6 (one variant at a time, correct priority, §9 copy exact).
9. **Retry button.** Create `ActivityRetryButton.tsx` per the design's render contract (`aria-disabled`, `aria-busy`, `Retrying…` + spinner only while in flight, handler ignores clicks — the owner's OQ-D2 decision of 2026-12-26, in place of the `disabled` attribute design-system §5 names). Verify: `npx jest ActivityRetryButton` green — label swap, `aria-busy="true"`, second activation does not call `onPress`, spinner `aria-hidden`, and `jest-axe` reports no violations; `document.activeElement` stays on the button across the `retrying` cycle. Serves: AC-7 (one request per activation, focus never dropped).
10. **Status band component.** Create `StatusBand.tsx` rendering the single `.activity-status-band` element for every `BandModel` (warning fill and `role="status"` on the band itself for `offline`; plain rows otherwise; no button outside variant 1). Verify: `npx jest StatusBand` green — variant 1's text is byte-equal to the `noticeLabel` produced by task 8 (i.e. §9's offline notice verbatim, `…Last updated 28 Nov 2026.` with the closing period), variants 3/4/5 carry the last-updated line and no button, `null` renders the empty reserved element, `jest-axe` clean. Serves: AC-1, AC-4, AC-6, UI-1, UI-4, UI-8.
11. **In-grid unavailable notice.** Create `UnavailableNotice.tsx` (info-styled notice, `role="status"`, `InformationCircleIcon` `aria-hidden`, own Retry). Verify: `npx jest UnavailableNotice` green — `UNAVAILABLE_NOTICE` text verbatim, exactly one Retry, `jest-axe` clean. Serves: AC-3, UI-3.
12. **Fixtures.** Add `stalePayloadFixture()` (`lastUpdated` and `asOfDate` = the fixture range's end minus one day) and `earlyDataFixture(daysSinceFirstActive)` to `activityFixture.ts`, synthetic names only. Verify: `npx jest activityTypes` (or a new fixture case) green asserting both parse through `parseActivityPayload` and keep the allow-listed shape, with `FIXTURE_MARKER` confined to its never-rendered field. Serves: AC-5, AC-6, UI-8.
13. **Fetch hook.** Rewrite `useActivity.ts` to the design's `ActivityState`/`ActivityView`: one `attempt()` shared by the mount effect and `retry()`, `AbortController` + `FETCH_TIMEOUT_MS`, `SETTLE_LIMIT_MS` watchdog, `inFlightRef` guard, cache write on success, cache read on failure, `cancelled`/abort on unmount, request URL still parameterless. Verify: `npx jest ActivitySection` green — still exactly one `GET` per mount and zero extra calls after `jest.advanceTimersByTime(10 * 60 * 1000)`; a 5 s fake-timer advance produces `unavailable` (or cached `ready`); the existing `status: 'ready'` derivations (grid, tiles, splits, US-9 toolbar) compile and render unchanged from a cached payload. Serves: AC-1, AC-2, AC-3, AC-6, AC-7.
14. **Grid scroll ref.** Add the optional `scrollRef` prop to `ActivityGrid.tsx`, falling back to its private ref. Verify: `npx jest ActivityGrid DayDetails` green with no other change, plus a new case where an externally supplied ref is the element that receives focus. Serves: AC-7 (focus target for UI-7).
15. **Section composition + focus policy.** Edit `ActivitySection.tsx`: render `<StatusBand>` between the measure and totals blocks, `<UnavailableNotice>` inside `.activity-grid-block` when `status === 'unavailable'` (skeleton stays for `loading`), pass `gridScrollRef` to the grid, add the post-Retry focus effect from the design. Verify: `npx jest ActivitySection TotalsStreaks MeasureSplits` green — DOM order is measure block → band → totals → grid → details → splits, and a successful mount never focuses the grid container. Serves: AC-1, AC-2, AC-3, AC-4, AC-7.
16. **Update the four interim-state assertions.** In `ActivitySection.test.tsx`, retarget the 429, non-JSON-body and two marker-payload cases from "stays in the placeholder" to the new settled states (in-grid notice with no cache), keeping their intent assertions: one request per mount, `console.error` never called, no marker text in the DOM. Verify: `npm test` in `frontend/` fully green (design OQ-D4 — owner decision of 2026-12-26 permits exactly these four edits, with intent preserved; no other pre-existing assertion may change). Serves: AC-2, AC-3 (closes the interim placeholder state).
17. **RTL fallback suite.** Create `__tests__/OfflineFallback.test.tsx` covering: stored JSON string-equal to the served payload and the last-updated line (UI-1); the timeout leg via fake timers; `Storage.prototype.setItem` throwing and a throwing `localStorage` accessor (UI-5) with `console.error`/unhandled-rejection spies silent and a marker scan of every written value; stale seeded cache showing yesterday's date then, after `retry()` on an unblocked spy, the fresh date and replaced value (UI-6); Retry counted at exactly one request per activation with `document.activeElement` on the grid scroll container after success and still on Retry after failure (UI-7); the `rows: []` zero-data variant asserted distinct from the offline notice (UI-4); the 40-day vs 200-day early-data pair (UI-8). Verify: `npx jest OfflineFallback` green, every case naming the AC it covers in its title. Serves: AC-1, AC-4, AC-5, AC-6, AC-7.
18. **Playwright failure-class suite.** Create `tests/e2e/offline-fallback.spec.ts`: seed `localStorage` via `addInitScript`, then for each of route-abort, delay > 5 s, `fulfill` 500 and `fulfill` 429 assert the cached grid/tiles/splits render, the warning notice carries the cache's own date, the hero and footer are present, the `pageerror`/`console` collectors stay empty and settle happens inside 6 s (timed assertion). Verify: `npm run test:e2e` green for this spec, and `page.on('request')` counts exactly one `/activity` per load in each case (NFR-6/US-5 rule). Serves: AC-2.
19. **Playwright cleared-storage suite.** Same spec file: `context.clearCookies()` + `page.addInitScript` storage wipe, route aborted, then assert the band contains no text, the grid block shows the unavailable notice with a Retry, the toolbar/tiles/splits contain no text, the section text contains no `NaN`, no spinner element remains after settle, and no uncaught error is reported. Verify: `npm run test:e2e` green for these cases. Serves: AC-3.
20. **Geometry gate.** Extend the same spec with the geometry gate only: band heights 74/95/139 px at 1440/700/360 px and grid block 122/184 px fine/coarse, identical across loading, live, zero-data, offline, unavailable and retrying-frozen, with equal card-bottom document `y` (±0). Verify: `npm run test:e2e` green for the geometry cases. Accessibility of the two degraded states is asserted with `jest-axe` in tasks 9, 10 and 11 — this story installs **no** new axe dependency (see the axe policy in the design's Test strategy); the section-wide Playwright axe scan in the sprint-4 exit condition belongs to US-12's pass. Serves: AC-3 (no layout shift), UI-3, UI-9, NFR-9.
21. **Build size gate.** Run `npm run size-report` in `frontend/`. Verify: PASS with the delta against the pre-US-6 baseline inside +30 KB gzip (NFR-1) and the figure pasted into the PR body and the Progress log below. Serves: NFR-1 (and keeps AC-2/AC-3 shippable on the home route).
22. **Lint + full test gate.** Run `npm run lint`, `npm test` and `npm run test:e2e` in `frontend/`. Verify: all three green, with the only permitted pre-existing-test edits being the four cases from task 16. Serves: AC-1 … AC-7 regression gate.
23. **Manual check (user) — AC-8 / UI-10.** Owner runs, on their own machine: `cd frontend && npm run dev` (dev server at `http://localhost:3000`) with the API up, then (a) blocks the API port in DevTools network request blocking and reloads, (b) clears site storage (DevTools → Application → Local Storage → clear), blocks the API and reloads. Verify: (a) shows cached data with the offline notice and a working Retry, (b) shows the empty/unavailable state, both matching `docs/ux/wireframes/US-11-offline-fallback-empty-states.html`; the owner records agreement only (never values) in `docs/product/sprints/sprint-4.md`. This environment cannot reach host resources, so the criterion is **Manual (user)**. Serves: AC-8.
24. **Deliver.** Commit in small steps, push `agent/us-11-offline-fallback-empty-states`, open the PR against `main` and record the commit and PR link here. Verify: `git status` clean, `git diff origin/main...HEAD` touches only the files listed above, PR body states what changed, why, how each part was verified and "Not tested" for AC-8.

## Test plan

| Layer | Command | Coverage of this story |
|---|---|---|
| Unit (Jest, node) | `npx jest activityFailure activityCache statusBand dayGrid summaryStats activityCopy tokenPurity` | Taxonomy and constants; cache gateway incl. every storage-failure path; band priority; date/time labels in `Asia/Singapore`; copy purity; no hex outside the facade |
| Component (RTL, jsdom) | `npm test` in `frontend/` | Band and notice rendering, Retry states, request counting with a fetch spy, fake-timer timeout, storage stubs (AC-1, AC-4, AC-5, AC-6, AC-7), section block order, `jest-axe` on both notices |
| End to end (Playwright) | `npm run test:e2e` in `frontend/` | The four failure classes with a pre-seeded cache, cleared-storage state, console-error and request-count gates, band/grid geometry at 1440/700/360 px (AC-2, AC-3, UI-2, UI-3, UI-9). No axe dependency is added here — accessibility of the degraded states runs through `jest-axe` in RTL |
| Build | `npm run size-report` in `frontend/` | NFR-1: home route scripts within the +30 KB gzip budget with the three new components and the rewritten hook shipped |
| Static | `npm run lint` | No stray copy/hex, no unused exports |
| Manual | owner, dev server on `localhost:3000` | AC-8 / UI-10 only — this container cannot reach the owner's host resources |

Mocking policy (unchanged from US-6/US-9): RTL never hits the network — `global.fetch = jest.fn()`, fixtures are the only payload source, `Storage.prototype`/`window.localStorage` are stubbed per case; Playwright intercepts every `/activity` route so the suite runs offline and deterministically.

## Assumptions

- US-9 (PR #47) is merged before this story branches from main; the band is inserted between `.activity-measure-block` and `.activity-totals-block` as the approved screen specifies, and US-9's splits/measure blocks render from a cached payload with no changes of their own.
- The cached value is the payload verbatim, so AC-1's "stored JSON equals the fetched payload" holds byte-for-byte **and** the story's "key scheme must include the served `from`/`to`" is met through `metadata.from`/`metadata.to`, which already exist in the frozen US-4 shape — the owner's OQ-U11-4(a) decision (logical period key) rather than a date-derived key, which cannot satisfy AC-6 for a rolling window.
- The Retry button uses `aria-disabled` + `aria-busy` and ignores clicks in its handler instead of the `disabled` attribute, so a focused Retry never drops focus to `<body>` and AC-7's "focus returns to Retry" is exact (design OQ-D2, owner decision 2026-12-26).
- No React error boundary is added: every async failure is swallowed at its source, and a boundary would be untested dead code until a render bug appears.
- `jest-axe` is available as a devDependency after US-9 merged; the axe assertions follow US-9's posture (matcher registered locally, no preview mounted). This story adds **no** dependency: `frontend/package.json` and `frontend/package-lock.json` stay out of the file list, so task 24's "only the files listed above" gate holds.
- The date/month name tables are private to `summaryStats.ts` and `dayDetails.ts` (`MONTH_SHORT` at `summaryStats.ts:180`, `MONTH_SHORT`/`WEEKDAY_SHORT` at `dayDetails.ts:34-36`) and `dayGrid` exports no month table at all; the new labels reuse `summaryStats.dateInText` and `dayGrid.todayInTimeZone` instead of adding a third table.
- jsdom has no layout engine, so all pixel geometry is asserted in Playwright, never in RTL.
- `localStorage` starts empty in the field today (`grep localStorage frontend/src` is empty), so the first read is the normal "no copy" path and no migration is needed.
- The band's 74/95/139 px and in-grid notice 114/118 px figures come from the approved screen's arithmetic; if a real-metrics run disagrees, the owner amends the screen file, not the code (design OQ-D6).

## Risks

- **Storage failure blanking the section** (the sprint-4 risk written for AC-5): mitigated by concentrating every storage operation in `activityCache` behind try/catch with a value-returning API and by task 3's throwing-stub tests. Watch specifically the `localStorage` *accessor* — a getter can throw before any method is called.
- **Geometry regression**: the band is a new always-reserved block, so any state-dependent height re-introduces layout shift; task 20's ±0 card-bottom gate is the guard, and it must include the retrying-frozen state, not just the settled five.
- **Request-budget regression**: the timeout plus a Retry doubles the code paths that can issue a request; tasks 13, 17 and 18 each assert the request count, and no automatic retry is permitted anywhere.
- **Pre-existing test churn**: task 16 edits four US-6 assertions. Scope is bounded to those four and is owner-confirmed (design OQ-D4, decision 2026-12-26), so the sprint exit condition "pre-existing frontend tests pass unchanged" is read as met for every other case.
- **Bundle growth**: three components plus a rewritten hook land on the home route; task 21 measures it before review rather than at sprint close.
- **StrictMode double-invoke in dev** could double-write the cache; writes are idempotent for one payload and the value is replaced wholesale, so the observable state is one key with the latest payload.
- **Stale-cache date confusion**: if the notice ever composed its date from the clock, or from the UTC date part of the instant instead of its Singapore day, visitors would be told stale data is fresh; task 5's `formatCachedDate` (through `dayGrid.todayInTimeZone`) plus task 8's byte-equality case and task 17's stale-seed case pin it to the cached `lastUpdated`.

## Branch name

`agent/us-11-offline-fallback-empty-states`

## Progress log

(Empty — the implementer appends one line per completed task with the verification actually run.)

## Change log

| Change | Reason |
|---|---|
| Initial version | Spec derived from `docs/design/US-11-offline-fallback-empty-states.md`, the approved US-11 story and the approved US-11 UX screen and wireframe |
| Status approved + OQ-D2/OQ-D4 recorded | Owner approval 2026-12-26. Task 9 ships `aria-disabled` + `aria-busy` + ignores-clicks for the Retry button (OQ-D2); task 16's four pre-existing assertion updates are owner-permitted (OQ-D4) |
| Review round 1 (FIX → fixed) | Task 5 adds `formatCachedDate` (the offline notice's date was previously produced by an undefined helper and would have quoted the UTC date, contradicting AC-6); task 8 owns the `noticeLabel` composition and restores §9's closing period via `NOTICE_SENTENCE_END`, so task 10's byte-equality check is well defined; task 6 counts nine constants; task 3 states the size pin's derivation; task 20 is geometry-only and the axe policy makes `jest-axe` (US-9's devDependency) the single axe tool, keeping `package.json` and the lockfile out of the file list; the test-plan and risk rows follow |
| Review round 2 (FIX → fixed) | Task 5's verification names the `Invalid Date` pre-guard both formatters need (a bare `todayInTimeZone` delegation returns `0NaN-0NaN-0NaN` for a non-date string, so `null`/garbage cases must include `'not-a-date'`); task 20's split `Serves:` clauses merged into one |
