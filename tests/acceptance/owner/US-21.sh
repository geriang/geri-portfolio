#!/usr/bin/env bash
#
# tests/acceptance/owner/US-21.sh — owner-run acceptance script for
# US-21 (Backup copies of activity.db), AC-6: the Manual (user) host pass —
# fresh dated copies bounded at seven, each answering PRAGMA integrity_check
# with ok, a restore-through-runbook figure agreement, and one deliberately
# failed run leaving the destination untouched.
#
# HOW TO RUN
#   From the repository root, on the owner's host (Docker Desktop running):
#       bash tests/acceptance/owner/US-21.sh
#   The script pauses at every phase for the owner to confirm; nothing runs
#   without a confirmation. Optional environment overrides: SCRATCH_DIR,
#   KEEP_SCRATCH=1, RETENTION, FAIL_AFTER_ROWS, DAILY_WINDOW_WARN_MINUTES,
#   RESTORE_PICK, and the variables at the top of the Configuration block.
#
# WHAT IT DOES / DOES NOT TOUCH
#   - The destination directory is read, never written, by this script: the
#     only writes there come from the importer's OWN backup step, running in
#     the app's compose importer service. This script never creates, prunes,
#     touches or deletes a file in the destination.
#   - Every backup opened with sqlite3 is opened as a scratch COPY first
#     (copy-before-read, ADR-6); the destination files themselves are only
#     listed and hashed, never opened by SQLite.
#   - The deliberately failed run uses the merged --fail-after seam through
#     the compose importer (the spec's task-9 suggestion): it fails BEFORE
#     the commit, so no backup step ever runs and the destination must stay
#     byte-identical (listing + hashes) across it.
#   - The restore-through-runbook leg restores a copy over a FRESH SCRATCH
#     activity.db (AC-6's wording). The full runbook restore over the LIVE
#     file stays a deliberate owner act; this script never replaces the live
#     activity.db and never deletes anything outside its own scratch dirs.
#
# REPORTED FIGURES ARE OWNER-RECORDED
#   Every figure printed and recorded is an agreement, a count, a name shape
#   (the step's own timestamped file names are shape by contract) or a status
#   — counts and shapes only (AC-6 wording). No row values, host paths or
#   config content ever reach the printed record.
#
# Derived from:
#   docs/product/stories/US-21-activity-db-backups.md  (AC-6)
#   docs/specs/us-21-activity-db-backups.md            (copy naming pattern,
#       BACKUP_RETENTION = 7, the succeed-with-signal tokens, the --fail-after
#       shape task 9 names for the deliberately failed run, the /backup mount)
#   deploy/RUNBOOK.md ("Activity database backups (US-21)" — destination
#       variables, retention, the integrity-check command and the four-step
#       restore sequence the script mirrors against a scratch db)
#   deploy/docker-compose.yml, deploy/.env.example     (the required
#       ${ACTIVITY_BACKUP_DIR_HOST}:/backup mount; API_PORT loopback default)
#
set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration — everything machine-specific is a variable here or comes
# from the git-ignored deploy/.env at runtime (those VALUES are never
# printed by this script). Repo-relative defaults only.
# ---------------------------------------------------------------------------
SCRIPT_SRC="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$SCRIPT_SRC")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../../.." && pwd)
DEPLOY_DIR="$REPO_ROOT/deploy"
ENV_FILE="$DEPLOY_DIR/.env"

# Scratch dir for every copy/dump/log this script creates. Repo-relative by
# default; created by this script, removed by this script (KEEP_SCRATCH=1
# leaves it for inspection).
: "${SCRATCH_DIR:=.us21-scratch}"
: "${KEEP_SCRATCH:=0}"

# Compose contract (mirror of deploy/docker-compose.yml + .env.example).
: "${IMAGE_NAME:=activity-heatmap-api}"
: "${ACTIVITY_VOLUME_NAME:=activity-data}"        # compose top-level volume
: "${API_PORT_DEFAULT:=8080}"                     # runbook's loopback command shape

# The destination variable the runbook names (value NEVER printed).
: "${BACKUP_DIR_ENV:=ACTIVITY_BACKUP_DIR_HOST}"
# The step's own-file pattern (mirror of the merged backup module contract:
# activity-<UTC YYYYMMDDTHHmmssZ>-<zero-padded run id>.db). Assigned with an
# explicit test: a ${VAR:=...regex-with-}... brace...} default would be cut
# off at the first brace by the parameter-expansion parser.
: "${BACKUP_NAME_RE:=}"
[ -n "$BACKUP_NAME_RE" ] || BACKUP_NAME_RE='^activity-[0-9]{8}T[0-9]{6}Z-[0-9]{6,}\.db$'
: "${RETENTION:=7}"
: "${FAIL_AFTER_ROWS:=3}"                         # deliberate-failure injection size
: "${DAILY_WINDOW_WARN_MINUTES:=45}"              # warn band around US-14 nightly run (SGT midnight)
: "${SQLITE3_BIN:=sqlite3}"                       # owner's sqlite3 CLI (override for harness runs)
: "${NODE_BIN:=node}"                             # for parsing the served GET /activity JSON
: "${RESTORE_PICK:=}"                             # copy name to restore; empty = newest

