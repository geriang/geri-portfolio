# sprint-7

Status: approved

## Goal

Complete the owner's tool coverage and operational safety net — the Chat-tool's per-message usage joins the merged series on US-26's settled grain, twelve months of history become backfillable with an honest reclassify command, `activity.db` keeps seven verified backup copies outside the live volume, and the public site's activity section goes live cross-origin over the real tunnel hostname — while sprint-6's seven manual owner gates get recorded to close that sprint.

## Stories

1. US-18 Chat-tool adapter (backend) — one story, one branch (`agent/us-18-chat-tool-adapter`), one PR, following the design-first gate below. New adapter files; touches no merged adapter internals.
2. US-15 Backfill and reclassify commands (backend) — one story, one branch (`agent/us-15-backfill-reclassify`), one PR; no design pass, spec before implementation. Additive CLI entry points over `backend/src/import/`.
3. US-21 Backup copies of activity.db (enabler) — one story, one branch (`agent/us-21-activity-db-backups`), one PR; no design pass, spec before implementation. **Merge order US-15 → US-21**: both touch the import run path (`runImport`/CLI), and US-21's no-backup-on-reclassify pin reads on US-15's reclassify command existing.
4. US-16 Production tunnel hostname and build (enabler) — one story, one branch (`agent/us-16-production-tunnel-hostname`), one PR; no design pass, config spec before implementation. **Merge last**: it flips real CORS origins and the production hostname onto the stack the other three change, and its AC-3 closes US-5/AC-5's deferred tunnel-edge record.

Across tracks the first three are otherwise independent of US-18 (adapter files vs CLI/deploy files); the only fixed orders are US-15 → US-21 and US-16 last.

## Precondition (start gates)

- **US-18 design-first gate.** A `/design` doc for the Chat-tool adapter plus the implementation spec under `docs/specs/` merge before implementation (US-24/25/26 precedent). The design must settle: the JSON-usage key-variant chains (OpenAI-style vs Ollama-style per US-1 findings §3.2, full inventories in the git-ignored local findings file), the prompt-count rule, the derived-id basis for per-message rows under US-26's settled route (natural-id bypass where a real id exists; widened-basis stability rules otherwise), the token-missing/skip signal set, and the whole-column fail-closed rule applied to the usage column.
- **US-15 spec gate** and **US-21 spec gate** and **US-16 config-spec gate.** No design passes; implementation specs under `docs/specs/` merge before each implementation starts. US-21's spec must settle the AC-4 design question (backup failure: succeed-with-signal as written vs hard-fail — owner answers at spec review if it changes), the copy naming and the compose destination-mount wiring via the existing env-placeholder mechanism.
- **Sprint-6 closure.** The owner is running sprint-6's seven manual gates (US-26/AC-7, US-27/AC-7, US-10/AC-8, US-11/AC-8, US-12/AC-6, US-13/AC-8, US-14/AC-6 — the last needs the registered daily job past one `Asia/Singapore` midnight) as of 2026-12-31; their records land in `docs/product/sprints/sprint-6.md` §Manual gate records. A gate that falsifies a figure spawns a bug slice at the next backlog pass (US-23/24/25 precedent) — planning and this sprint are not blocked on those records, but sprint-6 is not closed until they read PASSED (or spawn their follow-ups).

## Exit condition

All of the following, verified by review of the merged diffs and by the owner's recorded runs:

- US-18's design and spec are merged before its implementation commit, and US-18 is merged with its automated criteria verified in diff review: AC-1 both JSON key-variant named fixture rows + per-day sum equality + the straddling-pair ±1 s midnight pins; AC-2 token-missing rows yield with the numeric tally, malformed-JSON rows skip-with-signal, whole-column-unusable fails closed; AC-3 stored `task_type` = "Uncategorised" with no folder/tag column read; AC-4 prompt-count rule pinned against independent counts; AC-5 re-run/overlap invariance and `COUNT(*) = COUNT(DISTINCT tool || source_id)`; AC-6 marker scans across database bytes, sidecars and captured output; AC-7 three tools coexist with combined totals equal to per-tool sums; AC-8 ≥ 80% coverage with the whole pre-existing suite unchanged and `tests/cli.test.ts` byte-identical.
- US-15 is merged (independent of US-18; any order ahead of US-21) with: AC-1 the 12-month window bound and twice-run invariance; AC-2 the 12-month fixture run inside NFR-3's 5-minute budget with `import_run` timing; AC-3 reclassify changes `task_type` only (deep-compare snapshot) and is 0-change on re-run; AC-4 malformed rules config refused with the table untouched; AC-5 marker scans; AC-6 coverage plus additive-CLI diff review (no duplicated window/upsert/classifier code).
- US-21 is merged after US-15 with: AC-1 online-backup copy passing `PRAGMA integrity_check` with per-day sums equal to the live database at completion; AC-2 seven-copy retention over eight runs with unambiguous dating; AC-3 byte-identical destination around injected failures; AC-4 both unreachable-destination variants exiting 0 with the numeric backup-failure signal and no path in output; AC-5 the runbook section (destination variable, 7-copy retention, integrity command, restore step) with the forbidden-literal scan green — NFR-13's documented-restore half; AC-7 coverage, pre-existing suites unchanged, opencode line untouched.
- US-16 is merged last with: AC-1 env-only URL/CORS/hostname wiring and the extended forbidden-literal scan green; AC-5 suites unchanged, no new route/dependency; and the config spec's dual-profile (internal + production origins) present so the internal stack is not locked out.
- The owner's host records, in this file or the story files as each AC names: US-18/AC-9 (Chat-tool probe snapshot before import, exit 0 with `events_written > 0`, per-day equality against row-level probe sums, "Uncategorised" share as a number, run wall time vs the NFR-3 budget); US-15/AC-7 (backfill over live data with per-tool probe equality; one rule edit → reclassify → revert → exact restore); US-21/AC-6 (dated copies bounded at seven, integrity ok, restore-through-runbook figure agreement); US-16/AC-2 + AC-3 + AC-4 (fresh-visitor cross-origin render with console clean and offline replay; tunnel-edge negative probes 404/405/429 recorded as the US-5/AC-5 closure in both records; production Lighthouse pair within 3 points and the +30 KB stand-in re-confirmed with the size-report artifact on the PR). Agreement, statuses and counts only — never values.
- Sprint-6's seven §Manual gate records are complete in `docs/product/sprints/sprint-6.md` (owner running as of 2026-12-31) — each PASSED, or each failure registered as a bug-slice backlog entry — before this sprint is declared closed.
- A review of every merged diff finds no real personal data, hostnames, account-bearing paths, real model names from live logs, real third-party tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures, runbooks or commits.

