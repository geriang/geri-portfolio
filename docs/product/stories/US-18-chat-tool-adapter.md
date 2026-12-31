# US-18: Chat-tool adapter

Status: approved

## Story

As the site owner, I want the Chat-tool's per-message usage read into the same merged series as my opencode and Agent-tool usage — tokens from its JSON usage column, models from its message model reference, every session honest under "Uncategorised" — so that the heatmap shows my whole AI usage from three tools instead of two, with no prompt or response content ever leaving the tool's database.

Origin: the US-1 findings §3.2 (named volume, WAL database, per-message timestamps and model references, token counts inside a JSON usage column with provider-dependent key sets — OpenAI-style versus Ollama-style — and **no tool-recorded task metadata**, so sessions land in "Uncategorised" per FR-14 unless I apply folders/tags myself). The adapter is designed against US-26's settled grain (`docs/design/US-26-agent-tool-event-grain.md`, D-G1 route (b): finer-grained events on the widened derived-id basis with fold-summing and the natural-id bypass) — the Chat-tool's per-message table may show the same grain and count-column gaps the 2026-12-29 Agent-tool host pass found.

## Requirements

FR: FR-4 (prompt counts for the prompts measure), FR-12, FR-14, FR-15, FR-17. BR: BR-1, BR-3, BR-4. NFR: NFR-5, NFR-7, NFR-10, NFR-11, NFR-12. ADR: ADR-3, ADR-6; ADR-4 as classifier context, unchanged.

## Acceptance criteria

