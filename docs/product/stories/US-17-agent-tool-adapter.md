# US-17: Agent-tool adapter

Status: approved

## Story
As the site owner, I want the importer to also read the Agent-tool's local usage data into normalised events, so that my second AI tool's activity joins the same heatmap and totals from the one schema — with prompt content dropped inside the adapter, as with opencode.

## Requirements
FR: FR-12, FR-14, FR-15, FR-17. BR: BR-1, BR-3, BR-6. NFR: NFR-5, NFR-7, NFR-10, NFR-11. ADR: ADR-3, ADR-4, ADR-6 (proposed).

## Acceptance criteria
- AC-1: Given a generated fixture database shaped per the US-1 findings (per-session and per-session-per-model usage rows with timestamps, input/output token breakdowns, model and billing-provider names, plus session metadata usable as ADR-4 rule input), when `npm run import:usage -- --tool agent-tool --db <fixture>` runs, then normalised `usage_event` rows are written with the correct `tool`, `source_id`, `occurred_at_utc`, `day_local`, `input_tokens`, `output_tokens`, `prompt_count`, `model` and `task_type`, and a session spanning `Asia/Singapore` midnight is split across the two correct days. (Verified by: Jest importer tests over generated fixtures; FR-12, FR-15, ADR-3; NFR-11 day-boundary cases.)
- AC-2: Given fixture columns that would carry free-text content are filled with unique marker strings, when an import completes, then no marker string appears anywhere in `activity.db`, in the events the adapter yields, or on the importer's stdout. (Verified by: Jest test scanning the database file bytes, adapter output and captured stdout for the markers; BR-1, NFR-5.)
- AC-3: Given a completed import, when the same import runs twice, or a second run's window overlaps the first, then the row count and all totals change by 0, and rows from this tool coexist with opencode rows in `usage_event` under the one schema with per-day figures combining across tools. (Verified by: Jest tests re-running the import, overlapping windows, and running both adapters over the same fixture; FR-17, NFR-7, FR-15.)
- AC-4: Given any run, when it finishes, then an `import_run` row records started_at, finished_at, status, events_seen and events_written, exit code is 0 on success and non-zero on failure, and stdout is a one-line summary of counts and dates only. (Verified by: Jest tests capturing exit code and stdout and reading `import_run`; ADR-3.)
- AC-5: Given the adapter's source access, when it reads a source database, then it opens only a copy made in a temporary directory (never the live file read-write), and it reads no path other than the configured tool database path — a test pointing the adapter at an unrelated database path fails closed with a non-zero exit and no rows written. (Verified by: Jest test reviewing the open path plus a wrong-path negative test; BR-3, ADR-3, ADR-6.)
- AC-6: Given the model and task-type mapping, when rows are imported, then `model` is stored as the short stable `provider/id` name (US-23 normalisation applied — 0 values containing `{` or `}`), and task types come only from the ADR-4 configured list with anything undeterminable landing in "Uncategorised" (FR-14) — raw task-column values are never stored verbatim unless they are configured list members. (Verified by: Jest tests over fixture task-column values inside and outside the configured list; FR-12, FR-14, BR-6, ADR-3, ADR-4.)
- AC-7: Given the new adapter and mapping modules, when `npm test -- --coverage` runs in `backend/`, then their line coverage is at least 80%. (Verified by: Jest coverage report in CI; NFR-10.)
- AC-8: Manual (user): Given the merged branch on the owner's host, when the owner runs the import against a fresh scratch `activity.db` pointed at the Agent-tool's real database (read-only bind-mount path, copy-before-read), then the run exits 0, and the owner reports counts and shapes only — rows seen/written, distinct `model` values, count of `model` values containing braces (expected 0), `days=` list — and confirms the day figures plausibly match the tool's own usage view. (FR-12, FR-15, ADR-6.)

## Out of scope
- The Chat-tool adapter (US-18) and its token-variant mapping.
- Docker packaging, the read-only mount configuration and the daily schedule (US-13, US-14, gated on ADR-6 acceptance) — this story ships the adapter code and fixtures only; the owner runs it manually against a copy.
- Tuning the ADR-4 rules for the Agent-tool's task column beyond wiring the adapter to the config (open backlog question on task coverage; owner decides separately).
- Backfill/reclassify commands (US-15).

## Dependencies
US-2 (adapter interface, classifier, schema), US-3 (adapter pattern to copy, US-23 model normalisation) and US-1 (log-structure findings) all merged. No UX artifacts needed. If ADR-6 is rejected, the access route in AC-5/AC-8 must be re-checked before the production mount story, but the fixture-level work here stands.

## Design needed
yes: second real adapter — introduces the mapping from a per-session-per-model usage schema to message-level normalised events and the source-id derivation for a tool whose rows have no per-event id.

## Branch name
agent/us-17-agent-tool-adapter

## Notes
Per the US-1 findings (docs/product/findings/us-1-tool-log-inspection.md, §3.1): the Agent-tool data sits on a bind-mounted host directory; its database records session-level and per-session-per-model timestamps, input tokens (with cache/reasoning breakdowns), output tokens and model names with billing provider; a task column on the per-model usage table plus session metadata (working directory, repository, source, profile, tool names) are candidate ADR-4 rule inputs, with the column's value space not yet read — treat unknown values as Uncategorised (FR-14 behaviour already in the classifier). Journal mode on the inspected copy was not WAL and no `-wal` file was present; still copy the database (with `-wal`/`-shm` if present) before reading, per ADR-6. Decide whether prompt_count maps to user-message-derived events or per-session request rows in the design doc; the fixture must make the choice explicit and idempotent (AC-3). `source_id` may need to be derived (hash of tool + stable row identifiers); document the merge limit as US-3 did (ADR-3). Tool names stay aliased in all tracked files (aliasing note in the backlog header). Tests use generated fixtures only; never real logs.

## Type
backend

## UX needed
no: no screens are added or changed.
