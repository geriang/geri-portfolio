# Spec: US-1 — Inspect Hermes agent and Open WebUI logs

Status: draft

## Goal

US-1: Document the real log formats of the Hermes agent and Open WebUI in a findings file, so that the US-17/US-18 adapters and the final BR-6 task type list can be planned without guessing.

## Design

none — the story's "Design needed" field is **no**: the deliverable is a findings document that feeds the US-17/US-18 designs, not a component to build. No new component, interface, data model or pattern is introduced by this spec, so no design file is written.

## Critical environment constraint (shapes everything below)

The subject data — the Hermes agent and Open WebUI Docker containers and their SQLite databases — lives on the **owner's machine**, which is **not reachable from this container** (see story Notes and sprint-1 Risks). Therefore:

- AC-1 and AC-2 are **Manual (user)** checks performed by the owner on their machine, as the story states; parts of AC-3 and AC-5 depend on that owner-supplied evidence.
- The implementer works only inside this container and therefore **must not invent, guess or "plausibly fill in" any finding** about the tools' storage. Every field that only the owner can fill is written as an explicit placeholder in the fixed format:

  ```
  PENDING — owner to run: <exact command>
  ```

  e.g. `PENDING — owner to run: docker inspect <hermes-agent-container-name>`. Container names and database paths are **not recorded in any repository document**, so they stay as angle-bracket placeholders for the owner to substitute.
- Everything that **can** be filled is filled **only by transcribing, with a citation, from the repository documents** — `docs/requirements/requirements.md` (FR-13, FR-14, BR-1, BR-6) and `docs/architecture/architecture.md` + `docs/architecture/adr/ADR-4-*.md` + `docs/architecture/adr/ADR-6-*.md` (open questions on tool log mounts and token/model availability, first-tools table). No other source is permitted.

## Scope

- Create exactly **one new file**: `docs/product/findings/us-1-tool-log-inspection.md` (the PO-owned findings area named in the story Notes), on branch `agent/us-1-tool-log-inspection`.
- Nothing else: no code, no config, no test files, no adapter, no changes to any existing file.

## Out of scope

- Writing or designing any adapter code (US-17 Hermes agent, US-18 Open WebUI) — story Out of scope.
- Changing the Hermes agent or Open WebUI containers, or moving their data to volumes (owner action, executed later).
- The opencode adapter (US-3). opencode's structure is already inspected and documented in `docs/architecture/architecture.md` ("First tools and what their logs offer"); the findings file may **transcribe** that documentation (with citation) as a baseline, but performs no new inspection of opencode.
- Any committed sample data file, fixture, or paste of query output containing values (see Privacy).

## Acceptance criteria

Copied verbatim from `docs/product/stories/US-1-tool-log-inspection.md`:

