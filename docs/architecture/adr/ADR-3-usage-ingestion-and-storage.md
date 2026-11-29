# ADR-3: Local importer CLI, run daily by the Hermes agent, writes a separate SQLite database

Status: accepted

## Context
Usage comes from several AI tools that each keep local logs or a database (FR-15). Imports run once a day without owner action (FR-16), may overlap (FR-17), and must never store or publish prompt content (BR-1). The owner said a local Hermes agent will run the daily cron job. Source formats are not yet known (requirements open question). The backend already uses `better-sqlite3`.

## Options considered
### Option A: Importer CLI on the owner's machine writes directly to a dedicated SQLite file; the agent only triggers it
- Pros: no public write path; prompt text is read and discarded in the same local process; deterministic and testable; the agent's model never needs to see log content.
- Cons: the importer must run on the machine that holds the logs and the database.

### Option B: The agent itself reads logs and POSTs records to an `/ingest` endpoint
- Pros: agent-driven and uniform if tools live on different machines.
- Cons: adds a write surface that needs token protection; passes raw log content through the agent (privacy risk against BR-1); non-deterministic.

### Option C: Reuse `portfolio.db` for usage tables
- Pros: one file.
- Cons: mixes scraped site content with usage metrics; the scraper rewrites that file, so a bad scrape could touch usage data.

## Decision
Option A, with a dedicated database file (`activity.db`, gitignored like the existing `*.db`). Key points:
- **Trigger:** the Hermes agent runs one command on a daily schedule (`import:usage` in the backend package). The command exits non-zero on failure and prints only a short summary (counts, dates, errors); it never prints source content.
- **Adapters:** one adapter per tool behind a shared interface that yields normalised usage events: tool, source record id, timestamp, day, input tokens, output tokens, model name, task type, prompt count. An adapter must drop any prompt or response text before the event leaves it. A new tool means a new adapter and no schema change.
- **Storage:** an append-or-update `usage_event` table with a unique key on (tool, source record id), plus an `import_run` table that records start, finish, status, counts and the error text of each run.
- **Idempotency (FR-17):** inserts are upserts on the unique key, so overlapping windows and re-runs never double count. Each run re-reads a sliding window (for example the last 7 days) to pick up late-arriving records.
- **Days (BR-4):** the importer converts each timestamp to a calendar day in `Asia/Singapore` and stores both the UTC timestamp and that day, so all visitors see the same days.
- **First run:** backfills up to 12 months where the source tool still holds the data.
- **Last updated (FR-18):** the finish time of the latest successful `import_run`.
- **Concurrency:** the importer writes in short transactions with WAL mode; the API opens the file read-only.

## Consequences
- Positive: private by construction; repeatable; the schema is one place for all tools.
- Negative or accepted trade-offs: if a source tool does not expose a stable record id, the adapter has to derive one (for example a hash of tool, timestamp and token counts), and two genuinely identical records could be merged; the Hermes agent becomes a runtime dependency for freshness; the database is a single file on one machine (see risks for backup).

## Related
Requirements: FR-12, FR-13, FR-15, FR-16, FR-17, FR-18, BR-1, BR-3, BR-4, BR-5, BR-7, BR-8. NFRs: NFR-3, NFR-5, NFR-7, NFR-10, NFR-11, NFR-12, NFR-13. Supersedes: none.
