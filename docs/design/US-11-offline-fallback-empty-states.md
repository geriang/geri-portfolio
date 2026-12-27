# Design: US-11 Offline fallback and empty states

Status: approved (owner, 2026-12-26)

## Story and traceability

- Story: US-11 — `docs/product/stories/US-11-offline-fallback-empty-states.md` (Status: approved).
- **Component: "Activity section"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Activity section | Front end, client component below the hero | Fetch, cache, aggregate, filter and render the heatmap, details, totals, streaks and splits"). Every module below lives inside that one component. The table carries no `CMP-<n>` IDs, so the row is cited by name (US-6/US-7/US-9 design precedent OQ-D1). The `localStorage` side is the architecture's existing **"Browser cache"** row — this design does not add a component, an inter-component dependency, a data store or a deployment change.
- Requirements: FR-18 (last-updated date), FR-19 (keep showing last known data). Business rule: BR-1 (no prompt/response content, including in the cache).
- NFRs: NFR-4 (unreachable/timeout 5 s → settle ≤ 6 s, other sections render, no uncaught console errors), NFR-5 (0 cached values hold prompt or response text). Supporting: NFR-1 (the +30 KB budget the new code must stay inside), NFR-2 (the ≤ 100 KB payload cap the cached value inherits), NFR-6/US-5 (one request per page load, no retry on 429), NFR-9 (notice/retry accessibility).
- ADRs: ADR-5 (browser copy of the last successful payload plus a notice; first-visit empty state; reserved height).
- UX baseline: `docs/ux/screens/US-11-offline-fallback-empty-states.md` (Status: approved, owner 2026-12-26) and `docs/ux/wireframes/US-11-offline-fallback-empty-states.html` (owner-approved); `docs/ux/design-system.md` §5 (Notice, Button secondary, Spinner), §7 (Errors / Loading / Empty states), §9 (approved copy); `docs/ux/tokens.json` (`color.statusSurface.*`).
- Based on: `main` `28ee6cb`. US-9 (PR #47) and US-17 (PR #48) merged on 2026-12-27, so every module this design wraps or reuses is now on main and was re-checked there: `.activity-measure-block`, `.activity-totals-block`, `.activity-grid-block`, `.activity-details-block` and `.activity-splits-block` all exist in `activity.css` (its rule order is grid → details → totals → measure → splits, which carries no meaning), and `ActivitySection.tsx` renders them in the DOM order measure → totals → grid → details → splits, so the band's insertion point between the first two is confirmed, `splits.ts` exports `computeSplits` / `SplitDimension` / `SplitEntry` / `largestRemainderShares`, `measure.ts` exports `Measure` / `DEFAULT_MEASURE` / `measureValue`, `MeasureToolbar.tsx` and `SplitsBlock.tsx` are present, `ActivityGridProps` carries `measure?: Measure` but **no** `scrollRef` (so spec task 15's optional prop is still required), `jest-axe` and `@types/jest-axe` are devDependencies, and `activityCopy.ts` declares none of the nine new constant names. Design OQ-D7 is therefore closed (spec task 1 keeps a light re-confirm for later merges).

## Analysis

**Domain concepts and responsibilities**

| Concept | Responsibility in this story |
|---|---|
| Cached payload | The last response the client successfully parsed, kept per logical period, used as the render source when a fresh fetch fails |
| Cache key | Identity of a cached copy: the **logical period id** (`last-12m` today), so a rolling 12-month window keeps one stable key (owner decision, UX OQ-U11-4 option (a)) |
| Failure class | Why a request failed (`network` \| `timeout` \| `http` \| `parse`) — recorded internally for tests and future diagnostics, **never** surfaced in the UI (UX OQ-U11-5: all classes render one identical notice) |
| Status band (R-N) | One always-reserved band that carries exactly one of: offline notice, zero-data message, early-data note, last-updated line, nothing |
| In-grid unavailable notice | The message shown inside the grid block's reserved band when a fetch failed **and** no cached copy exists |
| Retry | The only retry that exists: visitor-activated, exactly one request per activation, no timers re-armed |
| Settle | The moment the section stops changing for this load: `ready` (live or cache) or `unavailable`. Must happen ≤ 6 s after the attempt starts (NFR-4) |

**Responsibilities placed on new modules** (story "Design needed": cache read/write module, failure classification, notice/empty-state component pattern):

1. `activityCache.ts` — the only module that touches `localStorage`.
2. `activityFailure.ts` — the only module that owns the timeout constants and the failure taxonomy.
3. `statusBand.ts` (pure) + `StatusBand.tsx` / `UnavailableNotice.tsx` / `ActivityRetryButton.tsx` (presentational) — the reusable notice/empty pattern US-19's period picker will reuse.
4. `useActivity.ts` — the single network owner: one `GET` per mount, one per Retry activation, no other request path.

**Existing code to reuse**

| Existing | Reused for |
|---|---|
| `activityTypes.parseActivityPayload` (+ `ACTIVITY_*_KEYS` allow-lists) | Cache-content gate on **write** and trust gate on **read** (NFR-5, BR-1) |
| `dayGrid.resolveRange` / `buildDayCells` / `enumerateDays` / `todayInTimeZone` / `daysBetween` (added) / `CLIENT_TIME_ZONE` / `weekdayOfYmd` / `monthOfYmd` | Grid + band date maths. `todayInTimeZone(instant: Date): Ymd` (`dayGrid.ts:171`) is the SGT calendar-date authority the cached-date conversion reuses, and the `Intl.DateTimeFormat(…, { timeZone: CLIENT_TIME_ZONE })` shape there is the precedent for the last-updated **time** |
| `summaryStats.dateInText` (private, `'12 Mar 2024'` form) + the private `MONTH_SHORT` tables in `summaryStats.ts:180` and `dayDetails.ts:36` | Exported as `formatDateInText` and reused by the last-updated line and the offline notice's date — no third month-name table and no second date-text implementation |
| `intensity.computeQuartiles`, `summaryStats.computeTotals/computeStreaks`, `dayDetails.buildDayDetails`, `splits.computeSplits` | Unchanged: every data block renders from `state.payload`, so a **cached** payload renders the identical heatmap, tiles and splits with zero extra code (AC-2) |
| `activityTokens.tokenValue` / `surfaceColor` / `tokenPx` | Token access; one new sibling accessor for `color.statusSurface.*` |
| `activityCopy.ts` string convention | All new copy enters here as fragments of the §9-approved set (no new sentences) |
| `ActivitySkeleton` geometry + the reserved-block CSS convention (`px` heights per width tier, `@media (pointer: coarse)`) | The band's fixed heights and the in-grid notice placement |
| `__fixtures__/activityFixture` (`fixturePayload`, `emptyRowsFixture`, `markerFixture`, `FIXTURE_MARKER`, `FIXTURE_FROM_DAY/TO_DAY`, `FIXTURE_LAST_UPDATED`) | Test payloads; two small additions only |
| Fake-timer precedent (`ActivitySection.test.tsx:250`, `DayDetails.test.tsx`) and the fetch-spy precedent (`global.fetch = jest.fn()`) | The 5 s timeout leg and AC-7's request counting |
| `tokenPurity.test.ts` (source-scan convention) | A copy-purity test that every new string exists verbatim in `docs/ux/design-system.md` §9 |

**Impact analysis (files and modules affected)**

| File | Change |
|---|---|
| `frontend/src/components/activity/activityCache.ts` | **new** — key derivation, `readCachedPayload`, `writeCachedPayload`, storage resolution, all try/catch |
| `frontend/src/components/activity/activityFailure.ts` | **new** — `FETCH_TIMEOUT_MS`, `SETTLE_LIMIT_MS`, `FetchFailureClass`, `classifyFetchFailure` |
| `frontend/src/components/activity/statusBand.ts` | **new** — pure band-model resolver (`resolveBandModel`), `isEarlyData`, `firstActiveDay` |
| `frontend/src/components/activity/StatusBand.tsx` | **new** — the R-N band element (variants 1, 3, 4, 5; reserved-empty for 2 and 6) |
| `frontend/src/components/activity/UnavailableNotice.tsx` | **new** — in-grid info notice (variant 2's message) |
| `frontend/src/components/activity/ActivityRetryButton.tsx` | **new** — §5 secondary button with its loading form, shared by both notices |
| `frontend/src/components/activity/useActivity.ts` | **modified** — timeout + watchdog, failure path, cache read/write, `retry()`, `source` in state |
| `frontend/src/components/activity/ActivitySection.tsx` | **modified** — band between the measure and totals blocks, notice inside the grid block, grid `scrollRef` + post-retry focus |
| `frontend/src/components/activity/ActivityGrid.tsx` | **modified** — one optional `scrollRef` prop (owner-approved); private ref becomes the fallback |
| `frontend/src/components/activity/activityCopy.ts` | **modified** — 9 new constants, all fragments of §9-approved strings |
| `frontend/src/components/activity/activityTokens.ts` | **modified** — `statusColor(name)` for `color.statusSurface.*` |
| `frontend/src/components/activity/dayGrid.ts` | **modified** — export `daysBetween(from, to)` (new pure helper, additive) |
| `frontend/src/components/activity/summaryStats.ts` | **modified** — export the existing `dateInText` as `formatDateInText`; add `formatLastUpdated` |
| `frontend/src/components/activity/activity.css` | **modified** — band + notice + retry + spinner geometry and status colours via CSS custom properties |
| `frontend/src/components/activity/__fixtures__/activityFixture.ts` | **modified** — `stalePayloadFixture()`, `earlyDataFixture(daysSinceFirstActive)` |
| `frontend/src/components/activity/__tests__/*` | **new** `activityCache`, `activityFailure`, `statusBand`, `StatusBand`, `UnavailableNotice`, `ActivityRetryButton`, `OfflineFallback` and `activityCopy` (copy-purity cases); **modified** `ActivitySection.test.tsx` (4 interim-state cases, OQ-D4), `tokenPurity.test.ts` (register the three reserved band heights as documented px derivations), `dayGrid.test.ts` (`daysBetween`), `summaryStats.test.ts` (the date/time label helpers), `activityTypes.test.ts` (the two new fixtures asserted through `parseActivityPayload`) and `ActivityGrid.test.tsx` (the externally-supplied ref and its focus behaviour) |
| `frontend/tests/e2e/offline-fallback.spec.ts` | **new** — the four failure classes, cleared-storage state, geometry and console-error gates |

Not touched: any backend file, the API contract, `page.tsx`, hero/footer, `useDayDetails`, `DayDetailsPanel`, `DayPreview`, `MeasureToolbar` and `SplitsBlock` (they render from the payload unchanged), `docs/ux/*`, requirements, architecture, backlog. No `frontend/package.json` or lockfile change is needed by this story (see the axe note under Test strategy).

**Coupling and cohesion notes**

- `localStorage` is reachable from exactly one module; the hook, components and tests never touch `Storage` directly except through it (test seam: an optional `storage` parameter, so AC-5's throwing-stub case needs no global patching beyond `Storage.prototype`).
- The failure taxonomy is cohesive with the timeouts (both are "the request policy") and is imported only by `useActivity` and its unit test — components cannot branch on it, which is how "no status codes ever" (§7) is structurally guaranteed.
- The band is driven by a **resolved model**, not by props it interprets: `StatusBand` receives a discriminated `BandModel` and renders. All priority logic (1 > 3 > 4 > 5) is in one pure function, so the priority table is unit-testable without React.
- Cached vs live is one field (`source`) on one state object. Every data block already derives from `payload` alone, so nothing downstream learns about the cache — the seam stays at the section/band boundary. This is what makes AC-2's "cached heatmap, totals and splits" free rather than duplicated.
- Coupling introduced by the approved focus rule: `ActivitySection` owns a `RefObject` that `ActivityGrid` borrows. One-way (section → grid), optional, and the grid still works when it is absent (US-6/US-7 tests construct `ActivityGrid` directly).
- Shared-constant coupling to US-9: the band sits **between** `.activity-measure-block` and `.activity-totals-block`, so block order is a contract with US-9's merged code and with US-12 (whose keyboard pass walks band → grid → splits). Confirmed against `main` `28ee6cb` after PR #47 merged (OQ-D7 closed).
- Size coupling: three new components plus a hook rewrite all land on the home route, inside NFR-1's +30 KB gzip budget (measured, spec task 22).

**Risks**

| Risk | Mitigation here |
|---|---|
| A storage failure blanks the section (the sprint-4 risk named for AC-5) | Every storage operation is inside `activityCache` and returns a value/boolean instead of throwing; the live render path never awaits storage |
| The 5 s timeout turns a slow API into a second request (US-5 60/min limit) | One `AbortController` per attempt, `inFlight` guard, and one `retry()` per activation; the "still one call after 10 min of fake timers" case is kept and extended to assert zero calls after a failure |
| Cached content silently grows past the localStorage quota | Value is one payload; the ≤ 100 KB size pin derived from NFR-2's response cap is asserted against the fixture (spec task 3); the observed 12-month payload is ~12 KB gzip (story Notes) |
| Geometry drift when a notice appears | Band and grid-block heights are constants per tier, identical across the states UI-9 enumerates (loading, live, zero-data, offline, unavailable, retrying-frozen), asserted ±0 in Playwright (spec task 21) |
| Focusing a `disabled` button drops focus to `<body>` and breaks AC-7's "focus returns to Retry" | Retry uses `aria-disabled` + `aria-busy` and ignores clicks in the handler (OQ-D2) |
| Pre-existing US-6 tests assert the interim "silent placeholder" the story closes | The four cases are updated in one task with their intent (one request, nothing logged) preserved — recorded as a deviation (OQ-D4) |
| `React.StrictMode` double-invoking the mount effect in dev double-writes the cache | `writeCachedPayload` replaces wholesale (idempotent for one payload), and the `cancelled` guard from US-6 is kept; AC-7's counting is asserted on Retry, not on mount |

## Use case

| Field | Content |
|---|---|
| Actor | Visitor (public, no login — BR-2); the site owner acts as a visitor when checking the section |
| Goal | Always see a complete, honest activity section: live data when the API answers, the last saved copy with its own date when it does not, and a plain empty state when nothing exists yet |
| Preconditions | Home page rendered with the section's reserved blocks painted; `NEXT_PUBLIC_API_URL` configured; the section has issued its single parameterless `GET /activity` after first paint |
| Main flow | 1. Fetch starts after first paint with a 5 s abort timer and a 6 s watchdog. 2. Response is `ok`. 3. Body parses through `parseActivityPayload` and the range is enumerable. 4. `writeCachedPayload` re-validates and stores the exact payload JSON under `activity.payload.last-12m` (storage failures swallowed). 5. State becomes `ready`/`live`. 6. Grid, tiles, toolbar, splits and band (variant 5, or 4 when data is young) render; the band shows `Last updated …(Singapore time)`. |
| Alternative flows | **A1 unreachable / timeout / 5xx / 429 / unparseable, cache exists:** classify, read the cache, render everything from the cached payload with the band's warning notice (variant 1) and its Retry. **A2 same failure, no cache:** band reserved-empty; in-grid info notice + Retry; toolbar, tiles and splits reserved-but-empty. **A3 success with `rows: []`:** band variant 3 (zero-data message **plus** the last-updated line), grid all level 0, tiles literal zeros, splits headings only, no Retry button. **A4 success, first active day < 60 days before the as-of date:** band variant 4 (early-data note + last-updated line). **A5 Retry succeeds:** payload cached under the same key, notice unmounts, band recomputes to 3/4/5, focus moves to the grid scroll container. **A6 Retry fails:** same notice, ≤ 6 s from that activation, focus stays on Retry. **A7 storage unavailable or `setItem` throws:** live render proceeds, nothing logged. **A8 reload with a stale cache and the API blocked:** notice states the cache's own `lastUpdated`, never today. |
| Postconditions | Exactly one stored key exists (`activity.payload.last-12m`), or none when every write failed; the section is in `ready`/`live`, `ready`/`cache` or `unavailable`; no timer, in-flight request or console error is left behind |
| Acceptance criteria | AC-1 … AC-8 |

```mermaid
flowchart LR
    visitor(["Visitor"])
    owner(["Site owner as visitor"])
    subgraph Section["Activity section (SCR-2)"]
        uc1(["UC-1 Read how current the data is FR-18"])
        uc2(["UC-2 Keep seeing last known data offline FR-19"])
        uc3(["UC-3 See an honest empty state FR-19"])
        uc4(["UC-4 Retry once on demand FR-19"])
        uc5(["UC-5 Keep zero data distinct from offline FR-18"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    visitor --- uc4
    owner --- uc5
```

## Design

**Components and responsibilities** (all inside the "Activity section" component; all client-side, `'use client'` only on `ActivitySection`, which owns the boundary — the new presentational components ride it, per the US-9 convention)

| Module | Responsibility | Knows about |
|---|---|---|
| `activityCache.ts` | Persist and retrieve one payload per logical period, never throw | `activityTypes`, `globalThis.localStorage` |
| `activityFailure.ts` | Request policy constants + failure taxonomy | none (import-free) |
| `useActivity.ts` | One network owner: mount fetch + Retry, state machine, cache interaction | `activityTypes`, `activityCache`, `activityFailure`, `dayGrid` |
| `statusBand.ts` | Resolve which band variant applies (pure priority table) | `activityTypes`, `dayGrid`, `summaryStats` |
| `StatusBand.tsx` | Render the band element for a `BandModel` | `statusBand`, `activityCopy`, `activityTokens`, `ActivityRetryButton` |
| `UnavailableNotice.tsx` | Render the in-grid info notice | `activityCopy`, `activityTokens`, `ActivityRetryButton` |
| `ActivityRetryButton.tsx` | One §5 secondary button with its loading form and click-ignoring rule | `activityCopy`, `activityTokens` |
| `ActivitySection.tsx` | Composition + the post-Retry focus policy | everything above |
| `ActivityGrid.tsx` | Unchanged rendering; may borrow a scroll `RefObject` | unchanged |

**Interfaces**

```ts
// activityCache.ts — the only localStorage touchpoint in the section.
export const ACTIVITY_CACHE_KEY_PREFIX: 'activity.payload.';   // versioning lives here, never in the value
export const DEFAULT_PERIOD_ID: 'last-12m';                    // US-19 reuses the Period select values
// activityCacheKey takes an optional period (it has a sensible default to name);
// writeCachedPayload requires it, so a caller can never write the wrong key by omission.
export const MAX_CACHED_VALUE_BYTES: 100_000;                  // raw serialized pin, derived from NFR-2's ≤ 100 KB gzip response cap (stricter: chars)

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Key for a period. Pure; returns `${PREFIX}${periodId}`; throws nothing. */
export function activityCacheKey(periodId?: string): string;    // default DEFAULT_PERIOD_ID

/** Cache read. null on absent key, unreadable storage, non-string, bad JSON,
 *  or anything parseActivityPayload rejects. Never throws. */
export function readCachedPayload(
  periodId?: string,
  storage?: StorageLike | null,
): ActivityPayload | null;

/** Cache write. Re-validates through parseActivityPayload (caller-independent
 *  NFR-5 gate), stores JSON.stringify of the parsed payload, returns whether a
 *  write happened. Never throws: quota/disabled/absent storage → false. */
export function writeCachedPayload(
  periodId: string,
  payload: unknown,
  storage?: StorageLike | null,
): boolean;

/** Storage accessor behind one guard: the getter itself can throw
 *  (Safari private mode, blocked permissions), so it is never read directly. */
export function resolveStorage(): StorageLike | null;
```

```ts
// activityFailure.ts — import-free request policy.
export const FETCH_TIMEOUT_MS: 5000;    // NFR-4: the request is aborted here
export const SETTLE_LIMIT_MS: 6000;     // NFR-4: defensive watchdog, forces the failure path

export type FetchFailureClass = 'network' | 'timeout' | 'http' | 'parse';

export interface FailureEvidence {
  readonly error?: unknown;             // rejection value, if any
  readonly response?: Response | null;  // resolved response, if any
  readonly timedOut: boolean;           // set by the timeout or the watchdog
}

/** Total function, never throws. Priority: timedOut → 'timeout';
 *  response && !response.ok → 'http' (429 and 5xx alike);
 *  error !== undefined → 'network'; otherwise → 'parse'
 *  (body not JSON, parseActivityPayload → null, range over the cap). */
export function classifyFetchFailure(evidence: FailureEvidence): FetchFailureClass;
```

```ts
// useActivity.ts — modified. Existing status names kept so US-6/7/8/9 derivations are untouched.
export type ActivitySource = 'live' | 'cache';

export type ActivityState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly payload: ActivityPayload; readonly source: ActivitySource }
  | { readonly status: 'unavailable' };   // failed AND no usable cached copy

export interface ActivityView {
  readonly state: ActivityState;
  readonly retrying: boolean;             // true only between a Retry activation and its settle
  readonly retry: () => void;             // stable; no-op while retrying; one GET per activation
}

/** periodId selects the cache key only — the request stays parameterless
 *  forever (US-6 AC-5: the URL never gains query params). */
export function useActivity(periodId?: string): ActivityView;   // default DEFAULT_PERIOD_ID
```

```ts
// statusBand.ts — pure, no React, no Date.now(): everything is passed in.
export const EARLY_DATA_THRESHOLD_DAYS: 60;   // §9 early-data note condition

export interface OfflineBand      { readonly variant: 'offline';     readonly noticeLabel: string; }
export interface ZeroDataBand     { readonly variant: 'zero-data';   readonly lastUpdatedLabel: string | null; }
export interface EarlyDataBand    { readonly variant: 'early-data';  readonly lastUpdatedLabel: string | null; }
export interface LastUpdatedBand  { readonly variant: 'last-updated';readonly lastUpdatedLabel: string | null; }
export type BandModel = OfflineBand | ZeroDataBand | EarlyDataBand | LastUpdatedBand | null;

/** Band variant for a settled/ settling state, by UX priority table:
 *  ready+cache → 'offline' > rows [] → 'zero-data' > young data → 'early-data'
 *  > 'last-updated'; loading and unavailable → null (band reserved-empty). */
export function resolveBandModel(state: ActivityState): BandModel;

/** Earliest valid day_local, or null when no row has a valid date. */
export function firstActiveDay(rows: readonly ActivityGroupRow[]): string | null;

/** True when the first active day is strictly under EARLY_DATA_THRESHOLD_DAYS
 *  before asOf (asOf = metadata.asOfDate ?? metadata.to ?? null). Null asOf or
 *  no rows → false (fail closed: never invent the note). */
export function isEarlyData(rows: readonly ActivityGroupRow[], asOf: string | null): boolean;
```

```tsx
// StatusBand.tsx — owns the .activity-status-band element itself (variant 1's
// warning fill is applied to the band, no nested box, per UX Geometry table).
export interface StatusBandProps {
  readonly model: BandModel;
  readonly retrying: boolean;
  readonly onRetry: () => void;
}
export function StatusBand(props: StatusBandProps): React.JSX.Element;

// UnavailableNotice.tsx — variant 2's message, centred inside .activity-grid-block.
export interface UnavailableNoticeProps {
  readonly retrying: boolean;
  readonly onRetry: () => void;
}
export function UnavailableNotice(props: UnavailableNoticeProps): React.JSX.Element;

// ActivityRetryButton.tsx — §5 Button (secondary) + its loading form.
export interface ActivityRetryButtonProps {
  readonly retrying: boolean;
  readonly onPress: () => void;
}
export function ActivityRetryButton(props: ActivityRetryButtonProps): React.JSX.Element;
```

Render contract for `ActivityRetryButton` (both notices share it): `<button type="button" className="activity-retry" aria-disabled={retrying} aria-busy={retrying}>`, first child `<span className="activity-spinner" aria-hidden />` only while `retrying`, label `RETRYING` else `RETRY`; handler is `if (retrying) return; onPress()`. Chosen over the `disabled` attribute so the focused control is never dropped to `<body>` — see OQ-D2.

Render contract for `StatusBand`, one element, one height in every variant:

| `model` | Element |
|---|---|
| `null` | `<div className="activity-status-band" />` (reserved-empty: variants 2 and 6) |
| `offline` | `<div className="activity-status-band activity-status-band--warning" role="status">` + `ExclamationTriangleIcon` (`aria-hidden`) + `noticeLabel` + Retry |
| `zero-data` | band + `NO_DATA_YET` row + last-updated row (plain, no fill, no button) |
| `early-data` | band + `EARLY_DATA_NOTE` row + last-updated row |
| `last-updated` | band + last-updated row only |

`noticeLabel` composition (exactly the §9 sentence, spaces and the closing period included): `OFFLINE_NOTICE_LEAD + ' ' + LAST_UPDATED_PREFIX + formatDateInText(formatCachedDate(lastUpdated)) + NOTICE_SENTENCE_END`, where `formatCachedDate` converts the payload's `lastUpdated` **instant** to its Singapore calendar day through the existing `dayGrid.todayInTimeZone(new Date(lastUpdated))` (so `2026-11-27T16:15:00.000Z` reads `28 Nov 2026`, never `27 Nov` — the AC-6 "never tell stale data fresh" trap). Both formatters pre-guard the instant: `parseActivityPayload` accepts any string for `lastUpdated`, and `todayInTimeZone` does not throw on an `Invalid Date` (it yields `0NaN-0NaN-0NaN`), so `Number.isNaN(new Date(lastUpdated).getTime())` returns `null` before any delegation. All composition happens in `statusBand.ts`, never in a component, so no punctuation literal reaches JSX. Last-updated line: `LAST_UPDATED_PREFIX + formatLastUpdated(lastUpdated) + SINGAPORE_TIME_SUFFIX`. When `lastUpdated` is `null` (the parser allows it), variant 1 shows `OFFLINE_NOTICE_LEAD` alone and variants 3/4/5 omit the line: no fabricated date, no `NaN`.

```ts
// dayGrid.ts — additive pure helper (band maths needs a day distance; enumerateDays is not a distance).
/** Whole days between two validated dates, toUtcMs − fromUtcMs; 0 for the same
 *  day; throws RangeError on an invalid endpoint or an inverted range. */
export function daysBetween(from: string, to: string): number;

// summaryStats.ts — export the existing private helper, add the datetime form.
export function formatDateInText(day: string): string;                    // '12 Mar 2024' (was private dateInText)
export function formatLastUpdated(lastUpdated: string | null): string | null;
// '…T16:15:00.000Z' → '28 Nov 2026, 00:15' read in CLIENT_TIME_ZONE through the
// dayGrid.ts:171 Intl.DateTimeFormat({ timeZone: CLIENT_TIME_ZONE }) precedent;
// minutes zero-padded; null or an unparseable instant → null (never 'NaN',
// never today).
export function formatCachedDate(lastUpdated: string | null): string | null;
// The Singapore CALENDAR DAY of a lastUpdated instant, as a Ymd, through the
// existing dayGrid.todayInTimeZone(new Date(lastUpdated)) — the date the offline
// notice quotes (AC-6). PRE-GUARD REQUIRED: parseActivityPayload accepts any
// string for lastUpdated (isNullableString) and todayInTimeZone does not throw
// on an Invalid Date (it would yield '0NaN-0NaN-0NaN'), so reject
// Number.isNaN(instant.getTime()) — and any string that fails the ISO instant
// shape — and return null BEFORE delegating. null/unparseable → null.
```

**Post-Retry focus policy** (`ActivitySection`, the only new imperative behaviour):

```ts
const gridScrollRef = useRef<HTMLDivElement | null>(null);
const wasRetryingRef = useRef(false);
useEffect(() => {
  if (!view.retrying && wasRetryingRef.current) {
    wasRetryingRef.current = false;
    if (state.status === 'ready' && state.source === 'live') {
      gridScrollRef.current?.focus();   // existing US-6 tab stop (tabIndex 0, aria-label GRID_LABEL)
    }
  } else if (view.retrying) {
    wasRetryingRef.current = true;
  }
}, [view.retrying, state]);
```

The effect fires only on a `false → true → false` Retry transition, so the first ready paint never steals focus. On failure, focus never left the button (`aria-disabled`), so no refocus code exists.

**Copy additions** (`activityCopy.ts`, fragments of the §9-approved set only — a copy-purity test asserts each exists verbatim in `docs/ux/design-system.md`):

```ts
export const OFFLINE_NOTICE_LEAD = 'Showing the last saved data. The latest figures could not be loaded right now.';
export const UNAVAILABLE_NOTICE  = 'Activity data is not available right now. Please try again later.';
export const NO_DATA_YET         = 'No activity recorded yet. Tracking started recently, so this graph fills in day by day.';
export const EARLY_DATA_NOTE     = 'Tracking started recently, so earlier months are empty.';
export const LAST_UPDATED_PREFIX = 'Last updated ';
export const SINGAPORE_TIME_SUFFIX = ' (Singapore time)';
export const NOTICE_SENTENCE_END = '.';   // closes §9's offline notice; composition lives in statusBand.ts
export const RETRY   = 'Retry';
export const RETRYING = 'Retrying…';
```

**Token additions** (`activityTokens.ts`): `export type StatusSurfaceName = 'warning' | 'info' | 'error'; export function statusColor(name: StatusSurfaceName): string` reading `tokens.color.statusSurface[name]`. `SECTION_VARS` in `ActivitySection.tsx` (not the facade) gains `--a-status-warning`, `--a-status-info`; `activity.css` carries no hex (the shipped `tokenPurity` scan keeps passing).

**Geometry additions** (`activity.css`, px literals per the shipped reserved-block convention):

| Selector | Rule |
|---|---|
| `.activity-status-band` | `height: 139px; margin-bottom: 16px; padding: 12px; border-radius: 6px; display: flex; align-items: center;` (base tier < 640 px) |
| `@media (min-width: 640px)` | `.activity-status-band { height: 95px; }` |
| `@media (min-width: 768px)` | `.activity-status-band { height: 74px; margin-bottom: 24px; }` |
| `.activity-grid-block` | gains `position: relative;` — the shipped stylesheet's only two `position:` declarations are the visually-hidden utility's `absolute` (`activity.css:236`) and the tooltip's `fixed` (`:431`), so the centred notice below would otherwise resolve against the wrong containing block; the addition is inert for existing layout because the block's only positioned descendant today is the skeleton's 0×0 visually-hidden `role="status"` span, which paints nothing |
| `.activity-status-band--warning` | `background: var(--a-status-warning); align-items: flex-start;` (band element itself, no nested box) |
| `.activity-band-plain` / `.activity-band-row` | `font-size: 14px; line-height: 1.5; color: var(--a-muted);` |
| `.activity-notice` | `position:absolute; inset:0; margin:auto; width:max-content; max-width:100%; background: var(--a-status-info); padding:12px; border-radius:6px;` inside `.activity-grid-block` (122/184 px, unchanged) |
| `.activity-retry` | `height:40px; border:1px solid var(--a-border-strong); border-radius:6px; color: var(--a-text); background:transparent;` coarse pointer → `44px`; the sub-md stacked row reserves `44px` in **both** pointer modes |
| `.activity-spinner` | `16px` ring, `border:2px solid currentColor; border-top-color:transparent;` rotation animation, static ring under `prefers-reduced-motion: reduce` |

The shipped `tokenPurity` suite asserts that **every** `px` in `activity.css` is either a verbatim `docs/ux/tokens.json` value or a value registered in that test's derivation registry with its arithmetic named (US-7 registered 176/200, US-8 92/240, US-9 197/255/526 among other entries, for exactly this reason). `spacing.3` 12, `radius.md` 6, `controlHeight` 40, `controlHeightCoarse` 44, `focusRingWidth` 2 and `spacing.4` 16 are already verbatim token values; the three new reserved heights — **74, 95 and 139** — are not, so they must be registered there in the same change that writes them into the stylesheet, or `npm test` fails the parity gate.

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| **Guarded Gateway** (facade over an unstable external) | `localStorage` can throw on access, on read and on write (private mode, quota) — AC-5 | `activityCache.ts` is the only module that names `Storage`; `resolveStorage()` wraps the accessor; both operations return a value/boolean instead of throwing; optional `storage` parameter is the test seam | Raw `window.localStorage` in the hook (throwing paths leak); a `try/catch` at each call site (three copies of the same swallow, easy to miss one) | One small module to unit-test exhaustively; components cannot get storage errors wrong; the cost is a parameter that exists only for tests, documented as such |
| **Null Object** (reused from US-6/US-9) | A cache miss, an unreadable value, a null `lastUpdated` or zero rows must produce a complete, honest render with no `undefined` branches | `readCachedPayload → null` means "no copy", not "unknown"; `resolveBandModel → null` means "reserved-empty"; `firstActiveDay → null`, `formatLastUpdated → null`, `formatCachedDate → null`; `emptyDetail(day)` (US-7) and `computeSplits([]) → []` (US-9) are the shipped precedent | Throwing on malformed cache (would surface console errors, breaking NFR-4); `undefined` returns (would leak `NaN` into the band) | Total functions everywhere; tests assert the null answer instead of catching; a bad cache degrades to the same state as no cache |
| **Model-View separation (Presentable Model)** | The band's priority table (1 > 3 > 4 > 5) is logic; putting it in JSX makes it untestable without React and hard for US-19 to reuse | `statusBand.ts` (pure) resolves `BandModel`; `StatusBand.tsx` only renders it | Branching inside `StatusBand` on `state.status`/`rows.length`/dates (logic scattered across JSX, priority bugs invisible in unit tests) | The whole UX priority table is one fast unit test; US-19 reuses the model and only extends the resolver |
| **State Machine (explicit settled states)** | `loading` is no longer enough: the section must distinguish live data, cached data and "failed with no copy", plus a Retry-in-flight flag | `ActivityState` (`loading` \| `ready`+`source` \| `unavailable`) plus `retrying` on `ActivityView`; single `attempt()` shared by mount and Retry so the two paths cannot diverge | Two booleans (`failed`, `fromCache`) alongside `payload` (allows the impossible `failed && payload`, and 4 states become 8 combinations); separate `useActivity` + `useRetry` hooks (two network owners, one request budget cannot be enforced) | The state union makes impossible states unrepresentable; the request policy (timeout, watchdog, in-flight guard) is written once; `status: 'ready'` is kept so US-6/7/8/9 derivations compile untouched |
| **Strategy (request policy as data)** | AC-2 must cover four failure classes; they must be provably interchangeable in the UI | `classifyFetchFailure` returns a `FetchFailureClass` used by the hook and asserted by unit tests; the notice is class-independent by construction (no component imports the type) | One `catch (e) { showNotice() }` (impossible to prove 429 and timeout were both exercised); branching the copy per class (needs unapproved strings, §7 forbids codes) | The taxonomy is testable; the UI stays uniform (owner-accepted OQ-U11-5); adding a class later touches one module |
| **Object Pool / Registry** | not needed — there is one key and one in-flight request per mount | — | A key-per-range map in memory (would duplicate what `localStorage` already is) | — |
| Observer / pub-sub | not needed — one subscriber (the section) of one hook | — | An event bus for retry results (a second announcement mechanism the UX explicitly rules out) | — |
| Error Boundary | considered for "every other home-page section renders" | **not used** | A class `ActivityErrorBoundary` around `<ActivitySection/>` | Rejected: the section already swallows every async failure at its source, adding a boundary would hide bugs behind a silent fallback and would be untested dead code until a render bug appears. If a future story needs it, it belongs on `page.tsx` (the "Activity section" component's parent), which this story must not touch |

## Diagrams

```mermaid
sequenceDiagram
    actor V as Visitor
    participant S as ActivitySection
    participant H as useActivity
    participant C as activityCache
    participant L as localStorage
    participant A as Activity API
    V->>S: opens home page
    S->>H: useActivity()
    H->>A: GET /activity (AbortController 5 s + 6 s watchdog)
    alt 200 and payload parses
        H->>C: writeCachedPayload(periodId, payload)
        C->>C: parseActivityPayload re-validates
        C->>L: setItem(activity.payload.last-12m, exact JSON)
        H-->>S: state ready live
        S-->>V: band variant 5 or 4 with last updated
    else request fails and a copy exists
        H->>C: readCachedPayload(periodId)
        C->>L: getItem(key)
        L-->>C: stored JSON
        C->>C: parseActivityPayload or null
        C-->>H: cached payload
        H-->>S: state ready source cache
        S-->>V: cached heatmap tiles splits plus warning notice
    else request fails and no copy exists
        H-->>S: state unavailable
        S-->>V: reserved blocks plus in-grid notice with Retry
    end
    V->>S: activates Retry
    S->>H: retry
    H->>A: GET /activity one request
    alt Retry succeeds
        H->>C: writeCachedPayload replaces the value
        S-->>V: live data plus focus moves to the grid scroll container
    else Retry fails
        S-->>V: same notice, focus stays on Retry, no timer re-armed
    end
```

```mermaid
classDiagram
    class useActivity {
        <<new behaviour>>
        +useActivity(periodId) ActivityView
        -attempt() Promise~Outcome~
        -inFlightRef boolean
    }
    class ActivityView {
        <<interface>>
        +state ActivityState
        +retrying boolean
        +retry() void
    }
    class ActivityState {
        <<union>>
        loading
        ready payload source
        unavailable
    }
    class activityCache {
        <<module new>>
        +activityCacheKey(periodId) string
        +readCachedPayload(periodId, storage) ActivityPayload
        +writeCachedPayload(periodId, payload, storage) boolean
        +resolveStorage() StorageLike
    }
    class activityFailure {
        <<module new>>
        +FETCH_TIMEOUT_MS 5000
        +SETTLE_LIMIT_MS 6000
        +classifyFetchFailure(evidence) FetchFailureClass
    }
    class statusBand {
        <<module new>>
        +resolveBandModel(state) BandModel
        +firstActiveDay(rows) string
        +isEarlyData(rows, asOf) boolean
    }
    class StatusBand {
        <<component new>>
        +StatusBand(props) Element
    }
    class UnavailableNotice {
        <<component new>>
        +UnavailableNotice(props) Element
    }
    class ActivityRetryButton {
        <<component new>>
        +ActivityRetryButton(props) Element
    }
    class ActivitySection {
        <<existing>>
        +gridScrollRef RefObject
        +post retry focus effect() void
    }
    class ActivityGrid {
        <<existing>>
        +scrollRef RefObject
    }
    %% ActivityGrid.scrollRef is optional (borrows the section's ref; falls back to its own private ref)
    %% ActivityState is a discriminated union on status; source is present only when status is ready
    %% readCachedPayload, resolveStorage, formatLastUpdated and formatCachedDate return null (never throw) on failure; writeCachedPayload returns boolean
    class parseActivityPayload {
        <<existing>>
        +parseActivityPayload(input) ActivityPayload
    }
    useActivity --> activityCache : reads and writes
    useActivity --> activityFailure : classifies
    useActivity --> parseActivityPayload : gates
    useActivity --> ActivityView : returns
    ActivityView --> ActivityState : state
    ActivitySection --> useActivity : calls
    ActivitySection --> StatusBand : renders band
    ActivitySection --> UnavailableNotice : renders in grid
    ActivitySection --> ActivityGrid : lends scrollRef
    StatusBand --> ActivityRetryButton : Retry
    UnavailableNotice --> ActivityRetryButton : Retry
    StatusBand --> statusBand : BandModel
    activityCache --> parseActivityPayload : gates
```

```mermaid
stateDiagram-v2
    [*] --> Loading : mount, GET issued
    Loading --> ReadyLive : ok and parses, cache written
    Loading --> ReadyCache : failed and copy exists
    Loading --> Unavailable : failed and no copy
    ReadyLive --> ReadyLive : retry succeeds, cache replaced
    ReadyCache --> ReadyCache : retry fails, same notice
    ReadyCache --> ReadyLive : retry succeeds, cache replaced
    ReadyCache --> Unavailable : copy unreadable at retry time
    Unavailable --> ReadyLive : retry succeeds
    Unavailable --> Unavailable : retry fails, focus stays
    ReadyLive --> ReadyLive_noop : second click while in flight ignored
    ReadyLive_noop --> ReadyLive : settles
```

```mermaid
flowchart TD
    s0(["attempt starts"]) --> t1["arm FETCH_TIMEOUT_MS and SETTLE_LIMIT_MS"]
    t1 --> r1{"fetch rejects?"}
    r1 -- "yes, timedOut" --> c1["class timeout"]
    r1 -- "yes, other" --> c2["class network"]
    r1 -- "no" --> r2{"response ok?"}
    r2 -- "no 429 or 5xx" --> c3["class http"]
    r2 -- "yes" --> r3{"body is JSON and parses and range enumerates?"}
    r3 -- "no" --> c4["class parse"]
    r3 -- "yes" --> ok(["ready live, cache written"])
    c1 --> f1["read cached payload"]
    c2 --> f1
    c3 --> f1
    c4 --> f1
    f1 --> r4{"copy exists?"}
    r4 -- "yes" --> cached(["ready cache plus warning notice"])
    r4 -- "no" --> none(["unavailable plus in-grid notice"])
```

```mermaid
flowchart TD
    b0(["settled state"]) --> q1{"status is loading or unavailable?"}
    q1 -- "yes" --> v2["no band content, reserved empty"]
    q1 -- "no" --> q2{"source is cache?"}
    q2 -- "yes" --> v1["variant 1 offline warning notice plus Retry"]
    q2 -- "no" --> q3{"rows is empty?"}
    q3 -- "yes" --> v3["variant 3 zero data plus last updated"]
    q3 -- "no" --> q4{"first active day under 60 days before as of?"}
    q4 -- "yes" --> v4["variant 4 early data note plus last updated"]
    q4 -- "no" --> v5["variant 5 last updated only"]
```

```mermaid
erDiagram
    CACHE_ENTRY {
        string key PK "activity.payload.last-12m"
        string value "exact payload JSON, one per key"
    }
    METADATA {
        string timeZone
        string asOfDate "nullable"
        string lastUpdated "nullable"
        string from "nullable; served range recorded inside the value"
        string to "nullable; served range recorded inside the value"
        list taskTypes
        list models
        list tools
    }
    GROUP_ROW {
        string day_local
        string tool
        string model
        string task_type
        int input_tokens
        int output_tokens
        int prompt_count
    }
    CACHE_ENTRY ||--|| METADATA : contains
    CACHE_ENTRY ||--o{ GROUP_ROW : contains
    METADATA ||--o{ GROUP_ROW : describes
```

## Data model

**No database schema delta.** `activity.db` (`usage_event`, `import_run`) and the API contract are untouched — this story is client-side only (story Out of scope).

**Client storage delta** (the architecture's existing "Browser cache" row; `localStorage`, same-origin, per visitor browser):

| Item | Type | Constraints | Notes |
|---|---|---|---|
| Key | string | `activity.payload.` + logical period id; today exactly one: `activity.payload.last-12m` | Derived only through `activityCacheKey`; `DEFAULT_PERIOD_ID = 'last-12m'`. US-19 extends by adding select-value period ids — no rename, no migration |
| Value | string | `JSON.stringify(parsedPayload)`; ≤ 100 KB (NFR-2 cap, asserted against the 12-month fixture); observed ~12 KB gzip (story Notes) | **The payload verbatim.** The served `from`/`to` are already fields of `metadata` in the frozen US-4 shape (`activityTypes.ActivityMetadata`), so the owner's OQ-U11-4(a) requirement — "the served `from`/`to` recorded inside the stored value" — is met *and* AC-1's "stored JSON equals the fetched payload" still holds byte-for-byte. No envelope, no extra field |
| Columns allowed | — | `metadata.{timeZone, asOfDate, lastUpdated, from, to, taskTypes, models, tools}` and the seven `ActivityGroupRow` fields | Enforced by `parseActivityPayload` on write **and** on read. 0 fields hold prompt or response text (NFR-5, BR-1) |
| Version marker | — | deliberately **absent** | A `schemaVersion` field inside the value would break AC-1's byte-equality. Forward compatibility lives in the key prefix: a future shape change ships as a new prefix (old keys become unreachable and are simply never read) |
| Retention | — | replaced wholesale on every successful fetch; never deleted by the app; no TTL | Staleness is expressed by the payload's own `lastUpdated` in the notice (AC-6), not by expiry |
| Migration notes | — | no existing key exists in the field (US-9 OQ-U9-5 kept the measure in memory; `grep localStorage frontend/src` is empty at design time) | First-run behaviour: read returns `null`, which is the normal "no copy" path |

## Error handling and edge cases

| Case | Handling | Visible result |
|---|---|---|
| `fetch` rejects (offline, DNS, tunnel down) | class `network` → cache read | offline notice, or in-grid notice when no copy |
| No response within 5 s | `AbortController.abort()`, `timedOut` set → class `timeout` | same notice; state settles well inside 6 s |
| 429 or any 5xx / 4xx | class `http` (identical to all classes in the UI) | same notice; **no retry scheduled anywhere** (US-5 60/min) |
| 200 but body not JSON, `parseActivityPayload → null`, or range over `MAX_RANGE_DAYS` | class `parse` | same notice (previously the silent placeholder — AC-2/AC-3 close that interim state) |
| Response headers arrive at 4.999 s, body hangs | the `SETTLE_LIMIT_MS` watchdog aborts as well | failure path, still ≤ 6 s |
| `localStorage` absent, accessor throws, `setItem` throws `QuotaExceeded` | swallowed in `activityCache`, `writeCachedPayload → false` | live data renders normally, nothing logged (AC-5) |
| Stored value corrupt, hand-edited, unknown keys, or from an older shape | `readCachedPayload` re-parses and returns `null` | treated as no copy → in-grid notice, never a partial render |
| `rows: []` | band variant 3 (zero-data **plus** last-updated line) | distinct from offline: plain style, no icon fill, **no Retry button** (AC-4) |
| `lastUpdated: null` (parser allows it) | `formatLastUpdated → null`; variants 3/4/5 skip the last-updated row; variant 1 shows the lead sentence only | no `NaN`, no fabricated date |
| `asOfDate` and `to` both null | `isEarlyData → false` | early-data note suppressed rather than guessed |
| First active day exactly 60 days before as-of | `60 < 60` is false | note shown only strictly under the threshold (UI-8: 40 days shows, 200 days does not) |
| `day_local` malformed among rows | already dropped by `dayIndex`; `firstActiveDay` ignores invalid dates | grid unchanged, note computed from valid rows |
| Cache seeded yesterday, API blocked | notice date comes from the cached payload's own `lastUpdated` | AC-6: never today |
| Retry clicked twice | `if (retrying) return;` + `inFlightRef` | exactly one request per activation (AC-7) |
| Retry succeeds | value replaced under the same key, notice unmounts, band recomputes, focus → grid scroll container | AC-7 with AC-1's write rules |
| Retry fails again | same notice within 6 s of that activation; focus never left the button | AC-7 |
| Component unmounts mid-request | `cancelled` guard (kept from US-6) + `abort()` in cleanup | no post-unmount `setState`, no unhandled rejection |
| `React.StrictMode` double effect in dev | `writeCachedPayload` is idempotent for one payload; mount effect keyed `[periodId]` | one stored key, one value |
| Cache write succeeds but the section later fails to render the band | cannot happen: the band's inputs are payload fields validated at parse time | — |
| Reduced motion | spinner renders as a static ring | NFR-9/§7 |

## Security and privacy

- **BR-1 / NFR-5:** the only thing ever written is the output of `parseActivityPayload`, re-validated *inside the writer*, so the guarantee does not depend on the caller. Field allow-lists are the frozen US-4 key sets; 0 fields carry prompt or response text. AC-5's marker scan (`FIXTURE_MARKER`) asserts nothing prompt-like reaches storage, and the DOM scan convention from US-6 covers the band copy rendered from cached content.
- **Untrusted reads:** `localStorage` is attacker- and user-writable. Nothing is rendered without a fresh `parseActivityPayload` pass, values are inserted only as React text children (no `dangerouslySetInnerHTML`, no interpolation into attributes or URLs), and any rejection degrades to "no copy". Reading a hostile value can therefore neither execute nor leak.
- **No secrets, no URLs:** the notice never contains status codes, URLs, stack text or the API origin (§7); the cache key is a constant, not a URL.
- **Same-origin isolation:** the key is namespaced (`activity.payload.`) and scoped to the site's origin; a second deployment on another origin cannot read it. Nothing cross-tab is shared or broadcast.
- **Volume:** one key, ≤ 100 KB value, no growth per visit (replaced, not appended). Nothing is stored when storage is unavailable.
- **Public surface unchanged:** no new endpoint, no request parameter (the `GET` stays parameterless — US-6 AC-5), so the rate-limit and CORS posture from US-5 is untouched.
- **Tests use generated fixtures only** (two new fixture builders, synthetic `example/*` style names, `FIXTURE_MARKER` bait confined to a never-rendered, never-cached field).

## Test strategy

| Level | What it covers | Mocked / stubbed |
|---|---|---|
| Unit (Jest, import-free modules) | `classifyFetchFailure` full table (429 → `http`, 500 → `http`, reject → `network`, abort → `timeout`, bad JSON / bad parse / over-cap range → `parse`) and that the constants equal 5000/6000; `activityCacheKey`, `readCachedPayload`, `writeCachedPayload` incl. absent storage, throwing accessor, throwing `setItem`, corrupt value, unknown keys, marker scan, `MAX_CACHED_VALUE_BYTES` against the 12-month fixture; `resolveBandModel` priority table, `firstActiveDay`, `isEarlyData` at 59/60/61 days, `daysBetween`, `formatLastUpdated` and `formatCachedDate` incl. the UTC instant whose Singapore date differs from its UTC date | `StorageLike` injected (a recording stub and a throwing stub); `Response`-shaped literals; no `Date.now()` in the modules under test |
| RTL (jsdom, section-level) | band rendering per variant with cached date ≠ today; zero-data distinct from offline (no Retry); Retry states (`Retrying…`, `aria-busy`, second click ignored), request counting, focus to grid on success / focus stays on failure; `Storage.prototype.setItem` throwing and a throwing `localStorage` accessor; copy purity against `docs/ux/design-system.md` §9; `jest-axe` on the offline and unavailable states | `global.fetch = jest.fn()`; `jest.useFakeTimers()` + `advanceTimersByTime(5000)` for the timeout leg; `jest.spyOn(Storage.prototype,'setItem')`; `Object.defineProperty(window,'localStorage',…)` for the accessor-throws case; fixtures are the only payload source |
| Playwright (static export on `localhost:3000`, routes intercepted) | the four failure classes with a pre-seeded cache (`addInitScript` writes the key, then reload) rendering cached grid + tiles + splits + warning notice within 6 s; cleared storage → in-grid notice with other sections intact; no `NaN`, no persistent spinner; zero console errors; geometry ±0 for the band (74/95/139) and grid block (122/184) across live, zero-data, offline, unavailable, retrying and loading at 1440/700/360 px; exactly one `GET` per load and one per Retry activation (`page.on('request')`) | `page.route` abort / delay > 5 s / `fulfill` 500 / `fulfill` 429; seeded `localStorage` |
| Build | `npm run size-report` in `frontend/` stays within the +30 KB gzip budget over the pre-US-6 baseline (NFR-1) | none |

**Axe policy (no new dependency):** the accessibility assertions this story owns run through `jest-axe`, which US-9 already added as a devDependency, on the two degraded states (`StatusBand` offline variant and `UnavailableNotice`) with the matcher registered locally, per US-9's posture. No `@axe-core/playwright` is installed and `frontend/package.json` / `frontend/package-lock.json` are not in this story's file list; the section-wide Playwright axe scan named in the sprint-4 exit condition (splits, totals and the table rendered) belongs to US-12's keyboard and table pass.

How each acceptance criterion is verified:

| AC | Verified by |
|---|---|
| AC-1 | RTL: `localStorage.getItem(activityCacheKey()) === JSON.stringify(payload)` after a mocked success, band shows `Last updated …, HH:mm (Singapore time)` from `metadata.lastUpdated`; the same line asserted on a cached render; unit: writer stores the parsed value verbatim |
| AC-2 | Playwright ×4 failure classes with a seeded cache: cached heatmap/tiles/splits + warning notice with the cache's own date, other home-page sections present, `console` error listener empty, settle asserted inside the attempt's 6 s |
| AC-3 | Playwright with storage cleared + route aborted: in-grid notice, band empty, toolbar/tiles/splits contain no text, no `NaN`, no spinner after settle, no console errors, heights at tier values |
| AC-4 | RTL over `emptyRowsFixture()`: variant 3 copy **plus** last-updated line, no Retry button present, distinct from the offline copy string and style, grid level 0, tiles zero state |
| AC-5 | RTL: `Storage.prototype.setItem` throwing and a throwing `localStorage` accessor → live data renders, `console.error` spy silent, promise never unhandled; marker scan over every written `localStorage` value for `FIXTURE_MARKER` |
| AC-6 | RTL: seed `lastUpdated` = yesterday, fetch rejected → notice text contains the seeded date, not today's; unblock (`fetchMock` swapped to success) → `retry()` → notice gone, band shows the fresh date, storage holds the new JSON |
| AC-7 | RTL fetch spy: 1 call per activation (second click while `retrying` adds none), success → `document.activeElement` is the grid scroll container, failure → notice re-rendered, `activeElement` is still the Retry button, no timers pending (advance 10 min → still one call) |
| AC-8 | Manual (user) on the owner's machine — owner loads the dev server, blocks the API port in DevTools, reloads; then clears site storage, blocks and reloads; agreement with the wireframes only |

## Deviations from architecture

None. This design adds no component, no inter-component dependency, no data store and no deployment change: the fetch/cache behaviour lands in the existing "Activity section" component and uses the architecture's existing "Browser cache" row (`localStorage`, ADR-5). The API contract, `activity.db`, the importer and the tunnel are untouched, so NFR-2, NFR-3, NFR-6, NFR-7 and ADR-1/2/3/4/6 are unaffected. Two baseline wordings are met in a way the owner has accepted (neither is a blocker; both are owned by documents outside this design): design-system §5's "is disabled" for the Retry loading state is implemented as `aria-disabled` (OQ-D2, owner decision 2026-12-26), and the story's Out-of-scope "cache key must include the served `from`/`to`" is satisfied by the payload's own `metadata.from`/`to` under a logical-period key, per the owner's UX OQ-U11-4(a) decision (OQ-D3).

## Open questions

| ID | Question | Impact | Suggested resolution |
|---|---|---|---|
| OQ-D1 | The architecture Components table carries no `CMP-<n>` IDs while design rules ask for one | Cosmetic traceability only | Cite the "Activity section" row by name (US-6 OQ-D1 precedent) |
| OQ-D2 | design-system §5 Loading says the Retry button "is disabled"; a truly `disabled` button loses focus, which contradicts the approved screen's "after failure, focus returns to the Retry button" (UI-7) | Behavioural detail in one component | **Decided (owner, 2026-12-26):** ship `aria-disabled` + `aria-busy` + handler-ignores-clicks — same visible `Retrying…` state, same §5 behaviour ("ignores clicks"), and focus never bounces to `<body>`, so AC-7's focus return is exact. The §5 wording deviation is owner-confirmed |
| OQ-D3 | The story's Out of scope requires the cache key to include the served `from`/`to`; the owner decided UX OQ-U11-4 option (a) (logical period id, `from`/`to` inside the value) and the UX change log says the owner will amend the story wording | Documentation only — both readings are satisfied, because `from`/`to` are already payload fields | Owner amends the story's Out-of-scope/Notes wording; implementation proceeds on the approved UX cache contract |
| OQ-D4 | Four pre-existing `ActivitySection.test.tsx` cases assert the interim silent-placeholder behaviour for 429, non-JSON body and the two marker payloads — the exact state US-11/AC-2 and AC-3 close ("Closes the interim … state recorded in the sprint-3 Risks"). The sprint-4 exit condition says pre-existing frontend tests pass unchanged | Blocked a literal reading of the exit condition | **Decided (owner, 2026-12-26):** these four assertions may be updated by this story (spec task 17, bounded to exactly those four cases), with their intent assertions preserved — one request per mount, `console.error` never called, no marker text in the DOM |
| OQ-D5 | Retry success focuses the grid scroll container, whose accessible name is still US-6's *proposed* copy (OQ-U6-4, pending owner sign-off) | Screen-reader wording of the announcement, not behaviour | Owner signs off the US-6 label; the focus behaviour here does not depend on the wording |
| OQ-D6 | Band heights 74/95/139 px and the in-grid notice's 114/118 px fit come from the approved screen's arithmetic at 360 px with a 7 px/char estimate | If real Roboto metrics wrap worse, the geometry gate (UI-9) fails | Playwright geometry run decides; if it fails, the **screen file** (owner-owned) is amended, not the code, so the no-shift rule and the numbers stay traceable |
| OQ-D7 | US-9 (PR #47) was still open at design time; `.activity-measure-block`, `.activity-splits-block` and the `measure` prop existed only on that branch | Implementation could not start from main | **Closed (2026-12-27).** PR #47 merged and every name was re-checked on `main` `28ee6cb`: all five reserved blocks exist in the stylesheet and `ActivitySection.tsx` renders them in DOM order measure → totals → grid → details → splits (the stylesheet's own rule order differs and carries no meaning), so the band's insertion point between the measure and totals blocks is confirmed, `splits.ts`/`measure.ts` export `computeSplits`/`Measure`/`DEFAULT_MEASURE`/`measureValue`, `MeasureToolbar.tsx` and `SplitsBlock.tsx` exist, `ActivityGridProps` has `measure?: Measure` but no `scrollRef` (the optional prop is still to be added), and `jest-axe`/`@types/jest-axe` are devDependencies. Implementation is unblocked; spec task 1 keeps a light re-confirm for any later merge |

## Change log

| Change | Reason |
|---|---|
| Initial version | Design for US-11 from the approved story, ADR-5, NFR-4/NFR-5, the approved US-11 screen and wireframe, and the shipped US-6/7/8 plus US-9 activity modules. Owner decisions taken this session: optional `scrollRef` prop on `ActivityGrid`; `parseActivityPayload` re-validation inside the cache writer; `AbortController` plus hook-owned timers for the 5 s timeout and the 6 s watchdog |
| Status approved + OQ-D2/OQ-D4 decided | Owner approval recorded 2026-12-26: design and spec approved as written; the Retry button ships `aria-disabled` + `aria-busy` and ignores clicks (OQ-D2); the four interim-placeholder test assertions may be updated by this story with intent preserved (OQ-D4) |
| Review round 1 (FIX → fixed) | Corrected the `dayGrid` reuse row (`MONTH_SHORT` is private to `summaryStats.ts:180` and `dayDetails.ts:36`, not a `dayGrid` export); defined the previously undefined cached-date conversion as `summaryStats.formatCachedDate` reusing `dayGrid.todayInTimeZone`, so the offline notice quotes the Singapore calendar day of the payload's instant; restored §9's closing period on the offline notice through `NOTICE_SENTENCE_END`, composed in `statusBand.ts` rather than in JSX; retargeted the risk table's stale task references (size gate → spec task 22, geometry → spec task 21); marked `splits.ts`/`computeSplits`/`MeasureToolbar`/`SplitsBlock` and `jest-axe` as US-9-branch-only in the "Based on" caveat, the reuse table and the not-touched list; added the two missing test files to the impact list; stated the `MAX_CACHED_VALUE_BYTES` derivation (raw chars, from NFR-2's gzip cap) and the UI-9 state enumeration; added the axe policy (`jest-axe` only, no `@axe-core/playwright`, no lockfile change) |
| Review round 2 (FIX → fixed) | Impact table's copy count corrected to 9 constants after `NOTICE_SENTENCE_END` was added; `formatCachedDate` and `formatLastUpdated` now specify a pre-guard against an `Invalid Date`, since `parseActivityPayload` accepts any string for `lastUpdated` and `todayInTimeZone` yields `0NaN-0NaN-0NaN` rather than throwing |
| Post-merge reconciliation | US-9 (PR #47) and US-17 (PR #48) merged on 2026-12-27. Every reuse claim was re-checked on `main` `28ee6cb` and confirmed, closing OQ-D7; the "Based on" line, the reuse table, the not-touched list and the coupling note now describe merged code rather than a pending branch. Added the stylesheet work the Geometry additions table specified but the impact list did not: the reserved-block rules and the `tokenPurity` derivation registry for 74/95/139 px, with `__tests__/tokenPurity.test.ts` added as a modified file |
| Review round 3 (FIX → fixed) | Corrected the reconciliation claim about stylesheet order (the rule order in `activity.css` is grid → details → totals → measure → splits; the DOM order that fixes the band's slot lives in `ActivitySection.tsx`); added the `position: relative` containing block the centred in-grid notice needs, which the shipped stylesheet does not have; attributed `SECTION_VARS` to `ActivitySection.tsx` rather than the facade; marked the derivation-registry examples as illustrative |
| Review round 4 (FIX → fixed) | Repaired the geometry table row the previous edit had corrupted (the `--warning` modifier is restored as its own row and the containing-block justification now cites the two real `position:` declarations), and the impact list names every test module the spec's tasks edit, including the new copy-purity suite |
| Review round 5 (FIX → fixed) | The impact list now also names `activityTypes.test.ts`, the existing suite task 13 extends, so the list covers every test module the spec's tasks edit |
| Review round 6 (FIX → fixed) | The containing-block row states which positioned descendant exists today (the skeleton's 0×0 visually-hidden status span) instead of implying there is none, so an implementer who greps finds exactly what the row says |