SEP=$(printf '\037')   # unit separator: field delimiter for scratch dumps

# ---------------------------------------------------------------------------
# Output helpers. `expected` prints the tick line the owner compares the
# observation against; `record` appends an owner-record line (counts and
# shapes only).
# ---------------------------------------------------------------------------
phase()    { printf '\n=== %s ===\n' "$*"; }
note()     { printf '  %s\n' "$*"; }
expected() { printf '  [ ] EXPECTED: %s\n' "$*"; }
observed() { printf '  [x] OBSERVED: %s\n' "$*"; }

RECORD_FILE=""
record() {
  if [ -n "$RECORD_FILE" ]; then printf '%s\n' "$*" >> "$RECORD_FILE"; fi
  printf '  [r] RECORD: %s\n' "$*"
}

pause() {
  printf '\n  >> %s\n' "$1"
  printf '     (press ENTER when done to continue, or Ctrl-C to stop)\n'
  IFS= read -r _ || { note "owner stopped the script"; exit 2; }
}

ask() {
  local a=""
  printf '\n  ?? %s [y/N] ' "$1"
  IFS= read -r a || a=""
  case "$a" in
    [yY]*) : ;;
    *) note "owner declined — stopping; nothing was changed by this answer."; exit 2 ;;
  esac
}

# ---------------------------------------------------------------------------
# Pure helpers (no sqlite3, no docker, no fs of the live dirs) — exercised
# by the fixture self-test; kept free of I/O for that reason.
# ---------------------------------------------------------------------------

# Extract name=value from a printed summary line ("events_written" -> "31").
summary_field() {
  printf '%s\n' "$1" | tr ' ' '\n' | sed -n "s/^$2=//p" | head -n 1
}

# Row count of a dump file.
rows_in_dump() {
  if [ ! -s "$1" ]; then echo 0; else wc -l < "$1" | tr -d ' '; fi
}

# diff_rows A B -> number of differing lines (0 means the two dumps agree).
diff_rows() {
  if cmp -s "$1" "$2"; then
    echo 0
  else
    diff "$1" "$2" | grep -c '^[<>]' || true
  fi
}

# Is a file name one of the backup step's OWN files (never counted/pruned
# for anything else)? Reads lines (bare names or "name<TAB>hash" snapshot
# lines) on stdin, prints the matching NAMES only. (grep/sed, not awk: old
# mawk builds lack ERE intervals.)
filter_backup_names() { sed -e $'s/\t.*$//' | grep -E "$BACKUP_NAME_RE" || true; }

# Keep only the "name"-shaped lines (bare or name<TAB>hash) that match the
# own-name pattern, unmodified — the hash column rides along for snapshots.
filter_backup_names_paired() {
  local re=${BACKUP_NAME_RE#'^'}; re=${re%'$'}
  grep -E "^${re}(\$|	)" || true
}

# Number of step-own names in a listing file.
count_backup_names() { filter_backup_names < "$1" | grep -c . || true; }

# Oldest-first order of own names (the name shape makes lexicographic order
# the chronological order — the merged naming decision's pin).
sort_backup_names() { filter_backup_names < "$1" | sort; }
newest_backup_name() { sort_backup_names "$1" | tail -n 1; }

# Names stamped with a given UTC YYYYMMDD prefix (the "fresh dated copies"
# check after today's run).
fresh_names_for_day() { sort_backup_names "$1" | grep -E "^activity-$2T" || true; }

# Hash lines (name + content) of a destination snapshot file, filtered to
# the step's own names, stable-ordered: the AC-3-style before/after pin.
own_hashes() { sort "$1" | filter_backup_names_paired; }

# agreement_counts A B -> "matched differing" on SEP dumps keyed by column
# 1 (per-day tables). Associative-array awk only (no intervals), so old mawk
# builds are safe. A day present on one side only counts as differing.
agreement_counts() {
  awk -F "$SEP" '
    NR == FNR { a[$1] = $0; keys[$1] = 1; next }
    { b[$1] = $0; keys[$1] = 1 }
    END {
      matched = 0; differing = 0
      for (k in keys) {
        if ((k in a) && (k in b)) { if (a[k] == b[k]) matched++; else differing++ }
        else differing++
      }
      printf "%d %d\n", matched, differing
    }' "$1" "$2"
}

# Compare two hash-snapshot dumps: number of differing lines (name or
# content changed, appeared or disappeared). 0 = byte-identical destination.
diff_snapshots() { diff_rows "$1" "$2"; }

# Split a served GET /activity JSON body (saved text file) into per-day
# day|tok-in|tok-out|prompts dump lines (aggregating the API's grouped
# rows). Reads a TEXT file, never a database — pure text parsing.
api_json_daily_dump() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    const body = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    if (!body || !Array.isArray(body.rows)) { process.stderr.write("no rows array\n"); process.exit(1); }
    const sep = String.fromCharCode(31);
    const byDay = new Map();
    for (const r of body.rows) {
      const d = byDay.get(r.day_local) || [0, 0, 0];
      d[0] += Number(r.input_tokens) || 0;
      d[1] += Number(r.output_tokens) || 0;
      d[2] += Number(r.prompt_count) || 0;
      byDay.set(r.day_local, d);
    }
    for (const day of [...byDay.keys()].sort()) {
      const v = byDay.get(day);
      process.stdout.write(day + sep + v[0] + sep + v[1] + sep + v[2] + "\n");
    }
  ' "$1"
}

