# Architecture: AI Usage Activity Heatmap

Status: approved

Input: docs/requirements/requirements.md (Status: approved). Host profile: generated 2026-11-27 on the host. The system runs in a memory-limited container VM on the owner's machine shared with the owner's other workloads (including large local model loads); the project's budget is recorded as NFR-3, NFR-14, NFR-15, NFR-16 and NFR-17 — see Resource feasibility.

## Context and constraints
- The portfolio front end is a Next.js static export (`output: 'export'`, Tailwind, Heroicons) intended for Netlify. The home page is `frontend/src/app/page.tsx`, with a hero section followed by nothing else. The new section goes directly below the hero (FR-1).
- The backend is an Express 5 + TypeScript + `better-sqlite3` service in `backend/`, with `/health`, `/static-data`, `/entity` and `/chat`. It currently uses `cors()` with no origin limit and does not apply `helmet`. Its database path is computed relative to `__dirname`, which resolves differently under `src/` and `dist/`.
- The owner hosts the backend and database on their own machine (BR-7). Visitors reach it over the public internet.
- A local Hermes agent runs a daily cron job that triggers the import (owner's answer).
- Prompt content must never be stored, served or published (BR-1).
- Every day is cut in one fixed time zone: `Asia/Singapore` (owner's answer, BR-4).
- The first import backfills whatever history the tools still hold, up to 12 months (owner's answer). The owner says the logs go back only about 1 month, so the first heatmap will show about 1 month of data and the rest of the 12-month grid will be empty.
- The Hermes agent and Open WebUI keep their data inside their own Docker containers (owner's answer). See ADR-6 for how the importer reaches it.
- Heading, intro text and empty state follow the look and wording of GitHub's contribution graph (owner's answer); the exact text is left to the UX designer.
- Data up to one day old is acceptable (BR-8). There is one owner and no login (BR-2, BR-3).
- The first tools are opencode, the Hermes agent and Open WebUI. They mostly keep their logs in SQLite (owner's answer).
- The importer runs in Docker (owner's answer, ADR-6).
- The owner wants earlier periods (FR-21) and the tool name (FR-22) in the first release (owner's answer), so both are treated as in scope.
- There is no Cloudflare domain in the repo's own configuration; the owner confirmed on 2026-12-31 that the tunnel hostname exists on their host, and its values live only in the git-ignored env files.
- Team of one; keep the number of moving parts small.

## Non-functional requirements
| ID | Quality attribute | Target (number, unit, condition) | Related FR | How verified |
|---|---|---|---|---|
| NFR-1 | Performance (home page) | The section adds at most 30 KB gzip of client JavaScript to the home route, makes no request before first paint, and the home page Lighthouse performance score drops by at most 3 points against the same build without the section. | FR-1, FR-2 | Build size report; Lighthouse run before and after |
| NFR-2 | Performance (API) | `GET /activity` for 12 months returns at most 100 KB gzip, and p95 server time is at most 300 ms on the owner's machine with 12 months of data (about 365 days with 3 tools, 5 models and 6 task types). | FR-2, FR-20 | Supertest on generated data; timing script |
| NFR-3 | Freshness | After a successful daily run, the data shown is at most 24 hours old. A run covering 12 months finishes in at most 5 minutes, and a daily run in at most 1 minute. | FR-16, FR-18, BR-8 | Importer run on generated logs; `import_run` timings |
| NFR-4 | Graceful degradation | When the API is unreachable, times out (5 s) or returns an error, the page still renders all other sections, the activity section shows the cached copy with its last-updated date or an empty state within 6 s, and there are no uncaught errors in the console. | FR-18, FR-19 | Playwright with the API route blocked, with and without a cached copy |
| NFR-5 | Privacy | 0 columns, API fields or cached values hold prompt or response text. The database schema, the API response and the browser cache contain only dates, token counts, prompt counts, model names, task types and tool names. | BR-1, FR-12 | Schema test against an allow-list; API response test against an allow-list; importer test with fixture logs containing marker text that must not appear anywhere in the database or in a response |
| NFR-6 | Security (public surface) | Only `GET`/`OPTIONS` on `/activity` is reachable from the internet; every other path returns 404 at the tunnel; there is no write endpoint; CORS allows only the portfolio origin(s); at most 60 requests per minute per client address, then HTTP 429. | BR-2, BR-7 | Request tests through the tunnel hostname for other paths and methods; Supertest for CORS and rate limit |
| NFR-7 | Data integrity (idempotency) | Running the same import twice, or two overlapping imports, changes 0 rows and 0 totals the second time. | FR-17 | Jest test importing the same fixture twice and with overlapping windows |
| NFR-8 | Usability on phones | At a 360 px wide viewport there is no page-level horizontal scroll; the heatmap scrolls inside its own container, starts at the most recent week, and a tap on a day shows its details. Hover is never the only way to see details. | FR-5 | Playwright at 360 px and with touch emulation |
| NFR-9 | Accessibility | Meets WCAG 2.1 AA for the section: shading is never the only carrier of meaning (each day's values are available as text and as a table alternative, and the legend shows value ranges); cell colours have at least 3:1 contrast against the background; every control and every day is reachable and operable by keyboard; Lighthouse accessibility score is at least 90. | FR-2, FR-3, FR-5 | axe check in Playwright; Lighthouse; manual keyboard pass |
| NFR-10 | Maintainability | Adding a new AI tool needs one new adapter file and no schema change. Changing the task type list or rules is a config edit with no code change. Line coverage of the aggregation, classification and importer modules is at least 80%. | FR-13, FR-15 | Review of the change for a sample adapter; Jest coverage report |
| NFR-11 | Time zone correctness | 100% of test events around local midnight (23:59:59 and 00:00:00 in `Asia/Singapore`, including a UTC date that differs from the local date) land on the correct day. | BR-4 | Jest boundary tests |
| NFR-12 | Import reliability | A failed import leaves 0 partial rows (each run is atomic) and is recorded with status and error text in `import_run`. The next successful run recovers any days missed, up to 7 days back. The existing data keeps being served after a failed run. | FR-16, FR-19 | Test that injects a failure mid-run; test that a gap is filled by the next run |
| NFR-13 | Data durability | A copy of `activity.db` is made after each successful import and the last 7 copies are kept, outside the live data volume. Destination: a host directory outside the live volume, named by the owner on 2026-12-31, carried in the git-ignored env file (US-21). Reclassify runs never trigger the backup step (ADR-7). | FR-12 | Owner checks that the backup file exists and opens; documented restore step |
| NFR-14 | Import resource use | The importer's copy-and-read step uses at most 2 GB of temporary disk and finishes a daily run in at most 1 minute, measured against the real size of the three tool databases. Needs target if the databases turn out larger. | FR-16 | Run on copies of the real databases; record time and disk use |
| NFR-15 | Backup storage footprint | The destination holds at most 7 dated copies of `activity.db` at any time; estimated total below 200 MB at 12 months × 3 tools (estimate — follows the activity.db size, see Resource feasibility). | FR-12 | Owner lists the backup directory on the host: copy count ≤ 7 and total size, reported as counts and sizes only |
| NFR-16 | Reclassify correctness and budget | A reclassify run changes only `task_type` (a before/after deep-compare snapshot shows every other column unchanged on every row); rows whose source record no longer exists keep their stored `task_type` and are counted in a numeric skip signal; the run finishes in at most 5 minutes at 12-month fixture scale (same condition as NFR-3). | FR-13, FR-14 | Jest snapshot deep-compare and skip-signal tests; wall time and timing metadata of the 12-month fixture run |
| NFR-17 | Importer peak memory | During a 12-month backfill or reclassify run the importer container's peak resident memory is at most 512 MB (estimate — Node process with batched prepared-statement upserts; unmeasured). | FR-13, FR-16 | `docker stats` on the host during a full-window run |

Visual fit with GitHub's contribution graph and the existing site (requirements, quality expectations) has no measurable target here. It is for the UX designer to define in the UX files and tokens.

## Technology stack
| Concern | Choice | Decision |
|---|---|---|
| Front end | Existing Next.js static export, React, TypeScript, Tailwind. A client-side section component fetches at runtime. No charting library. | ADR-1, ADR-5 |
| API | Existing Express 5 + TypeScript backend, with one new read-only router `GET /activity` | ADR-1 |
| Storage | New SQLite file `activity.db`, separate from `portfolio.db`, accessed with the existing `better-sqlite3` | ADR-3 |
| Ingestion | Importer CLI in the backend package, one adapter per AI tool, triggered daily by the owner's Hermes agent cron job. First adapters: opencode, Hermes agent, Open WebUI (all mainly SQLite) | ADR-3 |
| Packaging and runtime | Docker: one image, an `api` service and an on-demand `importer` service, shared data volume, tool data mounted read-only into the importer only | ADR-6 |
| Task classification | Ordered rules over source metadata in a versioned config file | ADR-4 |
| Public access | Cloudflare Tunnel (`cloudflared`) with an ingress rule that forwards only `/activity` | ADR-2 |
| Offline behaviour | Browser `localStorage` copy of the last successful response, plus a notice | ADR-5 |
| Tests | Jest + Supertest (backend), Jest + Testing Library (front end), Playwright (end to end), already in the repo | no ADR |
| CI | Existing GitHub Actions workflow; no new job needed | no ADR |

## Architecture overview
### Components
| ID | Component | Where | Responsibility (one sentence) | Dependencies | Related requirements |
|---|---|---|---|---|---|
| CMP-1 | Tool adapters | Owner's machine, backend package | Read one tool's local logs or database, emit normalised usage events, and drop any prompt or response text before returning. | Tool databases (read-only copies) | FR-12, FR-15, BR-1, BR-3 |
| CMP-2 | Classifier | Backend package (config + module) | Map event metadata to one task type from the fixed list, falling back to "Uncategorised". | Task rules config | FR-13, FR-14, BR-6 |
| CMP-3 | Importer | Backend package (CLI) | Run the adapters over a window; convert timestamps to `Asia/Singapore` days; upsert events; write the run record; also hosts the backfill and the ADR-7 task_type-only reclassify commands. | CMP-1, CMP-2, CMP-4 | FR-13, FR-16, FR-17, FR-18 |
| CMP-4 | Activity database | `activity.db` on the owner's machine | Store `usage_event` and `import_run`; the only copy of the data. | — | FR-12, FR-17, BR-4 |
| CMP-5 | Activity API | Existing Express service | Serve the grouped dataset for a date range, read-only, with cache headers, rate limit and its own CORS policy. | CMP-4 (read-only) | FR-18, FR-20, BR-2 |
| CMP-6 | Tunnel | `cloudflared` on the owner's machine | Publish the API over HTTPS; forward only `/activity`. | CMP-5 | BR-2, NFR-6 |
| CMP-7 | Activity section | Front end, client component below the hero | Fetch, cache, aggregate, filter and render the heatmap, details, totals, streaks and splits. | CMP-5 via CMP-6 | FR-1…FR-11, FR-19 |
| CMP-8 | Browser cache | Visitor's `localStorage` | Hold the last successful payload for the offline fallback. | CMP-7 | FR-19 |

### Context and data flow
```mermaid
flowchart LR
    subgraph Owner["Owner's machine"]
        tools["AI tool logs"]
        agent["Hermes agent daily cron"]
        importer["Importer and adapters"]
        rules["Task type rules config"]
        db[("activity.db")]
        api["Express GET /activity"]
        tunnel["cloudflared"]
    end
    subgraph Edge["Public internet"]
        cf["Cloudflare edge"]
        site["Netlify static site"]
        visitor(["Visitor browser"])
    end
    agent -->|"runs"| importer
    importer -->|"reads"| tools
    importer -->|"uses"| rules
    importer -->|"upsert"| db
    api -->|"read-only"| db
    tunnel --> api
    cf --> tunnel
    visitor -->|"loads page"| site
    visitor -->|"GET /activity"| cf
```

### Request sequence
```mermaid
sequenceDiagram
    actor Visitor
    participant Page as Home page
    participant Cache as localStorage
    participant API as Activity API via tunnel
    participant DB as activity.db
    Visitor->>Page: open home page
    Page-->>Visitor: render hero and section placeholder
    Page->>API: GET /activity (5 s timeout)
    alt API reachable
        API->>DB: read grouped rows
        DB-->>API: rows
        API-->>Page: 200 JSON
        Page->>Cache: store payload
        Page-->>Visitor: heatmap, totals, last updated
    else unreachable or error
        Page->>Cache: read last payload
        alt copy exists
            Page-->>Visitor: heatmap, last updated, offline notice
        else no copy
            Page-->>Visitor: empty state message
        end
    end
```

### Import sequence
```mermaid
sequenceDiagram
    participant Agent as Hermes agent
    participant Imp as Importer
    participant Ad as Tool adapters
    participant Cls as Classifier
    participant DB as activity.db
    Agent->>Imp: run import (daily)
    Imp->>DB: insert import_run (started)
    loop each tool
        Imp->>Ad: read events since window start
        Ad-->>Imp: normalised events, no prompt text
        Imp->>Cls: task type for each event
        Cls-->>Imp: task type or Uncategorised
    end
    Imp->>DB: upsert events in one transaction
    Imp->>DB: update import_run (finished, counts)
    Imp-->>Agent: exit 0 and short summary
```

### First tools and what their logs offer
| Tool | Source | What was checked | Implication |
|---|---|---|---|
| opencode | SQLite file `opencode.db`; `session_message` rows of type assistant and user, `session_v2` per session | Table and field names only, on this machine's database. Assistant messages carry model, timestamps, tokens and cost. User messages carry the agent and model in metadata. Sessions carry directory, agent, model and token totals. | Use message-level rows, not session totals, so a session that crosses midnight is split across the right days (6 of 275 local sessions did). Prompt count = user messages. Rules can use the agent name and project directory as metadata. The user and assistant `text` fields hold prompt content and must be dropped inside the adapter. |
| Hermes agent | SQLite inside the Hermes agent's Docker container (owner's answer); not on this machine, so not inspected | Not checked | Needs a log format check before its adapter is designed. Access depends on whether the data is on a volume (ADR-6). |
| Open WebUI | SQLite inside the Open WebUI Docker container (owner's answer); not on this machine, so not inspected | Not checked | Needs a log format check, in particular whether token counts are recorded at all. Access depends on whether the data is on a volume (ADR-6). |

Only opencode was inspected, and only its structure. The other two are assumptions until their files are checked, so the task type list (BR-6) stays provisional.

### Data model (logical)
```mermaid
erDiagram
    USAGE_EVENT {
        int id PK
        string tool
        string source_id
        string occurred_at_utc
        string day_local
        int input_tokens
        int output_tokens
        int prompt_count
        string model
        string task_type
    }
    IMPORT_RUN {
        int id PK
        string started_at
        string finished_at
        string status
        int events_seen
        int events_written
        string error
    }
```
`usage_event` has a unique key on (`tool`, `source_id`). `day_local` is the `Asia/Singapore` calendar day. `import_run.status` is one of running, success, failed. The table deliberately holds **no classifier-input column**: metadata is classifier input only, never stored (NFR-5's structural guarantee — an adapter bug cannot persist prompt text). A reclassify run therefore re-derives `task_type` by re-reading the tools' logs through the adapters and the rule engine and updating `task_type` only (ADR-7) — not from stored metadata. The detailed schema, API response shape and component design belong to the tech lead.

## Deployment and environment
- **Front end:** the existing static export on Netlify. The build needs `NEXT_PUBLIC_API_URL` set to the public tunnel hostname. The current `.env.example` value `http://localhost:8080` is for development only.
- **Owner's machine:** runs Docker with two containers from one image, plus `cloudflared` and the Hermes cron job (ADR-6). Everything should start at boot, so a restart does not silently stop the feed.
- **Containers (ADR-6):** a long-running `api` container serves `GET /activity`. A short-lived `importer` container is run once a day. Both share a data volume holding `activity.db`. Only the importer sees the tool data, mounted read-only. The importer copies each tool's SQLite file (with its WAL file) and reads the copy, so it never interferes with the running tool.
- **Configuration:** `ACTIVITY_DB_PATH`, `CORS_ORIGINS`, the time zone, and the tool data paths come from environment variables. The current `portfolio.db` path logic is not reused, because it resolves differently from `src/` and `dist/`.
- **Daily job:** the Hermes agent runs a wrapper script that runs only the importer container, once a day shortly after midnight `Asia/Singapore`, so the previous day is complete. The agent gets only the exit code and a one-line summary, never log content. The agent does not receive general Docker access.
- **Backfill and reclassify (ADR-7):** both are explicit, on-demand importer container runs by the owner, outside the scheduled import window (the US-15 spec extends the US-14 runbook section with this operator-timing note), so a reclassify never interleaves with the daily import. Reclassify updates `task_type` only and never triggers the backup step (NFR-13, ADR-7).
- **Tunnel hostname:** the owner confirmed on 2026-12-31 that the tunnel hostname exists; the value lives only in the git-ignored host-specific env files (US-16's config spec wires it). Production front-end builds take it as a build-time variable; development uses the local API.
- **Allowed origins:** configuration (`CORS_ORIGINS`), supplied per environment through host-specific, git-ignored env profiles (US-16's dual-profile rule) so internal verification and the production flip coexist: every origin the portfolio is served from — the Netlify URL, and the custom domain if one is used. A wrong or missing origin hides the section in production only.
- **CI:** no deployment changes. Tests use generated fixtures, never real logs.
- **Environments:** development uses generated sample data and the local API; production uses the tunnel hostname.

### Deployment diagram
```mermaid
flowchart TB
    subgraph Host["Owner's machine (single host)"]
        subgraph VM["Container VM (shared with the owner's other workloads)"]
            subgraph Img["One image (ADR-6)"]
                API["api container — GET /activity"]
                IMP["importer container — on-demand import, backfill, reclassify (ADR-7)"]
            end
            VOL[("activity-data volume: activity.db + WAL")]
            TOOLS[("tools' data volumes, mounted read-only into the importer only")]
        end
        BK[("backup host directory, outside the live volume (NFR-13, NFR-15)")]
        CF["cloudflared tunnel daemon"]
        AGENT["owner's agent (daily trigger, wrapper script only)"]
    end
    NET["Netlify: static portfolio site"]
    VIS(["Visitor browser"])
    AGENT -->|"runs daily"| IMP
    TOOLS -->|"copy-and-read"| IMP
    IMP -->|"upsert / task_type-only update (ADR-7)"| VOL
    IMP -->|"online-backup copy after each successful import"| BK
    API -->|"read-only"| VOL
    CF -->|"only /activity"| API
    VIS -->|"loads page"| NET
    VIS -->|"GET /activity over the tunnel"| CF
```

## Security and privacy
- **Data handled:** counts, dates, model names, task type names and tool names only (BR-1). The source logs may hold prompt text. Adapters read them on the owner's machine and discard the text inside the adapter. Nothing derived from prompt text is stored, so the importer, the database, the API and the browser cache never hold it (NFR-5).
- **Trust boundaries:** (1) tool logs to importer, local only; (2) database to API, read-only handle; (3) API to internet, through the tunnel with a path allowlist, a CORS allowlist and a rate limit (ADR-2, NFR-6).
- **No write path from the internet:** there is no ingest endpoint. The API opens the database read-only.
- **Model names and project names:** model names are shown (BR-5). Classification rules may use project or workspace names as input, but only the resulting task type is stored. Raw project names are not stored or exposed.
- **Secrets:** the tunnel credentials file stays on the owner's machine and out of the repo. No API keys are needed for this feature. The `.env*` rules in the repo already apply.
- **Retention:** event rows are kept indefinitely, because the dataset is small and holds no sensitive content. Importer error text must not echo source content.
- **Public availability:** the endpoint is deliberately public (BR-2), so anyone can read the totals. This is accepted by the requirements.
- **Existing endpoints:** `/chat`, `/entity`, `/static-data` and `/health` stay reachable only on the local network, as the tunnel forwards nothing else. If the owner later wants chat public, it needs its own hardening: the existing `cors()` is open and the per-IP limiter would see the proxy address.

## Resource feasibility
Budget basis: the host profile (generated 2026-11-27) shows a single owner machine running this system inside a memory-limited container VM shared with the owner's other workloads, including large local model loads. The owner's 2026-12-31 answers keep the NFR-3/NFR-14 numbers and cap the new footprints (NFR-15, NFR-17). There is no LLM runtime in this system, so the memory figures below do not vary with context length or quantization; they depend only on the row-count assumption stated in each basis. Every unmeasured figure is an estimate with its verification method named.

| Component or technology | Expected footprint | Basis | Budget | Headroom |
|---|---|---|---|---|
| api container (Express + better-sqlite3, read-only) | < 200 MB resident | Estimate: Node + Express serving cached prepared queries over a small dataset; verify with `docker stats` | slice of the container VM | ample |
| importer container — daily run | < 300 MB resident, ≤ 1 min wall | Estimate over a day × 3 tools; NFR-3's daily budget; verify `docker stats` | NFR-3, NFR-17 | ample |
| importer container — 12-month backfill or reclassify (ADR-7) | ≤ 512 MB peak RSS, ≤ 5 min wall | Estimate: batched prepared-statement upserts over ~110,000 rows (assumption: ~100 events/day/tool average × 365 days × 3 tools); unmeasured | NFR-3 (5 min), NFR-17 (512 MB) | may fall below 20 % while large local model loads are resident — see the MUST risk in Risks |
| activity.db + indexes | < 20 MB at 12 months × 3 tools | Estimate: ~110,000 rows × ~150 B + two indexes; unmeasured; verify: file size on the host | grows with months, no cap needed (retention: indefinite) | ample |
| Backup copies (NFR-15) | < 200 MB total (7 × activity.db) | Estimate: follows activity.db size; verify: `du` of the backup directory | host directory outside the volume | ample |
| Copy-and-read temp disk (NFR-14) | Needs target — depends on the real tool database sizes | Not measured as of 2026-12-31; the profile predates any measurement | 2 GB (interim) | unknown until measured |

**NFR-14 measurement recipe (owner runs on the host):** for each tool's live database, take a copy with its `-wal` (and `-shm` if present) sidecars, then record (1) each copy's file size, (2) `SELECT COUNT(*)` over the event/message table the adapter reads, and (3) the wall time of the importer's copy-and-read step against the copies. Report sizes, counts and timings only. Feed the figures back; set NFR-14's target to the observed temp-disk peak rounded up to the next gigabyte (or confirm 2 GB).

## Requirements coverage
| Requirement ID | Addressed by (NFR, component or ADR) | Notes |
|---|---|---|
| FR-1 | Activity section component; NFR-1 | Placed below the hero in `page.tsx` |
| FR-2 | Activity section; ADR-5; NFR-1, NFR-9 | One cell per day, five shading levels |
| FR-3 | ADR-5 | The API omits empty days; the client draws empty cells |
| FR-4 | ADR-5 | Client-side measure switch, no extra request |
| FR-5 | Activity section; NFR-8, NFR-9 | Tap, hover and keyboard |
| FR-6 | ADR-5 | Totals computed in the client from the loaded range and filters |
| FR-7 | ADR-5; NFR-11 | Streaks measured against the dataset's as-of date |
| FR-8 | ADR-5 | Split by model name |
| FR-9 | ADR-4, ADR-5 | Split by task type |
| FR-10 | ADR-5 | Single-model filter, client-side |
| FR-11 | ADR-5 | Single-task-type filter, client-side |
| FR-12 | ADR-3; NFR-5 | `usage_event` table |
| FR-13 | ADR-4; ADR-7 | Fixed list in config; history re-labelled by reclassify (bounded re-import, task_type only) |
| FR-14 | ADR-4; ADR-7 | "Uncategorised" is always in the list; rows with no rule match keep it honestly |
| FR-15 | ADR-3; NFR-10 | One adapter per tool, one schema |
| FR-16 | ADR-3; NFR-3, NFR-12 | Hermes agent runs the importer daily |
| FR-17 | ADR-3; NFR-7 | Unique key and upsert, sliding window |
| FR-18 | ADR-1, ADR-3, ADR-5 | Latest successful `import_run` finish time, sent in the API metadata |
| FR-19 | ADR-5; NFR-4, NFR-12 | Browser copy plus notice; failed runs leave the old data in place |
| FR-20 | ADR-1 | Default range is the latest 12 months |
| FR-21 | ADR-1, ADR-5 | The API accepts a range parameter. The owner wants this in the first release; the client needs a period choice, and each period is a separate request that is cached under its own key. |
| FR-22 | ADR-3, ADR-5 | The tool name is stored and served. The owner wants this in the first release, so the section also needs a tool breakdown or filter. |
| BR-1 | ADR-3, ADR-4; NFR-5 | Text dropped inside adapters |
| BR-2 | ADR-2; NFR-6 | Public read-only endpoint, no login |
| BR-3 | ADR-3 | Only the owner's tools are read |
| BR-4 | ADR-3; NFR-11 | `Asia/Singapore` day computed at import |
| BR-5 | ADR-3 | Any model name is stored and shown |
| BR-6 | ADR-4 | List is config, so it can change after log inspection |
| BR-7 | ADR-2, ADR-3 | Local backend, tunnel and agent-run importer |
| BR-8 | NFR-3 | Daily cadence |
| Quality: degrade gracefully | ADR-5; NFR-4 | |
| Quality: phones | NFR-8 | |
| Quality: look like GitHub and fit the site | no architectural impact | For the UX designer |
| Quality: home page not slower | ADR-5; NFR-1 | Fetch after render, no chart library |
| Quality: prompt content never leaves the machine | ADR-3; NFR-5 | |
| Quality: not colour alone | ADR-5; NFR-9 | |
| Quality: consistent representation across tools | ADR-3; NFR-10 | Normalised event interface |

## Requirement feedback
| Requirement ID | Problem found | Suggested fix |
|---|---|---|
| FR-7 | Reads "the visitor's current streak", but streaks describe the owner's activity, not the visitor's. | Reword to "the owner's current streak and longest streak". |
| FR-6, FR-7, FR-20 | "The period being viewed" is not defined, and it is unclear whether the streak follows the filters (model, task type). | State that the period is the displayed 12 months (or the chosen earlier period), and whether streaks respect the filters. This design assumes filters apply to the totals and splits, and the streaks follow the filters too; please confirm. |
| FR-16 | The "daily" trigger is the owner's Hermes agent, per the owner's answer and BR-7, but the requirement does not name it. | Optional: note in BR-7 that the agent only triggers the importer. |
| BR-6, FR-13 | The final task type list is not known until the logs are inspected. | Treat as an open decision for the owner; the design keeps the list in config (ADR-4). |
| Open question: before any data exists | The empty-state behaviour is unspecified. | Decide the empty-state text with the UX designer. |
| Open question: backfill | The owner answered: backfill up to 12 months, but the logs only go back about 1 month. | Record both in the requirements; consider whether the default 12-month view (FR-20) is right at launch, or whether the first view should be shorter. |
| Open question: time zone | The owner answered `Asia/Singapore`. | Record it in BR-4. |
| FR-21, FR-22 | The owner now wants both in the first release, but they are listed as Could. | Raise both to Should or Must. |
| Open question: first tools | The owner named opencode, the Hermes agent and Open WebUI. | Record them in scope. |
| FR-16, BR-7 | The importer runs in Docker, and the agent triggers a container. | Note this in BR-7. |
| US-15 story (product doc) — FR-13/FR-14 mechanics | The merged US-15 story's reclassify ACs assume a stored classifier-metadata column (`usage_event.metadata_json`) that does not exist and that the merged schema allow-list test forbids (it is NFR-5's structural no-prompt-text guarantee). AC-3/AC-7 as written are untestable. | Resolved architecturally by ADR-7: reclassify = bounded re-import through the adapters and the rule engine, updating `task_type` only, with a numeric skip signal for rows whose source is gone. The product owner should amend US-15's AC-3/AC-7 and Notes ("no re-read of the tools' databases" → task_type-only re-import). FR-13/FR-14 themselves need no change. |

## Risks
- **Tool logs lack tokens, models or task context.** Some figures may be missing or approximate, and many days may fall under "Uncategorised". Mitigation: look at each tool's real log format first, and keep the classifier as config.
- **Source logs hold prompt text.** An adapter bug could store it. Mitigation: NFR-5 allow-list tests with marker text, and a schema with no free-text column other than the error message.
- **Public exposure of the owner's machine.** Mitigation: ADR-2 (tunnel, path allowlist, CORS allowlist, read-only database, rate limit).
- **Machine, tunnel or agent is down.** Visitors see an old date or the browser copy. A first-time visitor during downtime sees an empty state. Mitigation: ADR-5, NFR-4, services start at boot.
- **Silent import failure.** A broken cron job leaves a stale "last updated" date that only shows after a day or more. Mitigation: `import_run` records each run. The owner has not yet said how they want to be told (see Open questions).
- **Single copy of the data on one machine.** Serving the last known data after a failed import (NFR-12) protects against a bad run, not against a lost disk or a corrupted file. Mitigation: NFR-13 backup.
- **Agent with Docker access.** The Hermes agent has to start a container, which on most hosts is close to root access. Mitigation: ADR-6 wrapper script that runs only the importer.
- **Reading live tool databases.** Copying a SQLite file while its tool writes to it can capture an inconsistent state. Mitigation: copy the database with its WAL file, or use SQLite's backup API; the next daily run re-reads the window and fixes any gap (NFR-7, NFR-12).
- **Open WebUI and Hermes logs are unchecked, and live inside other containers.** Token counts may be missing for one or both, and the importer may not be able to reach the files without a volume change or Docker socket access. Mitigation: run `docker inspect` on both containers to find their data mounts, then inspect the database structure before designing those adapters (ADR-6).
- **No production hostname yet.** Closed 2026-12-31: the owner confirmed the tunnel hostname exists; the section goes live when US-16's env-only wiring lands and the production build is cut with it.
- **Tool log formats change.** An adapter breaks. Mitigation: one adapter per tool, with fixture tests and visible error text in `import_run`.
- **Duplicate or merged records** where a tool has no stable record id. Mitigation: derive the id in the adapter and document the limit (ADR-3).
- **Cross-origin and build-time URL.** A wrong `NEXT_PUBLIC_API_URL` or CORS origin hides the section in production only. Mitigation: a production-like Playwright check against the tunnel hostname.
- **Sparse early data.** The tools' logs only go back about 1 month, so about 11 of the 12 months will be empty at launch and the heatmap will look sparse. Mitigation: the backfill gets the 1 month that exists; the empty state and intro text (UX designer) should make clear that tracking started recently; the grid fills as time passes.
- **Third-party dependency.** Cloudflare outages or terms changes affect reach. Accepted; a different tunnel can replace it without changing the app.
- **Reclassify needs tool history that may have aged out (ADR-7).** A stored row whose source record is no longer in the tool's logs cannot be re-labelled. Mitigation: the numeric skip signal makes the count visible, the row keeps its stored `task_type`, and NFR-13's backups are the pre-change safety net; run reclassify while the tools' retention still covers the window you care about.
- **Reclassify writes while the api serves.** A reclassify run is a writer, like the import. Mitigation: the merged single-writer Unit of Work, and operator timing — run it outside the daily import window (the US-15 spec extends the US-14 runbook section with this note); reclassify never triggers the backup step.
- **MUST — importer headroom is unverified under concurrent workloads.** The container VM is shared with the owner's other workloads, including large local model loads; with those resident, the 12-month backfill/reclassify run (≤ 512 MB, estimated) may have below ~20 % memory headroom. Before the first full-window run, check `docker stats` on the host; if headroom is tight, run the backfill/reclassify while the models are unloaded, or split the window into quarterly runs (the twice-run invariance is already pinned by NFR-7). Confirm by reporting the observed peak; tighten NFR-17 if it is far below 512 MB.

## Open questions
- Are the Hermes agent and Open WebUI data directories mounted as Docker volumes or bind mounts, or do they sit in the containers' own writable layer? (Check with `docker inspect <container>` and look at `Mounts`.) This decides whether the importer can mount them read-only or needs Docker socket access (ADR-6).
- Do the Hermes agent and Open WebUI databases record tokens, model names and enough metadata to tell task types apart? This decides their adapters and the final task type list.
- Which origins go on the CORS allowlist? To find out: open the deployed portfolio and copy the address in the browser bar, without the path (for example `https://<site>.netlify.app`). If a custom domain is used, add it too. Local development (`http://localhost:3000`) can be added for testing only.
- How should the owner learn that the daily import failed? Suggested default: the wrapper script exits non-zero and the Hermes agent, which already runs the schedule, reports the failure to the owner in whatever channel it uses. Please confirm or pick another.
- Backup (NFR-13): closed 2026-12-31 — the owner settled the destination as a host directory outside the live volume, carried in the git-ignored env file; NFR-15 sizes the footprint and US-21 implements the copies and the documented restore step.
- US-15 story amendment (ADR-7): the product owner to amend US-15's AC-3/AC-7 and Notes to the task_type-only bounded-re-import semantics (see Requirement feedback) before the story's implementation resumes.
- NFR-14 figure: owed by the owner's run of the measurement recipe in Resource feasibility; the 2 GB interim stays until the observed peak is reported.
- Exact heading, intro text and empty-state wording: the owner asked to benchmark against GitHub's contribution graph, so the UX designer should propose text in that style (for example a short title, a one-line intro, a legend, and a plain note when no data exists). The owner approves the wording.

## Change log
| Change | Reason |
|---|---|
| Initial version | Created from the approved requirements and the architecture interview (public data path, exposure, offline behaviour, ingestion, task classification, time zone and backfill) |
| Recorded that tool data is inside other containers, logs go back about 1 month, and the heading and empty state follow GitHub's graph | Owner's answers to the open questions |
| Added ADR-6, NFR-14, the first tools table, Docker deployment, and updated risks, feedback and open questions | Owner's answers: first tools are opencode, Hermes agent and Open WebUI; importer runs in Docker; no Cloudflare domain yet; FR-21 and FR-22 in the first release; backup question raised |
| Added ADR-7 (reclassify by bounded re-import), NFR-15/NFR-16/NFR-17, the Resource feasibility section (host profile 2026-11-27), the CMP-id Components table and the deployment diagram; recorded ADR-7 on FR-13/FR-14 coverage; added the US-15 story feedback and the reclassify/headroom risks; closed the NFR-13 destination and tunnel-hostname lines against the owner's 2026-12-31 confirmations | US-15 spec-gate finding: ADR-4's reclassify command had no stored source for classifier inputs (verified against merged schema, types and the allow-list test); owner interview 2026-12-31 — decide as bounded re-import, keep resource budgets, NFR-14 measurement recipe pending |