- AC-1: Given the Hermes agent and Open WebUI containers on the owner's machine, when `docker inspect` is run on each, then the findings file records each container's `Mounts` and states per tool whether the data sits on a named volume/bind mount or in the container's writable layer. (Manual (user): run `docker inspect <container>` on the owner's machine and check the Mounts section is reflected in the findings file.)
- AC-2: Given each tool's database, when its schema is read, then the findings file records, per tool, table and field names and whether timestamps, input/output token counts, model names and task-distinguishing metadata are present, with an explicit "not recorded" where absent. (Manual (user): open each database with `sqlite3 <file> .schema` and check the findings match.)
- AC-3: Given the metadata found, when the findings are written, then the file proposes a final task type list per BR-6 (from the candidate list plus "Uncategorised"), stating which candidate types each tool's metadata can support. (Verified by: review of the findings file against BR-6 and AC-2 evidence.)
- AC-4: Given the findings file and any committed sample, when the repository is searched, then no prompt or response text, personal data or real user content from the tool logs appears in any committed file — structure only. (Verified by: `git grep -I` over the new files for any copied free-text values; review of the commit diff.)
- AC-5: Given the findings file exists at `docs/product/findings/us-1-tool-log-inspection.md`, when US-17/US-18 are scheduled, then it states per tool whether an adapter is feasible now, feasible with a volume change, or blocked, and names the access route (read-only volume mount vs Docker socket) per ADR-6. (Verified by: review of the file's conclusion table.)

## Required structure of the findings file

The implementer writes the file to this skeleton **exactly**. All `PENDING` markers are preserved verbatim; filling them is the owner's later action, not the implementer's.

1. **Header** — title `US-1 findings: Hermes agent and Open WebUI log inspection`; a prominent banner line:
   `INCOMPLETE — PENDING owner input: the container and database findings below were not inspected from the development container (the tools live on the owner's machine). Do not treat PENDING rows as findings.`
   Followed by a **Traceability** block citing: story `docs/product/stories/US-1-tool-log-inspection.md`; FR-13, FR-14, BR-1, BR-6 (`docs/requirements/requirements.md`); ADR-4, ADR-6 (`docs/architecture/adr/`, noting ADR-6 Status: proposed); architecture open questions on tool-log mounts and token/model availability (`docs/architecture/architecture.md`, Open questions section).
2. **Provenance and citation rule** — one short section stating: transcribed statements carry an inline citation of the repository document they came from; PENDING rows carry the exact owner command; no value, prompt or response text may ever be pasted (structure only, per AC-4 / NFR-5 / BR-1).
3. **Per-tool sections** — one identical section for **Hermes agent** and **Open WebUI**, each containing:
   - **3a. Container mount findings (AC-1)** — a table with one row per mount, columns `Name | Type | Source | Destination`, every cell `PENDING — owner to run: docker inspect <container-name>`, plus a `Mount type conclusion` row (`named volume / bind mount / container writable layer`) marked `PENDING — owner to run: docker inspect <container-name>, inspect the Mounts section`.
   - **3b. Database schema findings (AC-2)** — a `Schema inventory` table (`Table | Field names`) all `PENDING — owner to run: sqlite3 <database-file> .schema`, and an **availability table** with one row per concept — `timestamps`, `input token counts`, `output token counts`, `model names`, `task-distinguishing metadata` — and columns `Present? (yes / not recorded) | Field names | Notes`, every cell `PENDING — owner to run: sqlite3 <database-file> .schema` (the "not recorded" literal is chosen by the **owner** when absent, never pre-filled by the implementer).
   - **3c. BR-6 candidate support (AC-3)** — the BR-6 candidate list from `docs/requirements/requirements.md` (BR-6) as one row per type — Coding/implementation, Debugging/fixing, Planning/design, Research/questions, Writing/documentation, Review/testing — with **Uncategorised always as the final row** (FR-14, ADR-4: always in the list), and columns `Can this tool's metadata support this type?` = `PENDING (AC-2)` for the six candidates / `yes — always in the list (FR-14)` for Uncategorised, and `Supporting metadata fields` = `PENDING — requires AC-2 evidence`.
   - **3d. Adapter feasibility conclusion (AC-5)** — a per-tool conclusion table with rows `Feasibility (feasible now / feasible with a volume change / blocked)` and `Access route (read-only volume mount per ADR-6 option 1 / Docker socket docker cp per ADR-6 option 2 / none)`, each `PENDING — decided once AC-1 and AC-2 are filled; ADR-6 prefers the shared read-only volume mount and treats Docker socket access as the fallback behind a narrow wrapper script`.
4. **Architecture open questions answered** — the two open questions from `docs/architecture/architecture.md` (Open questions: are the Hermes/Open WebUI data directories volumes/bind mounts or in the writable layer; do the databases record tokens, models and task metadata) restated with an `Answer:` row each, marked PENDING with the owner command from 3a/3b.
5. **opencode baseline (transcribed, no new inspection)** — a section reproducing, **with citation**, the opencode row of the "First tools and what their logs offer" table in `docs/architecture/architecture.md` (source, what was checked, implications), and a BR-6 support table in the same layout as 3c whose Hermes/Open WebUI columns stay PENDING; the opencode column is filled **only** from the architecture's documented statements (e.g. assistant rows carry model, timestamps, tokens, cost; rules may use agent name and project directory), each cell carrying its citation.
6. **Proposed final BR-6 task type list (AC-3)** — a table: `Candidate type | Supported by opencode (per architecture) | Supported by Hermes agent | Supported by Open WebUI | Propose keep / drop` — Hermes and Open WebUI columns and all Propose cells `PENDING (AC-2)`; a footer stating the final list stays provisional until the owner fills the PENDING cells, mirroring the BR-6 feedback row in `docs/architecture/architecture.md` (Requirement feedback).
7. **Privacy statement (AC-4)** — restates that the file records structure only (table names, field names, presence flags, mount metadata), and that no sample files with values are committed. Note for the owner: mount `Source` paths may embed the owner's account name — the owner should redact it (e.g. `/home/<owner>/...`) when filling 3a.

## Files likely touched

- `docs/product/findings/us-1-tool-log-inspection.md` — **created** (the only file).
- Read-only inputs (never edited): `docs/product/stories/US-1-tool-log-inspection.md`, `docs/product/sprints/sprint-1.md`, `docs/requirements/requirements.md`, `docs/architecture/architecture.md`, `docs/architecture/adr/ADR-3-usage-ingestion-and-storage.md`, `docs/architecture/adr/ADR-4-task-classification-by-metadata-rules.md`, `docs/architecture/adr/ADR-6-docker-deployment-of-api-and-importer.md`.

## Tasks

Ordered checklist. The implementer creates the branch first and never fills any PENDING cell.

1. [ ] Start from latest main and create the branch: `git switch main && git pull --ff-only && git fetch --prune && git switch -c agent/us-1-tool-log-inspection`. **Verify:** `git branch --show-current` prints `agent/us-1-tool-log-inspection`. (Serves: Branch name.)
2. [ ] Read the read-only inputs listed above and note, for each findings section, the exact document and section to cite. **Verify:** every transcribed section you plan to write has a citation you located by opening the file. (Serves: AC-4 provenance, AC-3.)
3. [ ] Create `docs/product/findings/us-1-tool-log-inspection.md` with the header (banner + traceability block) per Required structure §1–2. **Verify:** `ls docs/product/findings/us-1-tool-log-inspection.md` succeeds and the file's first lines contain the `INCOMPLETE — PENDING owner input` banner. (Serves: AC-5 path precondition.)
4. [ ] Write the Hermes agent section (§3a–3d): Mounts table, schema inventory, availability table (timestamps / input tokens / output tokens / model names / task-distinguishing metadata), BR-6 candidate table (six candidates + Uncategorised last) and conclusion table (feasibility + access route per ADR-6) — all PENDING cells in the exact `PENDING — owner to run: <command>` format. **Verify:** section contains ≥1 `docker inspect` command and ≥1 `sqlite3 ... .schema` command; no cell states an uninspected fact. (Serves: AC-1, AC-2, AC-3, AC-5.)
5. [ ] Write the Open WebUI section (§3a–3d) in the identical layout. **Verify:** same checks as task 4. (Serves: AC-1, AC-2, AC-3, AC-5.)
6. [ ] Write the open-questions-answered section (§4) and the transcribed opencode baseline + BR-6 support tables (§5), each transcribed statement carrying a citation to the repository document it came from. **Verify:** `git grep -n "docs/" docs/product/findings/` shows a citation in every transcribed row; no uncited factual claim exists. (Serves: AC-3, AC-4 provenance.)
7. [ ] Write the proposed BR-6 list table (§6) and the privacy statement (§7). **Verify:** table has the six BR-6 candidates plus `Uncategorised` as the last row; the privacy statement forbids committed samples with values. (Serves: AC-3, AC-4.)
8. [ ] Run the pre-commit verification checklist (see How to verify) and fix anything it flags. **Verify:** all checklist items pass. (Serves: AC-4, AC-5.)
9. [ ] Commit only this one file (`git add docs/product/findings/us-1-tool-log-inspection.md`; message e.g. `docs(US-1): add Hermes agent and Open WebUI log-inspection findings skeleton`) and push with `git push -u origin HEAD`. **Verify:** `git diff origin/main...HEAD --name-only` lists exactly `docs/product/findings/us-1-tool-log-inspection.md`. (Serves: AC-4 — single intended file.)
10. [x] Open the PR against main (per environment AGENTS.md: `gh pr create --base main --head agent/us-1-tool-log-inspection --title "US-1: tool log inspection findings (skeleton)" --body-file <file>`), stating in the body that AC-1–AC-3 remain Manual (user) owner items and listing the exact owner commands. **Verify:** `gh pr view` shows one changed file. (Serves: delivery.)

## How to verify

**Implementer checklist (run in this container before committing):**

1. Exact path: `test -f docs/product/findings/us-1-tool-log-inspection.md` passes. (AC-5 precondition.)
2. AC coverage: the file contains a section for each of AC-1 (Mounts table, per tool), AC-2 (schema inventory + availability table, per tool), AC-3 (per-tool BR-6 table + proposed final list), AC-4 (privacy statement) and AC-5 (conclusion table, per tool) — check by grepping the section headings.
3. Privacy (AC-4): `git grep -I -nE '(prompt|response|message|content)["'\'']?\s*[:=]' docs/product/findings/` returns nothing resembling copied free-text values or query output; the diff review shows no sample/data file added anywhere (`git diff origin/main...HEAD --name-only` → the one findings file); no `.db`, `.sqlite`, export or dump file is added.
4. Placeholder discipline: every `PENDING` occurrence is followed by `— owner to run:` plus a concrete command (grep each PENDING line); no uninspected fact appears where a PENDING belongs.
5. Citation discipline: every transcribed (non-PENDING) factual row cites a repository document.
6. Uncategorised is the last BR-6 row and is marked always-included (FR-14).

**Acceptance table:**

| AC | Verified by | Where |
|---|---|---|
| AC-1 | **Manual (user)** — owner runs `docker inspect <container>` for both containers and checks the Mounts tables | Owner's machine |
| AC-2 | **Manual (user)** — owner runs `sqlite3 <file> .schema` on each tool's database and checks the schema inventory and availability tables | Owner's machine |
| AC-3 | **Manual (user)** after AC-2 evidence exists — review of the BR-6 tables against BR-6 and AC-2 evidence | Owner's machine / PR review |
| AC-4 | Implementer checklist items 3 (automated grep + diff review); re-checked by PR review | This container / CI |
| AC-5 | Review of the conclusion tables (skeleton verifiable now: tables exist, per tool, with the two ADR-6 routes named; final verdicts PENDING) | PR review |

**Owner-side (open manual item until done):** on their own machine the owner runs `docker inspect` on the two containers and `sqlite3 <database-file> .schema` on each tool's database, and fills every `PENDING` section in the findings file — substituting the real container names and database paths for the angle-bracket placeholders. **The PR may be opened with the PENDING skeleton**; these remain Manual (user) items that the sprint-1 exit condition requires the review to confirm the owner has performed. Until then, no adapter-feasibility claim in the file is authoritative.

## Test plan

No automated tests apply: the deliverable is a markdown findings document, not code — there is nothing to compile, run or unit-test, and the story's "Design needed" is no. Verification is the implementer checklist above (path, AC-section, privacy grep, diff review) plus the Manual (user) owner checks. The NFR-5 allow-list/marker test belongs to US-2's schema work and is out of scope here.

## Assumptions

- Container names and database file paths for Hermes agent and Open WebUI are recorded nowhere in the repository; they remain `<...>` placeholders for the owner to substitute.
- The only permitted transcription sources are the listed repository documents; nothing else in this container describes the two tools.
- A skeleton PR with all PENDING rows satisfies the implementer's part of US-1 in this environment; US-1 closes when the owner's Manual (user) checks pass (sprint-1 exit condition wording).
- Mount `Source` paths may embed the owner's account name; the file instructs the owner to redact it when filling (AC-4 / NFR-5 conservatism).

## Risks

- **Skeleton misread as findings** — mitigated by the `INCOMPLETE — PENDING owner input` banner and by PENDING cells naming their owner command.
- **Findings may show writable-layer storage and/or missing tokens/models** (sprint-1 Risk): the conclusion tables already name "feasible with a volume change" and the Docker-socket fallback, so US-17/US-18 sizing changes stay within ADR-6's documented options.
- **ADR-6 is Status: proposed** — the findings file records the access routes per ADR-6 but must be re-checked if ADR-6 is rejected.
- **Leak risk on owner fill-in** — the owner pasting raw query output later could include free text; the privacy statement and the PR review of the fill-in commit are the guards.

## Deviations from architecture / ADRs

none. The design follows ADR-6's two documented access routes and ADR-4's fixed-list-plus-Uncategorised model; it breaks no ADR or NFR.

## Open questions

None blocking. (The architecture's open questions on mounts and token/model availability are *the subject* of this story and are tracked as owner-side Manual (user) items, not as spec gaps.)

## Branch name

`agent/us-1-tool-log-inspection` (from the story).

## Progress log

- Task 1: branch `agent/us-1-tool-log-inspection` created from `origin/main` after `git fetch --prune`. Note: local `main` is checked out in another worktree (`/workspace/gach`), so `git switch main && git pull --ff-only` was not possible here; branching from freshly fetched `origin/main` is content-equivalent. `git branch --show-current` prints `agent/us-1-tool-log-inspection`. PASS.
- Task 2: read story, requirements (FR-13/FR-14/BR-1/BR-6), architecture (first-tools table, open questions, requirement feedback), ADR-3, ADR-4 (accepted), ADR-6 (proposed), sprint-1. Each transcribed section has a located citation. PASS.
- Tasks 3–7: created `docs/product/findings/us-1-tool-log-inspection.md` with §1–§7 per the required skeleton. Verifications: path exists; banner present in first lines; AC sections present per tool (2× each of 3a–3d, 1× proposed list, 1× privacy statement); each tool section has ≥1 `docker inspect` and ≥1 `sqlite3 ... .schema` command; Uncategorised is the last row in every BR-6 table and marked always-included (FR-14). PASS.
- Task 8 (pre-commit checklist): (1) path OK; (2) AC sections all present; (3) privacy grep `git grep -I -nE '(prompt|response|message|content)["'\'']?\s*[:=]' docs/product/findings/` → no matches; no .db/.sqlite/export/dump files added; (4) every PENDING table cell carries `— owner to run:` plus a concrete command (spec-mandated markers `PENDING (AC-2)` / `PENDING — requires AC-2 evidence` / `PENDING — decided once AC-1 and AC-2 are filled...` kept verbatim as prefixes with the owner command appended); remaining bare "PENDING" occurrences are prose mentions (banner, provenance rule, section notes), not awaiting-input cells; (5) `git grep -n "docs/" docs/product/findings/` → 34 cited lines, every transcribed factual row carries a citation; (6) Uncategorised last and always-included. PASS.
- Task 9: committed only `docs/product/findings/us-1-tool-log-inspection.md`; spec file left untracked (orchestrator-owned) as instructed. Pushed with `git push -u origin HEAD`.
- Task 10 (PR): executed by the orchestrated finish step — PR #21 opened against main (`https://github.com/geriang/geri-portfolio/pull/21`), single changed file `docs/product/findings/us-1-tool-log-inspection.md`; body lists AC-1–AC-3 as Manual (user) owner items with exact owner commands, the acceptance table, review verdict (PASS, 0 MUST/SHOULD) and remaining NITs N1–N3. Reviewer re-ran the AC-4 privacy grep → no matches. PASS.
- Owner-side manual item: open until the owner fills all PENDING cells per §4 owner commands.

## Deviations

- Task 1 command form: `git switch main && git pull --ff-only` could not run because local `main` is checked out in another worktree; branched from freshly fetched `origin/main` instead (content-equivalent, same head). No scope or content deviation.