## Out of scope

- US-19 (earlier-period picker), US-20 (tool split/filter/detail line), US-22 (site-wide red accent) — re-confirmed Could, unscheduled, at sprint-7 planning (2026-12-31).
- Per-deployment attribution — settled 2026-12-31: the merged display stands; and any `usage_event` schema change (ADR-3 — if US-18's design finds one needed, it stops and raises feedback).
- Task-type rule tuning for the Agent-tool's task column (owner open question — the US-26 pass's recorded column names may inform it whenever the owner chooses); Chat-tool folder/tag wiring (owner-curated, US-1 findings §3.2 3c).
- Off-host/cloud backup copies, encryption, scheduled integrity re-checks (US-21 Out of scope); tunnel-provider, DNS and TLS configuration (owner's host, in place).
- NFR-14's real-database budget measurement and "needs target" clause — requirement feedback for the architect.
- US-18/US-15/US-21/US-16 do not open any new public surface: `GET /activity` stays as US-4 serves it.

## Risks

- The Chat-tool's live shapes may falsify the US-1 key-names-only extraction (a provider key-set outside the two recorded variants, a usage column stored as something other than text): the likely outcome is the now-familiar probe-catches-it-before-import bug slice, cheap since US-24/US-25/US-26 built the probe-first pass. Mitigation: AC-9's probe snapshot precedes any import; AC-2's skip-with-signal keeps single-row surprises from failing the run; the whole-column fail-closed rule keeps wholesale drift loud.
- WAL copy incompleteness: a Chat-tool copy that omits `-wal` silently misses recent rows — figures would look plausible but stale. Mitigation: AC-9 compares per-day sums against a row-level probe of the same copy source; the copy step carries sidecars per ADR-6.
- US-21's backup hook rides the success path, which the merged suites pin to exact success-line shapes (US-26's anchored regex). Mitigation: the new signal is additive and duck-typed like `rows_folded`, AC-7 keeps those suites unchanged, and the opencode line stays byte-identical.
- US-16 flips CORS origins and the hostname on a stack the owner also uses internally — a wrong profile locks out the internal verification path mid-sprint. Mitigation: the config spec's dual-profile requirement in the exit condition; the flip merges last; US-5/AC-5's closure record runs from outside, not through the internal mount.
- Reclassify mutates stored rows while the public api serves: interleaving with the daily import could interleave writes. Mitigation: the merged single-writer Unit of Work, US-21's backup as pre-change safety net, and the runbook note that reclassify runs outside the daily window (US-14's wrapper timing).
- US-15's reclassify is ADR-7's bounded re-import: it re-reads the tools' databases **through the adapters only** (classifier inputs are not stored anywhere), so a row whose source record has aged out keeps its stored `task_type` — stale but honest, counted in the numeric skip signal. If a rule needs inputs the adapters cannot express from source data, the story stops and raises ADR-3/ADR-4 feedback rather than approximating. Mitigation: reclassify runs while the tools' retention covers the window (US-15/AC-7's host pass records the skip count and explains it); US-21's backups are the pre-change safety net; the US-15 spec extends the runbook with the run-outside-the-daily-window operator note. *(Synced 2026-12-31 to accepted ADR-7 (PR #87); the pre-ADR-7 wording — "re-derives from stored metadata only" — was recorded false against the merged schema by the US-15 spec-gate BLOCKED.)*

## Carried-over stories

none. Sprint-6's four stories (US-26 PR #78, US-13 PR #77, US-27 PR #82, US-14 PR #81) are all merged; their seven manual gates are carried as **verifications** (owner running 2026-12-31, records owed in `sprint-6.md`), not as stories. US-17/AC-8's bind-mount half is closed by US-13's compose stack once US-13/AC-8's host record lands.

## Retrospective notes

Left empty until the sprint review.