# The metadata.toolS/tools list of a saved GET /activity body (names of
# tools are vocabulary the repo already commits; values of rows never are).
api_json_tools() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    const body = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const tools = (body && body.metadata && Array.isArray(body.metadata.tools)) ? body.metadata.tools : [];
    process.stdout.write(tools.join(",") + "\n");
  ' "$1"
}

# ---------------------------------------------------------------------------
# Compose + host plumbing.
# ---------------------------------------------------------------------------
run_compose() { ( cd "$DEPLOY_DIR" && docker compose "$@" ); }

# Read one KEY=value from deploy/.env. The VALUES carry host paths, so this
# script only ever puts them in variables — never prints them.
env_value() {
  [ -f "$ENV_FILE" ] || { echo ""; return 0; }
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 \
    | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# sha256 of one file: macOS ships shasum, Linux ships sha256sum.
file_hash() {
  if command -v shasum >/dev/null 2>&1; then
    ( cd "$(dirname "$1")" && shasum -a 256 "$(basename "$1")" | cut -d' ' -f1 )
  else
    sha256sum "$1" | cut -d' ' -f1
  fi
}

# Destination listing (names only, no paths) as a dump file.
list_destination() {
  local dest="$1" out="$2"
  ( cd "$dest" && ls -1 ) > "$out" 2>/dev/null || : > "$out"
}

# Destination listing + hashes snapshot: "name<TAB>sha256" per entry.
snapshot_destination() {
  local dest="$1" out="$2" n
  : > "$out"
  local names; names="$out.names"
  list_destination "$dest" "$names"
  while IFS= read -r n; do
    [ -n "$n" ] || continue
    if [ -f "$dest/$n" ]; then
      printf '%s\t%s\n' "$n" "$(file_hash "$dest/$n")" >> "$out"
    else
      printf '%s\t<dir>\n' "$n" >> "$out"
    fi
  done < "$names"
  sort -o "$out" "$out"
}

check_integrity() {
  local r
  r=$("$SQLITE3_BIN" "$1" 'PRAGMA integrity_check;' 2>/dev/null | head -n 1 || true)
  printf '%s\n' "${r:-unreadable}"
}

# Per-day per-tool totals of a database dump (scratch copies only).
dump_daily() {
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "
    SELECT day_local, COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(prompt_count),0)
    FROM usage_event GROUP BY day_local ORDER BY day_local;"
}

