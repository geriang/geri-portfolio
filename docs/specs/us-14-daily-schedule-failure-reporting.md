# Spec: US-14 Daily schedule and failure reporting

Status: approved

Story: `docs/product/stories/US-14-daily-schedule-failure-reporting.md` (approved).
Depends on: US-13 (merged, PR #77) — the `importer` compose service and the runbook this story extends.

## Goal

Ship the narrow wrapper script the owner's Agent-tool runs once daily shortly after midnight
`Asia/Singapore`: it can do nothing except invoke `docker compose run --rm importer` (the exact
command US-13's runbook names), pass that command's exit code through unchanged, and hand back
only the importer's already-sanitised one-line summary. Scheduling itself stays entirely with the
owner's Agent-tool (ADR-6 Trigger).

Requirements carried: FR-16, FR-17 (through the wrapper's exact command path), FR-18; BR-7, BR-8;
NFR-3, NFR-12; ADR-6 (accepted), ADR-3.

## Scope

- New `deploy/run-import.sh` — the bash wrapper (mode 755).
- New Jest suite `backend/tests/importWrapperScript.test.ts` — PATH-stubbed `docker` tests;
  nothing in the suite ever touches Docker.
- Edit `deploy/RUNBOOK.md` — add the Agent-tool schedule-registration section (AC-4's review half).
- `backend/package.json` — promote `ts-node` to an explicit devDependency (it is today only a
  transitive dep of `ts-node-dev`, and AC-5's delegating stub execs it).

## Acceptance criteria

- **AC-1 (narrowness):** given `deploy/run-import.sh` run by the Jest suite with `docker` replaced
  by a recording stub on `PATH`, the stub is invoked **exactly once** with argv exactly
  `compose run --rm importer` — even when the wrapper itself is started with junk arguments (the
  wrapper never forwards its own argv) and from an unrelated working directory (the wrapper cds to
  its own directory first). The script's content contains `docker` exactly once, with no other
  `docker` subcommand and no other external executable (only shell builtins: `set`, `cd`, `case`,
  `[`, `printf`, `exit`).
  *Check:* `npx jest tests/importWrapperScript` green, asserting the recorded argv file and the
  content scan. (FR-16, BR-7, ADR-6)
- **AC-2 (exit-code passthrough):** with the stub exiting 0, 1 and 2 in three separate runs, the
  wrapper's exit code equals the stub's every time — unwidened, unreinterpreted.
  *Check:* same suite asserting `spawnSync(...).status` per case. (NFR-12, FR-16, ADR-6)
- **AC-3 (output passthrough):** given a stub whose canned stdout line is a real-format importer
  success line or failure line (US-25 success shape / US-24 `import:failed` shape), the wrapper's
  stdout equals that canned line **byte-for-byte** (`Buffer.equals`) and carries no other stdout
  bytes; on success the wrapper adds nothing to stdout or stderr; on failure it appends exactly one
  extra line on **stderr**: `wrapper:exit=<code>` — its own tag, no path, no row content, no
  container detail. The canned success line may carry any combination of the optional numeric
  suffixes (`model_fallbacks=`, `instants_unresolved=`, `instants_truncated=`, `instants_rescaled=`,
  `rows_folded=`) under the merged US-23/24/25/26 optional-suffix contract — the wrapper treats the
  line as opaque bytes and forwards it untouched, so suffix presence never changes its behaviour.
  *Check:* same suite comparing buffers byte-for-byte and counting stderr lines. (NFR-12, FR-16)
- **AC-4 (no scheduler):** the script contains no timers, no `sleep`, no cron syntax (content-scan
  for the tokens `sleep`, `crontab`, `cron`, `@daily`, `@reboot`, `*/`, `while`, `timeout`,
  `nohup` over the non-comment lines), and the merged `deploy/RUNBOOK.md` gains a registration
  section stating the Agent-tool job runs `deploy/run-import.sh` once daily shortly after midnight
  `Asia/Singapore` (minute is the owner's choice, e.g. 00:15 SGT) and receives only the exit code
  and the one sanitised line.
  *Check:* content-scan test green + review of the merged runbook section. (FR-16, BR-8, ADR-6)
- **AC-5 (success / failure / recovery through the exact command path):** with the same `docker`
  stub re-pointed to exec the real importer CLI (`node_modules/.bin/ts-node src/import/cli.ts`,
  argv derived from the compose file's own `importer.command`, container paths staged to fixture
  dirs — the US-13 `importerEntrypoint` pattern) against a scratch `activity.db`, driven only
  through the wrapper:
  1. **success run:** exit 0, one `import:success` stdout line, `import_run` gains a `success`
     row, and `createHardenedActivityApp({ dbPath })` `GET /activity` returns `metadata.lastUpdated`
     reflecting that row's `finished_at`;
  2. **injected failure:** the staged Agent-tool source copy is replaced by an
     `allInstantsUnusable` fixture variant carrying a unique marker in its instant values (US-24
     pattern); the wrapper exits 1, stdout starts `import:failed` and carries no marker, `import_run`
     gains a `failed` row whose `error` names only the table, column and value TYPE names, the marker
     appears nowhere in `activity.db` (+`-wal`/`-shm`) bytes nor in the wrapper's stdout/stderr, and
     `GET /activity` keeps serving the pre-failure day totals with `metadata.lastUpdated` unchanged;
  3. **recovery:** run 1 used a narrowed `--window-days` (derived from fixture facts) that leaves
     exactly one in-window `day_local` D unimported; the failed run skipped D again; the recovery
     run with the default 7-day window re-imports D **exactly once** — its `usage_event` count and
     per-day `SUM`s equal the fixture expectations from `EXPECTED_ROWS` and `IN_WINDOW_COUNTS`
     together with the US-26 `GRAIN_FACTS`/`STRADDLE_FACTS` events (they add events on
     `2026-11-26`/`2026-11-27` outside `EXPECTED_ROWS` and must be included in every per-day total),
     and an identical repeat run leaves the `COUNT(*)`/per-day-`SUM` snapshot unchanged (no double
     counting, FR-17).
  *Check:* `npx jest tests/importWrapperScript` green (AC-5 block). (NFR-12, FR-18, FR-17, ADR-3)
- **AC-6 (Manual — user, owner's host):** after US-13 and this story are merged, the owner
  registers the wrapper as the Agent-tool's daily job shortly after midnight `Asia/Singapore` and
  lets one scheduled day pass untouched: the job shows exit 0, `import_run` gained a success row
  with no manual import, the activity section's last-updated date advanced, and the run's wall time
  is within NFR-3's one-minute daily budget. Once, the owner points the importer command at a
  temporarily unavailable tool mount and confirms the agent receives only the non-zero exit plus
  the one sanitised line. Report counts, shapes and pass/fail only — never values or paths.
  *Check:* owner confirmation recorded in the PR / sprint file. (FR-16, FR-18, BR-8, NFR-3, NFR-12)

## Out of scope

- Anything the Agent-tool's own scheduler does (configuration UI, retries, alerting) — this story
  ships only the script it registers (ADR-6 Trigger).
- Compose services, image, volumes (US-13, merged) — this story adds **no** Docker files.
- `activity.db` backups (US-21); tunnel/CORS production config (US-16, ADR-2).
- Any adapter/grain/count-column change (`backend/src/**` untouched — US-26/US-27 are the
  parallel track); the wrapper calls the CLI, it does not touch it.
- New notification channels — the report is the exit code plus the one summary line, nothing else.
- Any change to merged tests (`tests/dockerCompose.test.ts`, `tests/importerEntrypoint.test.ts`
  and all others stay as merged).

## Approach

**The wrapper (`deploy/run-import.sh`)** — bash, builtins only, no external helper binaries; the
only external command it ever execs is `docker`, exactly once:

```bash
#!/usr/bin/env bash
# US-14 daily-import wrapper: runs exactly one command and nothing else.
# Register it with the owner's Agent-tool scheduler once daily shortly after
# midnight Asia/Singapore. No scheduler lives here (ADR-6 Trigger).
set -u
case "$0" in
  */*) cd -- "${0%/*}" || exit 1 ;;
esac
docker compose run --rm importer
code=$?
if [ "$code" -ne 0 ]; then
  printf 'wrapper:exit=%s\n' "$code" >&2
fi
exit "$code"
```

Design points: it cds to its own directory (so compose finds `docker-compose.yml` + `.env` from
anywhere, via the builtin `${0%/*}` — no external `dirname`); it ignores its own argv entirely
(no argument-forwarding surface); stdout/stderr of `docker` are inherited (passthrough is
structural, not copy-then-print); the only line the wrapper itself prints is `wrapper:exit=<code>`
on **stderr**, failure-only, so stdout stays byte-exactly the importer's single line (AC-3).
Comments stay free of the AC-4 forbidden tokens and of any second `docker` mention. Bash 3.2-safe
(the owner's macOS `/bin/bash`).

**The test suite (`backend/tests/importWrapperScript.test.ts`)** — two stub personalities, both
written by the test into a temp `bin/` dir prepended to `PATH`:

1. *Recording stub* (AC-1–AC-3): appends its argv (one arg per line, invocations separated) to
   `$US14_RECORD_FILE`, echoes `$US14_STUB_STDOUT` / `$US14_STUB_STDERR`, exits
   `$US14_STUB_EXIT`. The wrapper is run with `spawnSync('bash', [wrapperPath], { env, cwd })`;
   `env` is a sanitised copy (no `ACTIVITY_DB_PATH`/`TASK_RULES_CONFIG_PATH` leaking in).
   Canned lines use the merged real formats (`import:success tools=opencode,agent-tool
   window=…/… events_seen=… events_written=… days=…`; `import:failed …`).
2. *Delegating stub* (AC-5): records argv like above, and only when it sees exactly
   `compose run --rm importer` it sources `$US14_DELEGATE` — a test-written file containing
   `exec '<abs>/backend/node_modules/.bin/ts-node' '--transpile-only' '<abs>/backend/src/import/cli.ts'
   <staged argv>`; any other argv exits 122 so a mis-wire is loud, never silently Docker-bound.
   Staged argv is derived from the parsed compose file's `importer.command` exactly as
   `importerEntrypoint.test.ts` does (substitute `${OPENCODE_DB_FILENAME:-opencode.db}` /
   `${AGENT_TOOL_DB_FILENAME}`, rewrite the `/tool-data/` prefix to the staged mount root), plus
   per-run `--now 2026-11-28T00:00:00Z` and `--window-days` flags. `ACTIVITY_DB_PATH` is pinned per
   run in the spawn env to a fresh scratch db.

Fixtures are the generated `writeOpencodeFixture` / `writeAgentToolFixture` only. The failure
variant is a second `writeAgentToolFixture` pass with `allInstantsUnusable: true` and a dedicated
`marker`, swapped into the staged agent mount under the filename the compose `--db` references
(the good copy parked under a different name and restored for the recovery run). AC-5's narrowed
window width is derived at test time from the fixture's day set (the width that drops exactly the
oldest in-window `day_local` D under `--now 2026-11-28T00:00:00Z`), never hand-typed. Per-day
totals compare against every fixture fact that lands in the window — `EXPECTED_ROWS` and
`IN_WINDOW_COUNTS` plus the US-26 `GRAIN_FACTS`/`STRADDLE_FACTS`.
`ts-node --transpile-only` keeps child startup light; the AC-5 tests carry a raised `testTimeout`.

**Runbook extension (`deploy/RUNBOOK.md`)** — a "Daily schedule (Agent-tool registration)" section:
register the job to run `deploy/run-import.sh` once daily shortly after midnight `Asia/Singapore`
(e.g. 00:15 SGT, owner's minute); the agent receives exit code + the one sanitised line only; the
wrapper grants no other Docker access; a failed day self-heals via the next run's ≥ 7-day window
(`import_run` records the failure meanwhile); NFR-3's one-minute daily budget noted. Repo-relative
paths and aliased tool names only.

## Files likely touched

- `deploy/run-import.sh` (new, mode 755)
- `backend/tests/importWrapperScript.test.ts` (new)
- `deploy/RUNBOOK.md` (edit: registration section only)
- `backend/package.json` (+ `backend/package-lock.json` if present) — devDependencies: add explicit
  `ts-node`; no runtime dependency change

**Not touched:** `backend/src/**`, every merged test file, `deploy/docker-compose.yml`,
`deploy/.env.example`, `docs/requirements/**`, `docs/architecture/**`, `docs/design/**`.

## Tasks

Ordered; each ends with its verification and the criteria it serves.

1. **Write `deploy/run-import.sh`** per the Approach block; `chmod 755`.
   *Verify:* `bash -n deploy/run-import.sh` parses; `grep -c 'docker' deploy/run-import.sh` = 1;
   forbidden-token scan over non-comment lines returns nothing. Serves AC-1, AC-4.
2. **Add the devDependency** — in `backend/`: add `ts-node` to `devDependencies` (version matching
   the installed transitive copy; no install-shape change).
   *Verify:* `git diff backend/package.json` touches `devDependencies` only;
   `npx jest tests/importerEntrypoint -t 'temp'` still green. Serves AC-5 (tooling), AC-2 review.
3. **Recording-stub tests: narrowness + argv (AC-1)** — helper that writes the stub dir and spawns
   the wrapper with a sanitised env from a scratch cwd, once with no wrapper args and once with
   junk args (`--help`, `; rm -rf`, env overrides); assert the record file holds exactly one
   invocation `compose run --rm importer`; add the script-content scan (single `docker` mention,
   builtin-only command set).
   *Verify:* `npx jest tests/importWrapperScript -t 'argv'` green; flip the stub to record a second
   invocation in a scratch copy and watch the assertion fail, then revert. Serves AC-1.
4. **Exit-code passthrough (AC-2)** — three runs with `US14_STUB_EXIT` 0/1/2; assert
   `result.status` equals it each time.
   *Verify:* `npx jest tests/importWrapperScript -t 'exit'` green. Serves AC-2.
5. **Output passthrough (AC-3)** — success case: `stdout` buffer equals `Buffer.from(canned+'\n')`
   exactly and stderr is empty; failure case (canned `import:failed` line, exit 1): stdout is
   byte-exact the canned line, stderr is exactly one line `wrapper:exit=1`.
   *Verify:* `npx jest tests/importWrapperScript -t 'passthrough'` green. Serves AC-3.
6. **No-scheduler content scan (AC-4)** — the token-scan test from the Approach over the script's
   non-comment lines.
   *Verify:* same suite green; temporarily add `sleep` to a scratch copy of the script and confirm
   the test fails, then revert. Serves AC-4.
7. **Delegating stub + success run (AC-5.1)** — build the stub/delegate helpers (execs ts-node +
   compose-derived argv against scratch db); run A with narrowed `--window-days` derived from the
   fixture day set; assert exit 0, one `import:success` stdout line, `import_run` `success` row,
   and hardened `GET /activity` `metadata.lastUpdated` equals that row's `finished_at`; also assert
   day D is absent from `usage_event` at this point.
   *Verify:* `npx jest tests/importWrapperScript -t 'success'` green. Serves AC-5.
8. **Failure injection + still-served (AC-5.2)** — swap in the `allInstantsUnusable` marker-baited
   agent-tool copy; assert exit 1, stdout starts `import:failed` and carries no marker, stderr is
   the sanitised error line(s) + the `wrapper:exit=1` line, `import_run` gains a `failed` row whose
   `error` names table/column/value-TYPE only, marker absent from db bytes (+ sidecars) and both
   output streams, and `GET /activity` totals + `lastUpdated` are unchanged from the success run.
   *Verify:* `npx jest tests/importWrapperScript -t 'fail'` green. Serves AC-5, AC-3 (real-shape half).
9. **Recovery run (AC-5.3)** — restore the good agent-tool copy, run with the default 7-day window
   (no `--window-days`); assert exit 0, day D now present **once** (count + per-day `SUM`s equal the
   fixture expectations from `EXPECTED_ROWS`/`IN_WINDOW_COUNTS` plus the US-26
   `GRAIN_FACTS`/`STRADDLE_FACTS` events), and a repeat run leaves the `COUNT(*)` and per-day-`SUM`
   snapshot identical (upsert idempotence through the wrapper path).
   *Verify:* `npx jest tests/importWrapperScript` fully green. Serves AC-5.
10. **Runbook registration section (AC-4 review, AC-6 support)** — add the "Daily schedule" section
    per the Approach; keep every path repo-relative and tool names aliased (Agent-tool/Chat-tool;
    `opencode` allowed).
    *Verify:* grep the file for `/home/`, `/Users/`, `/root/`, `/var/lib/docker` → 0 hits; second
    reader follows the registration wording on paper. Serves AC-4, AC-6.
11. **Full regression + diff review** — `npm test` (all suites) with every merged test file
    untouched; `git diff --stat origin/main...HEAD` lists exactly the Files-likely-touched set;
    dependency delta is `ts-node` under `devDependencies` only.
    *Verify:* full suite green; `git diff --name-only origin/main...HEAD -- backend/src` empty.
    Serves AC-1–AC-5 (regression guard).
12. **Manual (user) — scheduled-day observation (AC-6):** owner registers the wrapper in the
    Agent-tool shortly after midnight SGT, lets one day pass untouched (job exit 0, new `import_run`
    success row, last-updated advanced, wall time ≤ 1 min), and once runs it against a temporarily
    unavailable tool mount (agent receives only the non-zero exit + one sanitised line). Report
    counts/shapes/pass-fail only.
    *Verify:* owner's recorded confirmation; this container cannot run Docker or wait on the host
    schedule. Serves AC-6.

## Test plan

- `backend/tests/importWrapperScript.test.ts` (new): recording-stub tests (AC-1 argv narrowness
  incl. junk-args and foreign cwd, AC-2 exit codes, AC-3 byte-for-byte passthrough + stderr tag,
  AC-1/AC-4 content scans) and delegating-stub integration (AC-5 success → failure → recovery →
  re-run snapshot) — all via `spawnSync` against generated fixtures; Docker is never invoked.
- Regression: full `backend/` suite unchanged (US-13's `dockerCompose` and `importerEntrypoint`
  suites included untouched).
- Manual (user): AC-6 host observation (scheduled SGT midnight + one unavailable-mount run).
- No coverage-config change (no new `src/` module; the wrapper is a deploy artifact under test).

## Assumptions

- Owner-approved interview decisions (2026-12-29): failure-time exit-code report is a single
  `wrapper:exit=<code>` line on **stderr**; script is bash with builtins only at
  `deploy/run-import.sh`; AC-5 delegates through `ts-node` (no build dependency); the missed-day
  scenario uses the narrow-then-widen staging.
- The wrapper ignores its own argv and is registered by absolute path from the Agent-tool — the
  narrowness is the security guard named in the sprint-6 risks; review rejects any widening.
- `ts-node` stays out of `dependencies`; its presence today is transitive (via `ts-node-dev`), the
  explicit devDependency pins the contract the AC-5 stub relies on.
- The stub shadows `docker` by PATH precedence; the 122-on-mismatch exit in the delegating stub
  makes accidental real-Docker use impossible in CI (and this container has no Docker anyway).
- `metadata.lastUpdated` semantics (latest successful `import_run.finished_at`, per the merged
  activity service) are the "last-updated reflects the run" observation for AC-5.
- NFR-3's one-minute wall time is only observable on the owner's host (AC-6), never measured here.
- Re-verified against `origin/main` after the US-26 merge: the compose contract is unchanged; the
  CLI gained only the optional `rows_folded=` suffix; the `allInstantsUnusable` whole-column
  fail-closed variant and the `writeAgentToolFixture` options stand; per-day fixture expectations
  now include `GRAIN_FACTS`/`STRADDLE_FACTS`.

## Risks

- **Child-process startup time:** three-plus ts-node spawns could exceed Jest's default 5 s
  timeout; mitigated by `--transpile-only` and a raised per-test timeout in this suite.
- **PATH stubbing fragility:** if a future test forgets the sanitised env, a real `docker` on a
  dev machine could be shadowed-in or shadow-out; mitigated by asserting the record file was
  written (positive proof the stub ran) in every test.
- **Content-scan brittleness (AC-1/AC-4):** the scans over the script are textual; a comment
  rewording could trip them. The spec pins the scan to non-comment lines and keeps the script's
  comments free of the forbidden tokens; the token list lives in one test constant.
- **AC-6 timing:** the sprint cannot fully close until one real scheduled SGT midnight passes
  untouched (sprint-6 risk 1); the stubbed AC-1–AC-5 tests prove the script itself early.
- **macOS bash 3.2:** the script uses only POSIX-era constructs (`case`, `${0%/*}`, `printf`);
  no bash-4 features; the owner's `/bin/bash` runs it unchanged.

## Proposed branch name

`agent/us-14-daily-schedule-failure-reporting`