- AC-1: Given a generated Chat-tool fixture database in WAL mode with its `-wal` sidecar, when the import runs through the adapter, then every in-window message row yields a normalised event whose input and output tokens are read from the JSON usage column under **both** recorded key-set variants (an OpenAI-style row and an Ollama-style row, named fixture rows asserted individually), whose model comes from the message's model reference, and whose `day_local` is the `Asia/Singapore` day of the row's own timestamp — per-day `GROUP BY day_local` `SUM(input_tokens)`/`SUM(output_tokens)` equal sums the test computes independently over every in-window source row, with a straddling pair (23:59:59 / 00:00:00 local) pinned ±1 s of local midnight on different days. (Verified by: Jest importer tests over the fixture comparing per-day sums to in-test row-by-row totals; FR-12, FR-4, BR-4, NFR-11.)
- AC-2: Given a fixture row whose usage JSON carries no token keys, when the import runs, then the row still yields a prompt-only event with zero token counts and lands in the numeric token-missing tally the design names (tolerating missing token counts is the story promise — never a silent skip); given a row whose usage column holds malformed JSON, then that row is skipped with a numeric signal naming table, column and value TYPE only, while the run continues — and a table whose usage column is unusable for **every** row fails the run closed (0 written, non-zero exit), the merged whole-column rule. (Verified by: Jest adapter tests on both variants plus a whole-column-unusable schema variant; FR-12, NFR-12.)
- AC-3: Given Chat-tool rows carry no tool-recorded task metadata (US-1 findings §3.2 3b), when events are stored, then every Chat-tool event's `task_type` is the classifier's "Uncategorised" (FR-14/ADR-4 fallback — the adapter supplies no task value, it does not hardcode one), and the section's existing task-type split and filter (US-9/US-10, built on opencode data) show it honestly; the folder/tag fields are **not** read. (Verified by: Jest importer assertion on stored `task_type` plus a review check that no folder/tag column appears in the adapter's column candidates; FR-14 via the ADR-4 fallback.)
- AC-4: Given the fixture, when the prompts measure is read, then each event's `prompt_count` equals the per-message count rule the design settles for this tool (the rule mirrors the opencode baseline of US-1 findings §5 — user-role messages — but the Chat-tool has no recorded baseline of its own: the design pins it from the git-ignored full inventory, as it must for the key-variant chains; reuse the merged `resolvePromptCount` pattern including its default-with-signal fallback), and the per-day `SUM(prompt_count)` equals the test's independent count of prompt-bearing rows. (Verified by: Jest importer test pinning per-day prompt sums against in-test counts; FR-4, FR-12.)
- AC-5: Given a run that imported the fixture, when the same window runs again or an overlapping window reruns it, then `COUNT(*)` and every per-day `GROUP BY day_local` `SUM` (input, output, prompts) change by 0, the derived ids stay stable across re-reads of unchanged rows (volatile token/count/instant columns excluded per the settled US-26 stability rule; the natural-id bypass applies to a real id column when present), and `UNIQUE(tool, source_id)` never folds two genuinely distinct events. (Verified by: Jest re-run/overlap tests and a post-run `COUNT(*) = COUNT(DISTINCT tool || source_id)` pin; FR-17, NFR-7, ADR-3.)
- AC-6: Given marker-bait text planted in every text-bearing fixture column (message content, model-reference aliases, JSON usage string values), when any run — success or injected failure — completes, then no marker appears in `activity.db` bytes (including `-wal`/`-shm` sidecars), `import_run.error`, thrown error messages or captured stdout/stderr; every new message names table, column and value TYPE only; the adapter reads its copy with the same copy-before-read rule (WAL sidecar copied with the database) and no query selects a content column. (Verified by: Jest marker-scan over database bytes and captured output, plus diff review of the adapter's SELECT list; BR-1, BR-3, NFR-5, ADR-6.)
- AC-7: Given the merged multi-tool database (opencode + Agent-tool fixtures imported first), when the Chat-tool import runs into it, then all three tools coexist as one merged series: `GET /activity` metadata lists the Chat-tool among its tools, and the combined per-day totals equal the sum of the three tools' independent per-day totals. (Verified by: in-process Jest test importing all three fixtures and calling the `GET /activity` handler; FR-15.)
- AC-8: Given the new adapter and mapping modules, when `npm test -- --coverage` runs in `backend/`, then both keep ≥ 80% line coverage and the entire pre-existing merged suite (US-2, US-3, US-23, US-17, US-24, US-25, US-26, US-27, US-13, US-14) passes unchanged; `tests/cli.test.ts` stays unmodified and the opencode success line byte-identical. (Verified by: Jest coverage report, full-suite run, diff review; NFR-10.)
- AC-9: Manual (user): Given this story merged on the owner's host, when the owner runs the host pass against a copy of the Chat-tool's live database taken from its named volume (copy-before-read with `-wal` per ADR-6; the US-26 pass's shape), then the owner first takes the probe snapshot — message-row count, usage-column `typeof()` census, both key-variant counts, distinct model-reference shapes, row-level per-day token sums, prompt-bearing row count — and only then imports into a fresh scratch `activity.db`, which must exit 0 with `events_written > 0` (an `events_seen=0` run is never recorded as passing), reporting counts and shapes only: `events_seen`/`events_written`, the token-missing and skip tallies, the "Uncategorised" share (expected 100% unless the owner's own folders/tags are later wired — a number, not a shrug), imported per-day token totals equal to the probe's row-level sums, and the run wall time against NFR-3's ≤ 1-minute daily budget. (FR-12, FR-14, FR-15, FR-17, ADR-6.)

## Out of scope

- Owner-applied folder/tag metadata as ADR-4 rule inputs (US-1 findings §3.2 3c calls that owner-curated classification, not log evidence; a task-rule tuning story stays a separate owner open question).
- The per-message `task_type` for the Chat-tool beyond the honest "Uncategorised" (AC-3).
- Vector-store data in the tool's data directory (US-1 findings §3.2 3a — not a usage store).
- Per-deployment attribution anywhere in the series — settled 2026-12-31: the merged display stands (backlog Open questions).
- Backfill/reclassify (US-15), backups (US-21), the production tunnel (US-16); no `usage_event` schema change (ADR-3 — the settled US-26 route needed none and this story needs none either; if the design finds one, it stops and raises ADR-3 feedback).
- Any change to US-17/US-24/US-25/US-26/US-27 behaviour or AC IDs; the opencode and Agent-tool adapters are used as-is.

## Dependencies

US-1 (findings §3.2 — the structural contract), US-2 (adapter interface, classifier), US-3 (import machinery, copy-before-read), all merged; US-26's settled grain and stability rules as **design guidance** (its backlog row: not a code dependency — different table — but the design must state how the per-message table maps onto the settled basis and where the natural-id bypass applies). US-13's compose importer mounts the Chat-tool's named volume read-only (merged). Start gate: the `/design` doc for the Chat-tool adapter plus the implementation spec under `docs/specs/` merge before implementation (US-24/US-25/US-26 precedent). AC-9 depends on the owner's host and a readable copy of the live database.

## Design needed

yes: a new adapter — the JSON-usage key-variant mapping (OpenAI-style vs Ollama-style), the prompt-count rule, the derived-id basis choice for per-message rows under US-26's settled route, and the token-missing/skip signal set are new decisions the tech lead must settle before implementation.

## Branch name

agent/us-18-chat-tool-adapter

## Notes

- Where the work lives: new adapter/mapping modules beside the merged ones under `backend/src/import/adapters/` (names the spec settles), its fixture builder beside `backend/tests/fixtures/` (generated data only — the Chat-tool's real database is never copied into the repo), an adapter registration in the CLI's tool list, and the compose env-var wiring US-13 already provides for its mount. No edits to the Agent-tool or opencode adapters.
- The JSON usage column is read as text and parsed in-process; SELECT lists must never include message content columns (AC-6's diff check). Key-name sets observed in US-1 came from a key-names-only extraction — the design pins the candidate key chains from `docs/product/findings/us-1-tool-log-inspection.md`, kept in the git-ignored local findings file where full inventories live.
- WAL is the falsification risk ADR-6 names: the live database is WAL, so the copy step must carry `-wal` (and `-shm` if present) or the copy may miss recent rows — AC-9's probe-vs-imported row-level sums is the guard, mirroring how US-25/AC-9 caught the Agent-tool's instant-shape gap.
- The combined-signal rule stands: every new counter is numeric, success-line or failure-line as merged, and never carries values (NFR-5 pattern).
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). AC-9 reports counts and shapes only — never values, never paths.

## Type

backend

## UX needed

no: no screens are added or changed; the third tool becomes visible as data in the existing section (the tool split/filter itself is US-20, Could, unscheduled).