CREATED_SCRATCH=0
cleanup() {
  if [ "$CREATED_SCRATCH" = "1" ] && [ "$KEEP_SCRATCH" != "1" ] && [ -n "${SCRATCH_ABS:-}" ]; then
    rm -rf "$SCRATCH_ABS" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# Phase 1 — pre-flight + the destination check. The variable the RUNBOOK
# names is shown by NAME only; its value never prints.
# ---------------------------------------------------------------------------
BACKUP_DIR=""
phase1_preflight() {
  phase "Phase 1/6 — pre-flight + destination check"

  local missing="" c
  for c in docker "$SQLITE3_BIN" "$NODE_BIN" curl; do
    command -v "$c" >/dev/null 2>&1 || missing="$missing $c"
  done
  if [ -n "$missing" ]; then
    printf 'FATAL: missing required command(s):%s\n' "$missing" >&2
    printf 'Docker Desktop ships docker + the compose plugin; sqlite3 ships with macOS; node ships with the frontend toolchain.\n' >&2
    exit 1
  fi
  if ! command -v shasum >/dev/null 2>&1 && ! command -v sha256sum >/dev/null 2>&1; then
    echo "FATAL: neither shasum nor sha256sum is available for the destination snapshots." >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "FATAL: the docker compose plugin is missing (Docker Desktop ships it)." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "FATAL: the Docker daemon is not reachable — start Docker Desktop." >&2
    exit 1
  fi
  expected "docker, docker compose, sqlite3, node and curl all present"
  observed "required commands present"

  local fx
  fx=$("$SQLITE3_BIN" :memory: "SELECT 1;" 2>/dev/null || true)
  [ "$fx" = "1" ] || { echo "FATAL: sqlite3 does not run simple queries." >&2; exit 1; }

  if [ ! -f "$DEPLOY_DIR/docker-compose.yml" ] || [ ! -f "$ENV_FILE" ]; then
    echo "FATAL: deploy/docker-compose.yml or deploy/.env missing (see deploy/.env.example)." >&2
    exit 1
  fi
  if ! run_compose config -q; then
    echo "FATAL: 'docker compose config' rejects deploy/ — fix deploy/.env per deploy/.env.example first." >&2
    exit 1
  fi
  expected "the compose stack context validates from deploy/ (compose config -q clean)"
  observed "compose context from deploy/ validates"

  # The compose importer must carry the required /backup mount (US-21's
  # contract line in deploy/docker-compose.yml).
  if ! grep -q ':/backup' "$DEPLOY_DIR/docker-compose.yml"; then
    echo "FATAL: the importer has no :/backup mount in deploy/docker-compose.yml — US-21 is not merged on this checkout." >&2
    exit 1
  fi

  local tag
  tag=$(env_value IMAGE_TAG)
  [ -n "$tag" ] || tag=latest
  IMAGE_REF="$IMAGE_NAME:$tag"
  if ! docker image inspect "$IMAGE_REF" >/dev/null 2>&1; then
    printf 'FATAL: image %s is not built — run "docker compose build" in deploy/ first.\n' "$IMAGE_REF" >&2
    exit 1
  fi
  if ! docker volume inspect "$ACTIVITY_VOLUME_NAME" >/dev/null 2>&1; then
    echo "FATAL: the activity-data volume does not exist — bring the stack up at least once (deploy/RUNBOOK.md)." >&2
    exit 1
  fi

  # --- the destination -----------------------------------------------------
  # The runbook's backup section names ONE host-side variable: the required
  # compose mount source. Print the NAME of the variable and the outcome of
  # each check — never the value.
  note "The destination variable the runbook names is $BACKUP_DIR_ENV (compose mount source for"
  note "/backup; the process-side override is ACTIVITY_BACKUP_DIR, never used here)."
  BACKUP_DIR=$(env_value "$BACKUP_DIR_ENV")
  if [ -z "$BACKUP_DIR" ]; then
    printf 'FATAL: %s is unset in deploy/.env — compose refuses an importer run until it is named (runbook: destination section).\n' "$BACKUP_DIR_ENV" >&2
    exit 1
  fi
  if [ ! -d "$BACKUP_DIR" ]; then
    printf 'FATAL: the directory named by %s does not exist — create it (it must live OUTSIDE the %s volume) and rerun.\n' "$BACKUP_DIR_ENV" "$ACTIVITY_VOLUME_NAME" >&2
    exit 1
  fi
  # Outside the compose volume? The volume's own mount point must not be a
  # prefix of the destination path. (Path values stay in variables.)
  local vol_mp
  vol_mp=$(docker volume inspect --format '{{.Mountpoint}}' "$ACTIVITY_VOLUME_NAME" 2>/dev/null || true)
  local outside=1
  if [ -n "$vol_mp" ]; then
    case "$BACKUP_DIR/" in
      "$vol_mp"/*) outside=0 ;;
    esac
  fi
  if [ "$outside" != "1" ]; then
    echo "FATAL: the destination sits INSIDE the $ACTIVITY_VOLUME_NAME volume mount point — NFR-13 requires a host directory outside the live volume; fix $BACKUP_DIR_ENV in deploy/.env." >&2
    exit 1
  fi
  # Inside the repository checkout? Warn (a committed scratch dir would leak
  # backup bytes into git); owner decides.
  case "$BACKUP_DIR/" in
    "$REPO_ROOT"/*)
      note "NOTE: the destination lives inside this repository checkout — legal for the pass but"
      note "outside the .gitignore rules it will read as untracked clutter; consider moving it."
      ;;
  esac
  expected "the destination named by $BACKUP_DIR_ENV exists and sits OUTSIDE the $ACTIVITY_VOLUME_NAME volume (checked; value never printed)"
  observed "$BACKUP_DIR_ENV resolves to an existing directory outside the compose volume"
  ask "Confirm $BACKUP_DIR_ENV points at YOUR chosen host directory (outside the compose volume) — proceed?"

  # Nightly-window discipline: this pass runs importer commands like the
  # US-14 wrapper does; the deliberate failure run must not collide with it.
  local mins
  mins=$(( 10#$(TZ=Asia/Singapore date +%H) * 60 + 10#$(TZ=Asia/Singapore date +%M) ))
  if [ "$mins" -lt "$DAILY_WINDOW_WARN_MINUTES" ] || \
     [ "$mins" -ge $((1440 - DAILY_WINDOW_WARN_MINUTES)) ]; then
    note "WARNING: it is $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore — inside the minutes around the"
    note "US-14 nightly run (deploy/run-import.sh). The single-daily-window runs and this pass would"
    note "compete as importer runs; the runbook says on-demand importer runs go OUTSIDE that window."
    ask "Confirm the nightly import job is NOT running right now and continue anyway?"
  else
    observed "current time $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore sits outside the ±${DAILY_WINDOW_WARN_MINUTES}-minute nightly window"
  fi

  # Scratch dir.
  if [ -e "$SCRATCH_ABS" ]; then
    printf 'FATAL: the scratch path %s already exists — remove it or set SCRATCH_DIR elsewhere.\n' "$SCRATCH_REL" >&2
    exit 1
  fi
  mkdir -p "$SCRATCH_ABS"
  CREATED_SCRATCH=1
  RECORD_FILE="$SCRATCH_ABS/US-21-owner-record.txt"
  : > "$RECORD_FILE"
  record "setup: scratch $SCRATCH_REL created for listings/checks/restore-copy (removed at exit unless KEEP_SCRATCH=1)"
  record "phase1: destination = the directory named by $BACKUP_DIR_ENV (existing, outside the $ACTIVITY_VOLUME_NAME volume)"
  ask "Pre-flight looks right — proceed to a successful daily import?"
}

# ---------------------------------------------------------------------------
# Phase 2 — one successful import run (the runbook's daily command through
# the compose importer), then the destination listing: fresh dated copies,
# count bounded at SEVEN (owner history ≥ 8 runs included — the observed
# count is what gets recorded).
# ---------------------------------------------------------------------------
BEFORE_COUNT=0
AFTER_COUNT=0
IMPORT_LINE=""
phase2_successful_run_and_listing() {
  phase "Phase 2/6 — one successful import, then the destination listing"

  local snap_before="$SCRATCH_ABS/dest.before"
  snapshot_destination "$BACKUP_DIR" "$snap_before"
  BEFORE_COUNT=$(count_backup_names "$snap_before")

  expected "one daily import through the compose importer exits 0 with an import:success line (the runbook's single daily command)"
  note "The command is deploy/RUNBOOK.md's 'Run the daily import' (default compose command):"
  note "  docker compose run --rm importer"
  note "(its post-commit backup step writes exactly one verified copy to /backup"
  note " — your $BACKUP_DIR_ENV directory — through SQLite's own online-backup route)."
  ask "Run the daily import via the compose importer service now?"

  local LOG code=0
  LOG="$SCRATCH_ABS/import.log"
  run_compose run -T --rm importer > "$LOG" 2>&1 || code=$?
  IMPORT_LINE=$(grep -E '^import:(success|failed)' "$LOG" | tail -n 1 || true)
  [ -n "$IMPORT_LINE" ] || IMPORT_LINE="(no summary line — see $SCRATCH_REL/import.log)"
  expected "exit 0 with the one sanitised summary line (counts and dates only)"
  observed "import exit=$code; line:"
  note "      $IMPORT_LINE"
  if [ "$code" != "0" ]; then
    echo "FATAL: the daily import failed (exit $code) — AC-6's listing check needs a SUCCESSFUL run first; fix the cause and rerun." >&2
    exit 1
  fi
  # The backup step's own signals on the line (AC-4 shapes): a backups_failed
  # token here means the copy could not be written — record, do not proceed.
  local bfailed
  bfailed=$(summary_field "$IMPORT_LINE" backups_failed); [ -n "$bfailed" ] || bfailed=0
  if [ "$bfailed" != "0" ]; then
    observed "the line carries backups_failed=$bfailed (backup_failure kind: $(summary_field "$IMPORT_LINE" backup_failure))"
    note "  The copy step reported a failure (the import still committed, exit 0 — AC-4's"
    note "  succeed-with-signal). AC-6 cannot be recorded while the destination gets no copies:"
    note "  fix the destination and rerun this phase."
    exit 1
  fi

  local snap_after="$SCRATCH_ABS/dest.after"
  snapshot_destination "$BACKUP_DIR" "$snap_after"
  AFTER_COUNT=$(count_backup_names "$snap_after")
  local today fresh
  today=$(date -u +%Y%m%d)
  fresh=$(fresh_names_for_day "$snap_after" "$today" | grep -c . || true)

  expected "fresh dated copies of today's run appear; the step-own count is bounded at $RETENTION"
  observed "step-own copies before=$BEFORE_COUNT after=$AFTER_COUNT; today-stamped copies=$fresh"
  if [ "$AFTER_COUNT" -gt "$RETENTION" ]; then
    observed "step-own count $AFTER_COUNT EXCEEDS the $RETENTION cap — AC-6's retention check FAILS (record the number)"
    record "phase2: retention FAIL — $AFTER_COUNT own-named copies under the destination (> $RETENTION)"
  elif [ "$AFTER_COUNT" -le "$RETENTION" ] && [ "$BEFORE_COUNT" -ge "$RETENTION" ]; then
    observed "owner already had $BEFORE_COUNT runs: still $AFTER_COUNT after the eighth+ run — oldest pruned, newest present (bounded at $RETENTION)"
    record "phase2: retention PASS — observed count $AFTER_COUNT (≤ $RETENTION) after a run on top of $BEFORE_COUNT existing copies"
  else
    record "phase2: retention PASS — observed count $AFTER_COUNT (≤ $RETENTION) after the successful run"
  fi
  local newest
  newest=$(newest_backup_name "$snap_after")
  if [ -n "$newest" ] && printf '%s\n' "$snap_after" | filter_backup_names_paired | grep -q "^$newest"$'\t'; then
    observed "the newest copy (name shape activity-<UTC date-time>-<run id>.db) is present: $newest"
  fi
  # Foreign (not-the-step's-own) destination entries: listed for context,
  # never counted, pruned or opened (comm on name lists — no awk intervals).
  local foreign all_names own_names
  all_names="$SCRATCH_ABS/dest.after.allnames"; own_names="$SCRATCH_ABS/dest.after.ownnames"
  cut -f1 "$snap_after" | sort > "$all_names"
  sort_backup_names "$snap_after" > "$own_names"
  foreign=$(comm -23 "$all_names" "$own_names" | grep -c . || true)
  note "  (non-own entries in the destination, excluded from every count above: $foreign)"
  record "phase2: daily import exit=0; destination listing: own=$AFTER_COUNT fresh-today=$fresh foreign=$foreign"
  ask "Listing recorded — proceed to the per-copy integrity checks?"
}

# ---------------------------------------------------------------------------
# Phase 3 — PRAGMA integrity_check ok on each dated copy. The destination
# files are only COPIED (never opened by SQLite in place); every check reads
# a scratch copy (copy-before-read, ADR-6).
# ---------------------------------------------------------------------------
phase3_integrity_each_copy() {
  phase "Phase 3/6 — PRAGMA integrity_check ok on each dated copy"
  mkdir -p "$SCRATCH_ABS/checks"
  local ok=0 bad=0 n line name
  while IFS= read -r line; do
    name=$(printf '%s' "$line" | cut -f1)
    filter_backup_names_paired <<< "$line" | grep -q . || continue
    cp "$BACKUP_DIR/$name" "$SCRATCH_ABS/checks/$name" 2>/dev/null || { note "  copy of $name failed"; bad=$((bad+1)); continue; }
    # The step deletes the copy's own sidecars after its gate; carry any
    # that exist for a faithful read.
    [ -f "$BACKUP_DIR/$name-wal" ] && cp "$BACKUP_DIR/$name-wal" "$SCRATCH_ABS/checks/$name-wal" 2>/dev/null || true
    local r
    r=$(check_integrity "$SCRATCH_ABS/checks/$name")
    if [ "$r" = "ok" ]; then
      observed "copy $name: PRAGMA integrity_check = ok"
      ok=$((ok+1))
    else
      observed "copy $name: PRAGMA integrity_check = $r — FAIL (record it; the step's own gate should have unlinked a bad copy)"
      bad=$((bad+1))
    fi
  done < <(filter_backup_names < "$SCRATCH_ABS/dest.after")
  expected "every dated copy opens with PRAGMA integrity_check = ok"
  observed "integrity: ok=$ok fail=$bad across $((ok+bad)) dated copies"
  if [ "$bad" != "0" ]; then
    record "phase3: integrity FAIL on $bad of $((ok+bad)) copies — AC-6 cannot be recorded until explained"
    ask "A copy failed integrity. Inspect the output above, note an explanation for the record, and continue?"
  else
    record "phase3: integrity ok on all $ok dated copies (checked on scratch copies; destination untouched)"
  fi
  ask "Integrity recorded — proceed to the restore-through-runbook check?"
}

# ---------------------------------------------------------------------------
# Phase 4 — restore-through-runbook, AC-6 shape: copy one backup over a
# FRESH SCRATCH activity.db, and compare its per-day sums against the served
# GET /activity figures (runbook's loopback curl). Agreement numbers only.
# ---------------------------------------------------------------------------
AGREE_DAYS=0
DIFF_DAYS=0
phase4_restore_and_agreement() {
  phase "Phase 4/6 — restore one copy over a scratch db; served figures vs the copy's sums"
  mkdir -p "$SCRATCH_ABS/restore"
  local snap="$SCRATCH_ABS/dest.after" chosen
  chosen="$RESTORE_PICK"
  if [ -z "$chosen" ]; then
    chosen=$(newest_backup_name "$snap")
    note "No RESTORE_PICK set — using the NEWEST copy (the runbook lets you choose any verified copy;"
    note " older copies legitimately serve older figures, then record the explanation yourself)."
  fi
  if [ -z "$chosen" ] || ! printf '%s\n' "$chosen" | grep -Eq "$BACKUP_NAME_RE"; then
    echo "FATAL: no valid copy name to restore (RESTORE_PICK or the newest own-name)." >&2
    exit 1
  fi
  # The script NEVER replaces the live activity.db: the restore lands on a
  # fresh scratch file. (The full live restore stays the owner's deliberate
  # four-step runbook act, section "Restoring a copy".)
  rm -f "$SCRATCH_ABS/restore/activity.db" "$SCRATCH_ABS/restore/activity.db-wal" "$SCRATCH_ABS/restore/activity.db-shm"
  cp "$BACKUP_DIR/$chosen" "$SCRATCH_ABS/restore/activity.db"
  [ -f "$BACKUP_DIR/$chosen-wal" ] && cp "$BACKUP_DIR/$chosen-wal" "$SCRATCH_ABS/restore/activity.db-wal" || true
  expected "the restored scratch copy answers PRAGMA integrity_check = ok"
  local ig; ig=$(check_integrity "$SCRATCH_ABS/restore/activity.db")
  observed "restored scratch copy ($chosen): integrity = $ig"
  [ "$ig" = "ok" ] || { echo "FATAL: scratch restore unreadable." >&2; exit 1; }

  # Query the restored copy's own per-day sums.
  dump_daily "$SCRATCH_ABS/restore/activity.db" > "$SCRATCH_ABS/restore.daily"

  # Serve-or-query: the runbook's verification command shape (loopback api).
  local port body code=0
  port=$(env_value API_PORT); [ -n "$port" ] || port="$API_PORT_DEFAULT"
  body="$SCRATCH_ABS/api.activity.json"
  note "Querying the api per the runbook's verify step:"
  note "  curl -s \"http://127.0.0.1:<API_PORT>/activity\"   (status and counts only)"
  curl -s -o "$body" -w '%{http_code}' "http://127.0.0.1:$port/activity" > "$SCRATCH_ABS/api.code" || code=$?
  local status; status=$(cat "$SCRATCH_ABS/api.code" 2>/dev/null || echo "000")
  if [ "$code" != "0" ] || [ "$status" != "200" ]; then
    observed "GET /activity answered '$status' (curl exit $code) — bring the api up per the runbook ('docker compose up -d api') and rerun this phase"
    record "phase4: served comparison NOT RUN (GET /activity status $status)"
    ask "Serve leg not available — note it and proceed to the failed-run check?"
    return 0
  fi
  local tools; tools=$(api_json_tools "$body")
  note "  (served metadata.tools: $tools — names the repo already commits)"
  api_json_daily_dump "$body" > "$SCRATCH_ABS/api.daily"

  # Compare: day | tok-in | tok-out | prompts on both sides.
  local agree_line days_r
  agree_line=$(agreement_counts "$SCRATCH_ABS/restore.daily" "$SCRATCH_ABS/api.daily")
  days_r=$(rows_in_dump "$SCRATCH_ABS/restore.daily")
  AGREE_DAYS=${agree_line%% *}
  DIFF_DAYS=${agree_line##* }
  if [ "$DIFF_DAYS" = "0" ]; then
    observed "served GET /activity per-day figures EQUAL the restored copy's own sums ($AGREE_DAYS days, 0 differing)"
  else
    observed "per-day figures: $AGREE_DAYS agreeing days, $DIFF_DAYS differing days (of $(rows_in_dump "$SCRATCH_ABS/api.daily") served days)"
    note "  restored copy side:"; tr '\037' '|' < "$SCRATCH_ABS/restore.daily" | sed 's/^/    /' || true
    note "  served side:";        tr '\037' '|' < "$SCRATCH_ABS/api.daily"      | sed 's/^/    /' || true
    note "  (a pre-selected OLDER copy legitimately serves older figures — record"
    note "   the explanation; the NEWEST copy must agree unless an import ran since)"
    ask "Inspect the two tables and confirm you have noted an explanation for the record. (press ENTER)"
  fi
  # The runbook's second verify leg — the import_run tail via a read-only
  # one-shot (statuses only; the runbook's exact command shape).
  local tail_log="$SCRATCH_ABS/import-run.tail" tail_statuses
  tail_statuses=$(run_compose run -T --rm importer node -e \
    "const D=require('better-sqlite3');const db=new D('/data/activity.db',{readonly:true});console.log(db.prepare('SELECT id, started_at, status FROM import_run ORDER BY id DESC LIMIT 5').all().map(r=>r.status).join(','));db.close()" \
    2>/dev/null | tail -n 1 || true)
  [ -n "$tail_statuses" ] && printf '%s\n' "$tail_statuses" > "$tail_log" || : > "$tail_log"
  note "  (import_run tail statuses: $(tr ',' ' ' < "$tail_log" || true) — the runbook's verify step)"
  record "phase4: restored $chosen to scratch (integrity ok); served GET /activity vs copy per-day sums: $AGREE_DAYS agreeing days, $DIFF_DAYS differing days"
  ask "Agreement recorded — proceed to the deliberately failed run?"
}

# ---------------------------------------------------------------------------
# Phase 5 — one deliberately failed run (the --fail-after seam through the
# compose importer — the spec task-9 injection). The destination must be
# byte-identical across it: no new copy, no pruned copy, no touched names.
# ---------------------------------------------------------------------------
phase5_failed_run_untouched() {
  phase "Phase 5/6 — deliberately failed run: destination byte-identical"

  local OPENCODE_DB AGENT_DB
  OPENCODE_DB=$(env_value OPENCODE_DB_FILENAME); [ -n "$OPENCODE_DB" ] || OPENCODE_DB=opencode.db
  AGENT_DB=$(env_value AGENT_TOOL_DB_FILENAME)
  if [ -z "$AGENT_DB" ]; then
    echo "FATAL: AGENT_TOOL_DB_FILENAME unset in deploy/.env — the daily command's second --db cannot resolve." >&2
    exit 1
  fi
  local snap1="$SCRATCH_ABS/dest.fail.before" snap2="$SCRATCH_ABS/dest.fail.after"
  snapshot_destination "$BACKUP_DIR" "$snap1"

  expected "a failed run exits non-zero and the destination listing + hashes are byte-identical across it"
  note "The injection is the merged documented seam, run like deploy/RUNBOOK.md's daily"
  note "command with the extra flag (the spec's task-9 shape):"
  note "  docker compose run --rm importer node dist/import/cli.js \\"
  note "    --tool opencode --db /tool-data/opencode/$OPENCODE_DB \\"
  note "    --tool agent-tool --db /tool-data/agent/$AGENT_DB --fail-after $FAIL_AFTER_ROWS"
  note "It aborts BEFORE the commit, so the backup step never runs — AC-3's guarantee"
  note "structurally: nothing may be created, pruned or touched in the destination."
  ask "Run the deliberately failed import now?"

  local LOG code=0
  LOG="$SCRATCH_ABS/import-failed.log"
  run_compose run -T --rm importer node dist/import/cli.js \
    --tool opencode --db "/tool-data/opencode/$OPENCODE_DB" \
    --tool agent-tool --db "/tool-data/agent/$AGENT_DB" \
    --fail-after "$FAIL_AFTER_ROWS" \
    > "$LOG" 2>&1 || code=$?
  local fline
  fline=$(grep -E '^import:(success|failed)' "$LOG" | tail -n 1 || true)
  [ -n "$fline" ] || fline="(no summary line — see $SCRATCH_REL/import-failed.log)"
  expected "the run failed (non-zero exit) with an import:failed line carrying NO backups_failed token"
  observed "failed run exit=$code; line:"
  note "      $fline"
  local bf
  bf=$(summary_field "$fline" backups_failed); [ -n "$bf" ] || bf=0
  if [ "$code" = "0" ]; then
    observed "the run exited 0 — --fail-after did NOT fail it (rows in the window < $FAIL_AFTER_ROWS? raise FAIL_AFTER_ROWS and rerun)"
    record "phase5: NOT RUN — the injected failure did not fail the run (exit 0)"
    return 0
  fi
  if [ "$bf" != "0" ]; then
    observed "the FAILED line carries backups_failed=$bf — the backup token rode a failed run (AC-7 pin violation — record it)"
  fi

  snapshot_destination "$BACKUP_DIR" "$snap2"
  local n
  n=$(diff_snapshots "$snap1" "$snap2")
  if [ "$n" = "0" ]; then
    observed "destination byte-identical across the failed run ($(count_backup_names "$snap1") own copies — no new, no pruned, no touched)"
    record "phase5: failed run exit=$code left the destination byte-identical ($(count_backup_names "$snap1") own copies; listing+hashes diff = 0)"
  else
    observed "destination CHANGED across the failed run ($n differing lines) — record the diff below (NFR-12 violation)"
    diff "$snap1" "$snap2" | sed 's/^/    /' || true
    record "phase5: failed run CHANGED the destination ($n differing lines) — AC-6's untouched guarantee FAILS"
    ask "Inspect the diff and confirm you have noted it for the record. (press ENTER)"
  fi
  ask "Failed-run guarantee recorded — proceed to the final summary?"
}

# ---------------------------------------------------------------------------
# Phase 6 — the checklist to copy into the US-21 story file's record.
# Agreements, statuses, counts and numbers only — never values.
# ---------------------------------------------------------------------------
phase6_summary() {
  phase "Phase 6/6 — owner record (copy these lines into the US-21 story's record)"
  note "All lines below are agreements/counts/numbers (AC-6: agreement, counts and shapes only)."
  note "Do NOT copy host paths, row values or foreign destination names into the story file."
  printf -- '---------------------------------------------------------------\n'
  cat "$RECORD_FILE" 2>/dev/null || note "(record file empty)"
  printf -- '---------------------------------------------------------------\n'
  note "Suggested AC-6 verdicts to write down:"
  note "  - destination (the $BACKUP_DIR_ENV directory, outside the volume): listing bounded at $RETENTION"
  note "  - per-copy PRAGMA integrity_check: ok on every dated copy (see phase3 RECORD line)"
  note "  - restore-through-runbook (over a scratch db): served GET /activity per-day figures vs the"
  note "    restored copy's sums — $AGREE_DAYS agreeing / $DIFF_DAYS differing days (see phase4)"
  note "  - one deliberately failed run (--fail-after): destination byte-identical (see phase5)"
  note "Reminder: the copy NAMES printed above are the step's own contract shape"
  note "(activity-<UTC date-time>-<run id>.db) — safe to quote; nothing else is."
  if [ "$KEEP_SCRATCH" = "1" ]; then
    note "KEEP_SCRATCH=1 — scratch dir $SCRATCH_REL was left in place. Delete it when done."
  fi
}

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
SCRATCH_ABS="$SCRATCH_DIR"
case "$SCRATCH_ABS" in
  /*) : ;;
  *) SCRATCH_ABS="$REPO_ROOT/$SCRATCH_DIR" ;;
esac
SCRATCH_REL="$SCRATCH_DIR"

main() {
  printf 'US-21 owner acceptance run — verified backup copies outside the volume (retention, integrity, restore agreement, failed-run untouched).\n'
  printf 'Working from this repository checkout; only repo-relative paths are shown.\n'

  phase1_preflight
  phase2_successful_run_and_listing
  phase3_integrity_each_copy
  phase4_restore_and_agreement
  phase5_failed_run_untouched
  phase6_summary

  printf '\nOwner script complete — record the [r] lines in the US-21 story file (sprint-7 §Manual gate records mirrors it).\n'
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
