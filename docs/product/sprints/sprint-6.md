# sprint-6

Status: approved

## Goal

Make the published Agent-tool figures honest — no source row's tokens merged away, prompt counts summed from the real request-count column instead of defaulted to 1 — and deliver the ADR-6 automation the release goal still owes: one image, a compose stack whose public API never sees tool data, and a daily unattended import the owner's Agent-tool triggers through a narrow wrapper, with the three never-run frontend manual gates closed in the same owner sessions.

## Stories

1. US-26 Review the Agent-tool (session, model) event grain (backend) — one story, one branch (`agent/us-26-agent-tool-event-grain`), one PR, following the design-first gate below.
2. US-27 Normalise the Agent-tool request-count column (backend) — one story, one branch (`agent/us-27-agent-tool-request-count-column`), one PR, merged **after** US-26 (the two edit the same adapter files; US-27's sums ride US-26's settled grain).
3. US-13 Docker packaging for api and importer (enabler) — one story, one branch (`agent/us-13-docker-packaging-api-importer`), one PR, following its own start gate below. Shares no files with US-26/US-27 (compose/Dockerfile/runbook vs adapter internals); may merge in either order relative to them, but see the image-content risk.
4. US-14 Daily schedule and failure reporting (enabler) — one story, one branch (`agent/us-14-daily-schedule-failure-reporting`), one PR, merged **after** US-13 (the wrapper calls US-13's `importer` compose service).

Two independent tracks: accuracy (US-26 → US-27) and automation (US-13 → US-14). Within each track the merge order is fixed; across tracks the PRs are independent.

## Precondition (start gates)

- **ADR-6 acceptance (blocks US-13 and US-14 only).** The owner accepted ADR-6 on 2026-12-29 at sprint-6 planning (recorded in `docs/product/backlog.md` §Assumptions); per the ID scheme the owner must also set `docs/architecture/adr/ADR-6-docker-deployment-of-api-and-importer.md` Status to `accepted`. Neither US-13 nor US-14 implementation starts before that edit is on main. The accuracy track may start immediately.
- **US-26 design-first gate.** The `/design` pass updates `docs/design/US-17-agent-tool-adapter.md` (with the US-24/US-25 additions): the grain route chosen (one summed event per `(session, model)` pair vs finer-grained events with a wider derived-id basis), the fate rule for a row whose value in a wider-basis column is NULL/unusable (excluded-from-basis vs skip-and-tally — silently dropping it uncounted is neither option), the stability rule for every column added to the basis, and the AC-5 fold-tally signal; plus the implementation spec under `docs/specs/`. The owner approves the route with the design (owner decision at planning, 2026-12-29). If the design concludes a `usage_event` key or schema change is needed, the story stops and raises ADR-3 feedback to the architect; US-26 and US-27 are then withdrawn from this sprint and the sprint exits on the automation track and the manual gates.
- **US-27 spec gate.** No design pass (the story needs none — one candidate appended to the merged chain); the implementation spec under `docs/specs/` must merge after the US-26 design settles the fold its counts sum across, and before US-27 implementation starts.
- **US-13 design gate.** A `/design` pass for the new image-and-compose structure (service definitions, `activity-data` volume, read-only tool mounts via env-var placeholders, the importer entry point in the image, non-root and temp hygiene) plus the implementation spec under `docs/specs/`, both merged before implementation starts.
- **US-14 spec gate.** No design pass; the implementation spec under `docs/specs/` merges before implementation (US-10 spec-PR precedent).

## Exit condition

All of the following, verified by review of the merged diffs and by the owner's recorded runs:

- The ADR-6 Status line reads `accepted` on main, and review confirms no US-13/US-14 implementation commit predates it.
- US-26's design gate is met: the merged design update names the chosen grain route, the wider-basis fate rule and stability rule, and the fold-tally signal; the owner's approval of the route is recorded.
- US-26 is merged (first accuracy PR) and review of its diff confirms each automated criterion of its story file: AC-1 exact-once token sums per day against independently computed row totals on the multi-row-pair fixture; AC-2 straddling-pair rows landing on their own `day_local` with ±1 s midnight pins; AC-3 re-run/overlap invariance and the growing-pair in-place update on the same stable derived id; AC-4 id stability/distinctness and `UNIQUE(tool, source_id)` with no silent folding of distinct events; AC-5 the numeric fold tally on the success line, marker bait in folded rows' non-token values absent from every printed line, `import_run.error` and database bytes, the opencode summary byte-identical and `backend/tests/cli.test.ts` unmodified; AC-6 ≥ 80% line coverage on both adapter modules with the pre-existing suites (US-2/3/23/17/24/25) passing unchanged except the merge-away pins and their direct count consequences.
- US-27 is merged after US-26 and review confirms its automated criteria: the request-count candidate resolved and summed per day (AC-1), the no-count-column fallback still defaulting to 1 **with** its signal (AC-2), chain order pinned with the new candidate at its designated position (AC-3), malformed resolved-count values failing the run loudly with table/column/type-name-only errors and marker-bait scans clean (AC-4), defaulted `prompt_count = 1` rows corrected in place through the upsert with ids and row counts unchanged (AC-5), and coverage plus confined suite edits (AC-6).
- US-13 is merged and review confirms its automated criteria: compose-config assertions (one image with importer + rules config; `api` long-running, `importer` on-demand with no ports/restart — AC-1; shared `activity-data` volume, read-only tool mounts on the importer only, none on the api — AC-2), the env-var/secrets/paths scan and `.env.example` (AC-3), non-root `USER` plus temp-dir cleanup after success and injected failure (AC-4), the multi-tool merged series through the image's own CLI entry point (AC-5), the US-4/US-5 suites unchanged with no new network surface (AC-6), and the repo-relative runbook (AC-7).
- US-14 is merged after US-13 and review confirms: the wrapper's single recorded `docker compose run --rm importer` invocation and nothing else (AC-1), exit-code passthrough for 0/1/2 (AC-2), byte-for-byte one-line summary passthrough with no added content (AC-3), no scheduler inside the script (AC-4), and the scratch-database success/failure/recovery test — failed run records `import_run` status and error, data keeps being served, the missed day reappears exactly once on the next run (AC-5).
- The combined owner host session (owner-confirmed scheduling at planning) is recorded in this file: US-26/AC-7 on **both** Agent-tool deployment copies (probe snapshot first — row count, distinct `(session, model)` pairs, row-level per-day token sums — then import exit 0 with `events_written > 0` and imported per-day token totals equal to the probe's row-level sums: the 20-and-18-rows-never-yielded under-reporting gone); US-27/AC-7 in the same session (request-count probe then imported per-day `SUM(prompt_count)` equal to the column sum, no longer the row count); and the three frontend gates deferred since sprint-4 — US-10/AC-8 (filter session against a second-tab `GET /activity` read, wireframe agreement, keyboard-only — its spec UI-16 adds the 200%-zoom and 360-px checks, run as agreed there), US-11/AC-8 (cached copy + offline notice with the API blocked; first-visit empty state), US-12/AC-6 (keyboard-only walkthrough desktop and 360 px; browser Lighthouse ≥ 90). Agreement and scores only, never values.
- US-13/AC-8 and US-14/AC-6 host observations are recorded in this file, in the same owner session or a follow-up one before the sprint review: build succeeds, `docker compose run --rm importer` exits 0 with `events_written > 0`, the api serves `GET /activity` from the volume, non-zero uid, no tool mount visible in the api container, importer with no published port (US-13/AC-8); and the registered daily job completing untouched past one `Asia/Singapore` midnight within the NFR-3 one-minute daily budget, plus the one deliberately-failed run reporting only the sanitised line and exit code (US-14/AC-6).
- A review of every merged diff finds no real personal data, hostnames, real account-bearing host paths, real model names from live logs, real tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures, runbooks or commits.

## Manual gate records

Executed on the owner's host 2026-12-31. Counts and shapes only; no raw values, host paths
or unaliased tool names. Both source databases were read only via online `.backup` copies
(ADR-6 copy-before-read); every scratch output database was fresh per run.

### Agent-tool deployment one (internal stack) — US-26/AC-7, US-27/AC-7 — PASSED

Copy-before-read: online `.backup` of the live database; `PRAGMA integrity_check` = `ok`;
copy byte-identical in size to its source; source unmodified since 2026-12-29.

Pre-import probe on the copy, before any import: 29 rows; 9 distinct
`(session_id, model)` pairs; `typeof(api_call_count)` = `integer` for 29/29;
`typeof(first_seen)` and `typeof(last_seen)` both `real`, 0 NULL, all rows inside the
epoch-seconds band; `billing_base_url` 2 distinct values, `billing_mode` 1 distinct value;
full six-column key groups equal to basis groups (29 = 29).

| day | rows | input tokens | output tokens | prompts (column sum) |
|---|---|---|---|---|
| 2026-11-22 | 5 | 96,770 | 14,757 | 36 |
| 2026-11-23 | 1 | 20,381 | 4,098 | 1 |
| 2026-11-24 | 3 | 660,843 | 70,559 | 113 |
| 2026-11-25 | 13 | 2,670,829 | 208,144 | 308 |
| 2026-11-27 | 7 | 115,975 | 79,637 | 120 |
| **total** | **29** | **3,564,798** | **377,195** | **578** |

Import: exit 0, `events_seen=29 events_written=29`, `days=` the five days above,
`instants_truncated=29 instants_rescaled=29`, no ` rows_folded=` suffix, wall clock 0.87 s
against NFR-3's 60 s daily budget. Idempotency re-run into the same scratch database
changed every figure by 0, held `COUNT(*) = COUNT(DISTINCT tool || source_id)` at 29, and
left two `success` rows in `import_run`.

Reconciliation: `events_seen + rows_folded` = 29, equal to the probe's usable row count.
The merged grain published 9 events and 68,256/30,400 tokens for this same deployment on
2026-12-29, with 2026-11-24 absent entirely; prompt totals equalled the row count (9)
against an actual request-count column sum of 578.

### Agent-tool deployment two (public stack) — US-26/AC-7, US-27/AC-7 — PASSED

Same chain. Probe: 31 rows; 13 distinct `(session_id, model)` pairs; `api_call_count`
`integer` for 31/31; both instant columns `real`, 0 NULL, epoch-seconds band;
`billing_base_url` 2 distinct, `billing_mode` 1; full key groups equal to basis groups
(31 = 31).

| day | rows | input tokens | output tokens | prompts (column sum) |
|---|---|---|---|---|
| 2026-11-16 | 4 | 36,858 | 1,111 | 6 |
| 2026-11-19 | 4 | 39,623 | 999 | 11 |
| 2026-11-20 | 7 | 37,397 | 1,406 | 15 |
| 2026-11-21 | 5 | 444,709 | 41,417 | 101 |
| 2026-12-25 | 11 | 724,546 | 89,863 | 296 |
| **total** | **31** | **1,283,133** | **134,796** | **429** |

Import: exit 0, `events_seen=31 events_written=31`, the five days above,
`instants_truncated=31 instants_rescaled=31`, no ` rows_folded=` suffix, wall clock 0.92 s.
Idempotency re-run: every figure changed by 0, distinct ids 31, two `success` rows.
Reconciliation: 31 + 0 = 31. The prior merged grain published 13 events and
417,120/20,190 tokens here, with prompts equal to the row count (13) against an actual
column sum of 429.

**Design OQ-1 answered.** `PRAGMA table_info` on the usage table is identical on both
deployments. The billing-like column is `billing_provider`, resolved by the `provider`
role's third candidate, and the task-like column is `task`, resolved by the `task` role's
first candidate — both inside the adapter's candidate chains, so both derived-id basis
segments carry genuine values. The source table's own primary key is the six columns
`session_id, model, billing_provider, billing_base_url, billing_mode, task`; the derived-id
basis covers four of them. `billing_base_url` is not invariant (2 distinct values), yet
basis groups equal full key groups on both deployments, so the provider and task columns
alone separate every row and no fold occurs. Because that column stays outside the basis,
an endpoint rewrite between runs cannot mint a new id and strand a stale twin, so the
omission is protective for design OQ-2. Recorded as a design observation: two primary-key
columns sit outside the basis, and candidate-chain extension is not triggered by these
deployments because both roles resolve.

### Notes applying to both deployment passes

- `rows_folded` was absent on both runs (no folds). Correct, because the widened basis
  hashed the formerly-colliding rows apart — but it means `foldMapped`'s prompt-count
  summation was exercised only by fixtures, never by live data.
- Deployment one's 2026-11-23 row shows one event and one prompt, so
  `SUM(prompt_count) == COUNT(*)` there is true data from a single request, not the defect.
  AC-7's "no longer equals the row count" is satisfied by the other nine day-rows and by
  both grand totals.
- The prompt totals could not have come from the fallback path: `api_call_count` is a real
  `integer` column, so the default-to-one path never fired. Had it fired, prompts would
  have equalled the row counts (29 and 31) rather than 578 and 429.
- Scratch databases are WAL-mode with no `-wal` or `-shm` sidecars after a clean close, so
  a read-only URI fails with `SQLITE_CANTOPEN` (14); read-back used a guarded plain path.
- Spec defect found: the probe SQL printed in both specs' manual task,
  `date(col, '+8 hours')` against epoch-seconds columns, returns NULL for every row and
  silently groups the whole table under one NULL key, and `strftime('%s', now)` returns
  TEXT that compares false against numerics. Corrected probes add `'unixepoch'` and cast to
  integer. Design feedback.
- The cost columns are in no column role and are never selected, and the usage table
  carries no prompt-content column, so NFR-5 holds by construction.

### US-13/AC-8 — compose stack on the owner's host — PASSED

Built from the merged main commit. `docker compose build` exit 0; image 410 MB; `id -u`
inside the image returned 1000; both `dist/index.js` and `dist/import/cli.js` present.
Resolved config shows `importer` with four `--tool`/`--db` pairs, no `ports:` key, three
read-only mounts plus the shared activity-data volume, and no tool mount on `api`.

`docker compose run --rm importer` exited 0 with `events_seen=11 events_written=11`,
`instants_truncated=11 instants_rescaled=11` and a wall clock of about 0.3 s. The baseline
was taken from the deployment-two copy's seven-day window probe before the run — 11 events,
724,546 input, 89,863 output, 296 prompts — and matched exactly. `GET /activity` on the
loopback port served the volume's data; the run-as check returned a non-zero uid; the
tool-data listing inside `api` failed; the container listing showed the api published on
loopback only with no importer entry. The importer's temporary directory was empty after
runs, which is AC-4's temp hygiene observed on the real bind-mount path.

`import_run` after the session held success 11/11, failed 0/0, success 11/11, while
`usage_event` still held 11 events, so the recovery run re-upserted rather than
duplicated. US-17/AC-8's read-only bind-mount half, recorded as unexercised since
2026-12-28, was exercised by this pass.

- `events_written=11` is Agent-tool only. The opencode adapter ran and yielded nothing: its
  three candidate messages all fall on 2026-11-01, outside the shipped seven-day default
  window. This figure must not be read as both tools flowing.
- NFR-14 remains unmet, not met. The one-minute half is observed at about 0.3 s; the
  two-gigabyte temporary-disk half was not measured, because the copy directory could not
  be caught mid-run at this speed, as in the 2026-12-28 attempt. Image size is not a
  temp-disk figure and was not compared to that budget.
- Origin posture observed on the live container: a request with no `Origin` header and one
  with an unallowlisted `Origin` both return 200 without an access-control-allow-origin
  header, while the allowlisted origin returns 200 with it. Enforcement is the header's
  absence, not a blocked status code.
- Environment substitution: host port 7000 was used instead of the documented default
  because another service on the owner's host already holds 8080. The binding remains
  loopback-only.
- Mount-minimisation finding. All three tool mounts are directory- or volume-level where a
  single file is required. The Agent-tool data directory holds authentication material and
  private history beside its database; the opencode directory holds log and shell
  directories; the Chat-tool volume holds uploaded files and a cache. Nothing is read — the
  image runs one command, publishes no ports, the api carries no tool mount, and no
  non-role column is ever selected — but each mount grants more than the importer needs.
  File-level binds are the fix. Design feedback, not a story change.
- The Chat-tool mount was satisfied by that tool's real named volume, identified by WAL
  sidecars beside its database together with the vector-store directory, per the US-1
  findings. No placeholder volume was created. Nothing reads it: the importer command
  imports opencode and the Agent-tool only, and the Chat-tool adapter remains unstarted.

### US-14/AC-6 — deliberately-failed run — PARTIAL, scheduled day pending

The wrapper was invoked directly and with standard input detached. Observed: a successful
run exits 0, prints one summary line and adds no wrapper tag; a failed run, with the
database path present but not a usable database, exits 1, prints the wrapper tag on standard
error and a sanitised error naming candidate table names and `tables present: 0` — no host
path, no row value and no unaliased tool name — while `import_run` records that run as
`failed` with zero events written and the earlier successful run's data keeps being served;
a bad argument exits 2. Recovery restored 11 events with no duplication.

Pending: one registered daily run completing untouched past an `Asia/Singapore` midnight
within NFR-3's one-minute budget. The sprint does not close without it.

### US-10/AC-8 and UI-16 — PASSED

Reviewed on the review stack's seeded fixture database (two tools, three task types, 300
activity days) in a production build rather than the dev server, on a substituted host port
because 8080 and 3000 were both occupied on the owner's host.

Figures were compared independently of the page's own JavaScript, by reading the same api
the page calls and recomputing the sums in the terminal.

| view | heatmap and totals as shown | api recomputation | result |
|---|---|---|---|
| unfiltered | 149.7k / 41.7k / 1,200, streaks 300 and 300 | 149,700 / 41,700 / 1,200; 300 distinct days, longest run 300 | agreed |
| one model plus one task type | 24.9k / 6,850 / 100, streaks 1 and 1 | 24,850 / 6,850 / 100; 100 distinct days, longest run 1 | agreed |
| model only | — | 49,900 / 13,900 / 400 | agreed |
| task type only | — | 49,800 / 13,800 / 300 | agreed |

Metadata agreed as well: the `from` and `to` dates, `lastUpdated` rendered in
`Asia/Singapore`, and the task-type and model lists driving both selects. Legend quantile
bands rescale between the unfiltered and filtered views, which matches the wireframe.

The no-match view was tested on three model and task-type pairs the api confirmed empty.
Wireframe frames matched: desktop unfiltered, both filters active, no match, pinned day
where the filter matches nothing, first load, zero payload, control states, phone 360 px
active and no match, and the tablet 700 px band. The zero-payload distinction the wireframe
requires was confirmed — an empty payload shows the no-data state with both selects
disabled and not the filter no-match notice. The whole session completed with keyboard
only, with the focus ring visible and moving between controls.

- This pass ran on seeded fixture data, as the story specifies. It is not evidence about
  the published feed's real contents.
- The session was repeated at 200 % text zoom and at 360 px: the five steps stayed
  operable keyboard-only, the focus ring stayed visible at every stop, and Clear filters
  stayed clear of the chip band and the heading. UI-16's zoom and narrow-width checks met.

### US-11/AC-8 — FAILED (cache-cap defect found by the manual gate)

Environment: the same review stack, seeded fixture database (300 days × two tools, 600
rows), served over the loopback port substituted for the spec's dev-server port. The
console showed the dev-mode hot-reloader, matching AC-8's dev-server wording.

Observations on the owner's host, in order:

1. A fully successful load (figures and last-updated line rendered) leaves
   `Object.keys(localStorage)` equal to `['ally-supports-cache']` — no
   `activity.payload.*` key.
2. A storage probe (`setItem`/`getItem`/`removeItem`) succeeds: storage is neither
   disabled nor quota-blocked.
3. The served payload serializes to 100,345 characters against the gateway's raw-char
   cap of 100,000, so `writeCachedPayload` answers false silently — its never-throw
   guard, as designed.

Root cause (design, not UI): the cap pins uncompressed characters to NFR-2's 100 KB
*gzipped* response bound. Gzip compresses this JSON shape severalfold, so a payload
legitimate under NFR-2 necessarily exceeds the raw-char pin; at full twelve-month size
the offline fallback cannot store a copy, and the visitors with the most activity
history silently lose offline resilience.

AC-8 outcome: leg (a) cannot reach the offline state at all — with the api request
blocked the section renders the unavailable notice (no cached copy exists), and leg (b)
renders the identical view, so the two states AC-8 requires to differ are the same
view. The UI is correct for a cacheless payload; the missing write is the defect.

Why automation missed it: the RTL storage case uses a fixture under the cap and pins
that fixture's size rather than the payload format's, and the Playwright suites *seed*
localStorage via `addInitScript`, never exercising the writer. Recorded as design
feedback: the fix's regression case must run a realistic-size payload through the
writer and assert the key exists.\

Further owner observations, same session: with the api blocked, the section renders the
unavailable notice (`Activity data is not available right now. Please try again later.`)
with a Retry, figures absent; a Retry while blocked issues one request and the notice
persists; after unblocking, one Retry restores the full section (the request revalidated
with a 304 — one request per activation, confirmed in the network log). Because no
cached copy can ever be written at fixture size, clearing site storage is a no-op and
leg (b) renders the identical view to leg (a) — which is precisely the distinction AC-8
requires and this build cannot make. After a successful Retry, focus remained inside the
grid (observed on a day cell; UI-7's pin names the grid scroll container — recorded for
reconciliation in the fix spec, behavior judged acceptable pending that review).

Disposition: not passable on this data. Fix tracked via its own spec (interview →
implement); after it merges, this gate is re-run on a freshly built review stack, and
only then may US-11/AC-8 read PASSED. This entry is the gate's evidence until then.

### US-12/AC-6 — PASSED (owner agreement; trace depth recorded per width)

Desktop pass as recorded previously: keyboard-only walkthrough of the five steps with the
focus ring visible at every stop. The 360 px pass was completed on the same review stack in
the 2026-12-31 session: the whole section flow — grid, month navigation, pinning a day,
switching measure, opening the table — was operated keyboard-only, and the owner reports
every step worked and focus order followed visual order with no upward jumps or skipped
visible controls.

Trace depth is recorded as it was captured: at 360 px the filter toolbar and chip band were
traced control by control — Tab rotates the two selects, Enter opens a dropdown, arrow keys
move through options, Enter commits the option, Tab reaches the chip remove control and
Enter activates it. The grid-and-beyond sequence beyond the chip band is carried on the
owner's agreement, which is the verification the story's AC-6 specifies (agreement and
score only).

Browser Lighthouse on the home route (incognito window, storage cleared): Accessibility
score 100, against the required 90. Recorded as context only, not a gate criterion:
Performance 86, with render-blocking requests and unminified CSS/JavaScript as the named
insights — this is the home route's first real audit, the repository's own lighthouse
script being a stub, which is why no number existed before.

## Out of scope

- US-21 (backup copies of `activity.db`) — depends on US-13 and US-14 landing; the NFR-13 destination open question still stands. Next candidate.
- US-18 (Chat-tool adapter) — held until US-26's settled grain is proven on the owner's host (its backlog row carries the grain-design note); US-15 (backfill/reclassify) — held.
- US-16 (production tunnel hostname and cross-origin proof), US-19, US-20, US-22.
- Per-deployment attribution of the two Agent-tool copies and any `usage_event` schema change (ADR-3 — architect's remit; the standing owner open question).
- ADR-4 task-rule tuning; NFR-14's real-database budget measurement (architect feedback).
- Any scheduler implementation inside our code (US-14/AC-4 pins there is none) and any notification channel beyond exit code + one line.

## Risks

- US-26's finer-grained route makes derived ids sensitive to the columns it adds to the basis: a tool rewriting a billing/task value between daily reads would leave a stale twin row instead of updating in place. Mitigation: the design's stability rule, AC-3's growing-pair pin, AC-4's distinctness pins, and the AC-7 host re-run over both deployment copies before the sprint exits.
- US-26 stopping on an ADR-3 schema need would strand US-27 mid-sprint (its sums pin to the settled grain). Mitigation: the design-first gate surfaces this before any implementation; the exit condition's contingency releases the sprint on the automation track.
- The accuracy and automation tracks touch the same image content: US-13 bakes the importer into the image while US-26/US-27 change what the importer does. Mitigation: merge-order freedom across tracks is deliberate — the image ships whatever `src/import/**` holds at build; AC-5 runs the same CLI entry point in-process, so accuracy regressions cannot hide in packaging. Review must confirm no adapter logic duplicated into deploy code.
- US-13's automated ACs are config assertions and in-process tests — they cannot prove Docker behaviour. Mitigation: every Docker-truth claim lives in AC-8 as Manual (user); the exit condition requires the host record, mirroring the US-17/AC-8 lesson that fixtures and configs encode assumptions the live host can falsify.
- US-14/AC-6 needs a scheduled `Asia/Singapore` midnight to pass; the sprint cannot close until the owner lets one day pass untouched. Mitigation: the exit condition allows a follow-up session before the sprint review; the wrapper's stubbed tests (AC-1–AC-3) prove the script itself early.
- A real host falsifies the compose assumptions (WAL sidecars, mount permissions, WAL `-shm` failures — ADR-6 Context; the Chat-tool database is WAL per the US-1 findings). Mitigation: copy-before-read is already the adapters' rule (AC-4 pins its temp lifecycle); AC-8's host record will show any falsification before the daily job is trusted.
- The commit that registers the wrapper on the owner's Agent-tool grants that tool import power; the narrowness is the guard (US-14/AC-1 pins a single recorded invocation). Review must reject any widening (extra subcommands, arbitrary arguments).

## Carried-over stories

none. Sprint-5's stories (US-24 PR #61, US-10 PR #63, US-25 PR #68) are all merged and recorded done. The three frontend manual gates carried here (US-10/AC-8, US-11/AC-8, US-12/AC-6) are deferred *verifications* of already-merged stories, not carried stories; US-17/AC-8 closed on the US-25/AC-9 record (data half — the bind-mount half rides US-13/US-14 now being built). The US-5/AC-5 tunnel check remains deferred to US-16.

## Retrospective notes

Left empty until the sprint review.
