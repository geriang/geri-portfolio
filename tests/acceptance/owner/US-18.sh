#!/usr/bin/env bash
#
# tests/acceptance/owner/US-18.sh — owner-run acceptance script for
# US-18 (Chat-tool adapter), AC-9: the Manual (user) host pass — the probe
# snapshot FIRST, then the import into a FRESH scratch activity.db, counts
# and shapes only.
#
# HOW TO RUN
#   From the repository root, on the owner's host (Docker Desktop running,
#   both tools idle for the session):
#       bash tests/acceptance/owner/US-18.sh
#   The script pauses at every phase for the owner to confirm; nothing runs
#   without a confirmation. Optional environment overrides: SCRATCH_DIR,
#   KEEP_SCRATCH=1, WINDOW_DAYS, NFR3_BUDGET_SECONDS, DAILY_WINDOW_WARN_MINUTES,
#   CHAT_DB_FILENAME, and the probe-vocabulary variables below.
#
# WHAT IT DOES / DOES NOT TOUCH
#   - The Chat-tool's LIVE database is only ever READ as a scratch copy: the
#     main file + its -wal/-shm sidecars are copied out of the named volume
#     into the scratch dir by a one-shot container (copy-before-read, ADR-6);
#     every probe below opens only the copies.
#   - The import writes to a FRESH scratch activity.db (ACTIVITY_DB_PATH is
#     overridden to the scratch dir for this run only) — never the live
#     activity-data volume file.
#   - The compose importer's US-21 backup mount is redirected to a scratch
#     sub-directory for this run (via a scratch copy of deploy/.env with only
#     ACTIVITY_BACKUP_DIR_HOST changed), so the pass cannot leave a backup
#     copy of the scratch database in the owner's real backup destination.
#   - The live activity.db, the tools' databases and the repo's rules config
#     are never written. Nothing outside the scratch dir is ever deleted.
#   - PROBE SNAPSHOT FIRST: the import phase refuses to run until the probe
#     snapshot has been taken and recorded (an events_seen=0 run, or any
#     import-before-probe ordering, is never recordable as passing).
#
# REPORTED FIGURES ARE OWNER-RECORDED
#   Every figure printed and recorded is a count, a status, a date or a
#   percentage — counts and shapes only (AC-9 wording). No message content,
#   no model strings, no host paths and no config values ever reach the
#   printed record; the scratch copies are working files only and are never
#   committed (KEEP_SCRATCH=1 leaves them — delete them when done).
#
# Derived from:
#   docs/product/stories/US-18-chat-tool-adapter.md   (AC-9)
#   docs/specs/us-18-chat-tool-adapter.md             (task 9: the probe
#       commands, the fresh-scratch-activity.db import, the success-line
#       suffixes tokens_missing=/usage_skipped=, the D-T1 chains)
#   deploy/docker-compose.yml, deploy/.env.example, deploy/RUNBOOK.md
#       (compose importer service; dist/import/cli.js entry point = the
#        import:usage npm script's command; the ${ACTIVITY_BACKUP_DIR_HOST}
#        :/backup mount this script redirects)
#   docs/product/sprints/sprint-5.md + sprint-6.md §Manual gate records
#       (the US-26/US-27 pass shape this pass mirrors: probe table, import
#        line, wall time against NFR-3's one-minute budget)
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
# leaves it for inspection — it holds copies of live data, never commit it).
: "${SCRATCH_DIR:=.us18-scratch}"
: "${KEEP_SCRATCH:=0}"

# Compose contract (mirror of deploy/docker-compose.yml + .env.example).
: "${IMAGE_NAME:=activity-heatmap-api}"
: "${ACTIVITY_VOLUME_NAME:=activity-data}"        # compose top-level volume
: "${ACTIVITY_DB_PATH_DEFAULT:=/data/activity.db}"
: "${CHAT_TOOL_NAME:=chat-tool}"                  # tool label in usage_event

# Import window: wide enough to cover the Chat-tool's retained history so
# the probe-vs-imported comparison sees every day; the pass itself pins the
# comparison inside the window the run reports (window= off the line).
: "${WINDOW_DAYS:=400}"
: "${NFR3_BUDGET_SECONDS:=60}"                    # NFR-3 daily budget
: "${DETACHED_SNAPSHOT_SECONDS:=120}"
: "${DAILY_WINDOW_WARN_MINUTES:=45}"              # warn band around US-14 nightly run (SGT midnight)
: "${SQLITE3_BIN:=sqlite3}"                       # owner's sqlite3 CLI (override for harness runs)

# Chat-tool probe vocabulary — the physical names the design pins from the
# git-ignored US-1 §3.2 inventory (table chat_message; the adapter resolves
# roles through candidate chains, so override here if a deployment presents
# different names). CHAT_DB_FILENAME: the database file name inside the
# named volume; empty = auto-detect the single *.db file there.
: "${CHAT_DB_FILENAME:=}"
: "${CHAT_MESSAGE_TABLE:=chat_message}"
: "${CHAT_COL_INSTANT:=created_at}"
: "${CHAT_COL_ROLE:=role}"
: "${CHAT_COL_USAGE:=usage}"
: "${CHAT_COL_MODEL:=model_id}"
# D-T1 chains (first usable key wins), as frozen in the merged map module.
: "${CHAT_INPUT_KEYS:=prompt_tokens,input_tokens,prompt_eval_count,prompt_token}"
: "${CHAT_OUTPUT_KEYS:=completion_tokens,output_tokens,eval_count,response_tokens,response_token}"
: "${CHAT_CACHE_KEYS:=prompt_cache_hit_tokens,prompt_cache_miss_tokens}"
# Key-variant markers for the "both recorded key-set variants" census.
: "${CHAT_OPENAI_KEYS:=prompt_tokens,completion_tokens}"
: "${CHAT_OLLAMA_KEYS:=prompt_eval_count,eval_count}"
# Epoch-milliseconds threshold for the instant-magnitude census (D-OQ-3).
: "${MS_SCALE_THRESHOLD:=100000000000}"

: "${UNCATEGORISED:=Uncategorised}"               # classifier fallback (committed config)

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
# Pure helpers (no sqlite3, no docker) — exercised by the fixture self-test;
# kept free of I/O for that reason.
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

# Keep selected columns of a SEP-separated dump, IN THE ORDER GIVEN (plain
# cut would re-sort field numbers, which the (day, cache-aug-in, out)
# comparison needs). Argument is a cut -f style list, e.g. "1,4,3".
cut_dump() {
  awk -F "$SEP" -v OFS="$SEP" -v f="$2" '
    BEGIN { n = split(f, a, ",") }
    { s = $a[1]; for (i = 2; i <= n; i++) s = s OFS $a[i]; print s }
  ' "$1"
}

# "Uncategorised" share (percent, 2dp) over the LAST dump field.
share_from_dump() {
  awk -F "$SEP" -v u="$UNCATEGORISED" '
    { t++; if ($NF == u) c++ }
    END { if (t == 0) { printf "0.00"; exit } printf "%.2f", 100 * c / t }
  ' "$1"
}

# Guard identifiers interpolated into probe SQL (defence in depth; the
# defaults are the names the design pins from the US-1 §3.2 inventory).
valid_ident() {
  case "$1" in
    '') return 1 ;;
    [A-Za-z_]*) case "$1" in *[!A-Za-z0-9_]*) return 1 ;; esac; return 0 ;;
    *) return 1 ;;
  esac
}

# Guard JSON key names before SQL interpolation: plain identifier only.
valid_key() { valid_ident "$1"; }

# Guard ISO instants taken from the printed summary line before SQL use.
valid_instant() {
  case "$1" in
    '') return 1 ;;
    *[!0-9TZ:.+-]*) return 1 ;;
  esac
  return 0
}

# Guard the chat database file name (no path separators, no dots beyond the
# extension); it comes from the owner's override or from listing the volume.
valid_filename() {
  case "$1" in
    '') return 1 ;;
    */* | .* | *[!A-Za-z0-9._-]*) return 1 ;;
  esac
  return 0
}

# Comma-separated key list -> space-separated tokens.
split_keys() { printf '%s\n' "$1" | tr ',' ' '; }

# ---------------------------------------------------------------------------
# SQL expression builders — every json_extract is CASE-guarded by json_valid
# so a malformed-usage row (the adapter's usage-skipped shape) yields NULL
# instead of erroring the whole probe; NULL contributes 0 to the sums, which
# is exactly what a skipped row imports as (nothing).
# ---------------------------------------------------------------------------
jx() { # $1 = column, $2 = JSON key  -> guarded scalar extract
  printf 'CASE WHEN json_valid(%s)=1 THEN json_extract(%s, '"'"'$.%s'"'"') END' "$1" "$1" "$2"
}

# COALESCE over the guarded chain, defaulting to 0 (the spec task-9 probe
# shape; first usable key wins, exactly like the merged chains).
chain_expr() { # $1 = column, rest = keys
  local col="$1"; shift
  local expr="COALESCE(" k
  for k in "$@"; do expr="$expr$(jx "$col" "$k"),"; done
  printf '%s,0)' "${expr%,}"
}

# Normalised epoch-seconds instant: TEXT passes through unixepoch (an
# unusable string yields NULL — the adapter's unresolved-instant skip),
# INTEGER/REAL above the ms threshold is read as milliseconds, otherwise as
# seconds (the magnitude census in phase 3 shows which case the live db uses).
ins_expr() { # $1 = column
  local c="$1"
  printf "CASE WHEN typeof(%s) = 'text' THEN unixepoch(%s)" "$c" "$c"
  printf " WHEN typeof(%s) IN ('integer','real') AND abs(%s) >= %s THEN %s / 1000.0" "$c" "$c" "$MS_SCALE_THRESHOLD" "$c"
  printf " WHEN typeof(%s) IN ('integer','real') THEN %s * 1.0 END" "$c" "$c"
}

# D-P1 prompt rule: user-role row -> 1; unusable role (NULL/non-text/blank)
# -> the default-with-signal 1; every other usable role -> 0.
user_row_expr() { printf "CASE WHEN lower(trim(%s)) = 'user' THEN 1 ELSE 0 END" "$CHAT_COL_ROLE"; }
defaulted_row_expr() { printf "CASE WHEN %s IS NULL OR typeof(%s) <> 'text' OR trim(%s) = '' THEN 1 ELSE 0 END" "$CHAT_COL_ROLE" "$CHAT_COL_ROLE" "$CHAT_COL_ROLE"; }

# Cache-pair auxiliary column: the pair is summed ONLY when the whole input
# chain is empty (D-T1), so it lives inside COALESCE after the chain.
aux_in_expr() { # $1 = column, rest = input keys; uses CHAT_CACHE_KEYS
  local col="$1"; shift
  local cache="CASE WHEN json_valid($col)=1 THEN (COALESCE($(jx "$col" "${_u18_cache1}"),0) + COALESCE($(jx "$col" "${_u18_cache2}"),0)) END"
  local expr="COALESCE(" k
  for k in "$@"; do expr="$expr$(jx "$col" "$k"),"; done
  printf '%s,%s,0)' "${expr%,}" "$cache"
}

# ---------------------------------------------------------------------------
# Compose plumbing.
# ---------------------------------------------------------------------------
run_compose() { ( cd "$DEPLOY_DIR" && docker compose "$@" ); }

# Read one KEY=value from deploy/.env. The VALUES carry host paths and
# account-bearing names, so this script only ever puts them in variables.
env_value() {
  [ -f "$ENV_FILE" ] || { echo ""; return 0; }
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 \
    | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

CREATED_SCRATCH=0
cleanup() {
  if [ "$CREATED_SCRATCH" = "1" ] && [ "$KEEP_SCRATCH" != "1" ] && [ -n "${SCRATCH_ABS:-}" ]; then
    rm -rf "$SCRATCH_ABS" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# Probe functions — each prints its dump on stdout; the phases redirect into
# scratch files. Every one of them opens ONLY the scratch COPY of the live
# Chat-tool database (phase 2 made it); the named volume is never opened by
# SQLite (copy-before-read, ADR-6).
# ---------------------------------------------------------------------------

# AC-9 probe item 1 — message-row count.
probe_row_count() {
  "$SQLITE3_BIN" "$1" "SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE;"
}

# AC-9 probe item 2 — usage-column typeof() census: storage class | rows.
probe_usage_census() {
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" \
    "SELECT typeof($CHAT_COL_USAGE), COUNT(*) FROM $CHAT_MESSAGE_TABLE GROUP BY 1 ORDER BY 2 DESC;"
}

# AC-9 probe item 3 — both key-variant counts (OpenAI-style vs Ollama-style
# markers per D-T1) plus the json_valid census the typeof line complements.
probe_key_variants() {
  local db="$1" oa ol
  oa=$(disjunction "$CHAT_COL_USAGE" $U18_OPENAI_KEYS)
  ol=$(disjunction "$CHAT_COL_USAGE" $U18_OLLAMA_KEYS)
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "
    SELECT
      (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE json_valid($CHAT_COL_USAGE) = 1),
      (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE json_valid($CHAT_COL_USAGE) = 1 AND ($oa)),
      (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE json_valid($CHAT_COL_USAGE) = 1 AND ($ol)),
      (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE $CHAT_COL_USAGE IS NOT NULL AND json_valid($CHAT_COL_USAGE) = 0),
      (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE $CHAT_COL_USAGE IS NULL);"
}
# OR-disjunction of guarded "key IS NOT NULL" tests over a key list.
disjunction() {
  local col="$1"; shift
  local expr="" k
  for k in "$@"; do
    expr="$expr${expr:+ OR }$(jx "$col" "$k") IS NOT NULL"
  done
  printf '%s' "${expr:-0}"
}

# AC-9 probe item 4 — distinct model-reference shapes: distinct count + the
# brace-guard count (must be 0 — a brace would have become MODEL_FALLBACK)
# + rows whose model is absent/blank (the adapter's resolveModel skip).
probe_model_shapes() {
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "
    SELECT COUNT(DISTINCT $CHAT_COL_MODEL),
           (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE $CHAT_COL_MODEL LIKE '%{%'),
           (SELECT COUNT(*) FROM $CHAT_MESSAGE_TABLE WHERE $CHAT_COL_MODEL IS NULL OR trim(CASE WHEN typeof($CHAT_COL_MODEL) = 'text' THEN $CHAT_COL_MODEL END) = '')
    FROM $CHAT_MESSAGE_TABLE;"
}

# Instant-shape/magnitude census (spec OQ-3 self-check): storage class and
# epoch-scale bucket | rows. Not an AC-9 item; it explains the probe's day
# bucketing and catches a milliseconds surprise before the comparison does.
probe_instant_census() {
  local c="$CHAT_COL_INSTANT"
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "
    SELECT CASE
             WHEN $c IS NULL THEN 'null'
             WHEN typeof($c) = 'text' THEN 'text'
             WHEN typeof($c) = 'blob' THEN 'blob'
             WHEN abs($c) >= 100000000000000 THEN 'suspicious-scale'
             WHEN abs($c) >= $MS_SCALE_THRESHOLD THEN 'epoch-ms'
             WHEN abs($c) < 1000000000 THEN 'pre-2001-scale'
             ELSE 'epoch-seconds'
           END, COUNT(*)
    FROM $CHAT_MESSAGE_TABLE GROUP BY 1 ORDER BY 2 DESC;"
}

# AC-9 probe item 5 — row-level per-day token sums read straight from the
# copy: day | tok-in | tok-out | tok-in(cache-aug) | user-rows | defaulted-
# rows | rows. "Row-level" is the US-26/US-27 pass table: every source row
# lands on its own SGT day; nothing is folded. Rows with no usable instant
# are excluded (the adapter cannot store them; the census above counted
# them). Optional args 2/3 add the import window's instant filter.
probe_daily() {
  local db="$1" since="${2:-}" until="${3:-}" filt=""
  local ins ti tou tia ux dp
  ins=$(ins_expr "$CHAT_COL_INSTANT")
  ti=$(chain_expr "$CHAT_COL_USAGE" $U18_INPUT_KEYS)
  tou=$(chain_expr "$CHAT_COL_USAGE" $U18_OUTPUT_KEYS)
  tia=$(aux_in_expr "$CHAT_COL_USAGE" $U18_INPUT_KEYS)
  ux=$(user_row_expr)
  dp=$(defaulted_row_expr)
  if [ -n "$since" ] && [ -n "$until" ]; then
    filt=" AND ins >= unixepoch('$since') AND ins < unixepoch('$until')"
  fi
  # Columns: 1=day 2=tok-in 3=tok-out 4=tok-in(cache-aug) 5=user 6=defaulted
  #          7=prompt-bearing(user+defaulted) 8=rows
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$db" "
    WITH r AS (
      SELECT $ins AS ins, $ti AS ti, $tou AS tou, $tia AS tia, $ux AS ux, $dp AS dp
      FROM $CHAT_MESSAGE_TABLE
    )
    SELECT date(ins, 'unixepoch', '+8 hours'), COALESCE(SUM(ti),0), COALESCE(SUM(tou),0),
           COALESCE(SUM(tia),0), COALESCE(SUM(ux),0), COALESCE(SUM(dp),0),
           COALESCE(SUM(ux),0) + COALESCE(SUM(dp),0), COUNT(*)
    FROM r WHERE ins IS NOT NULL$filt
    GROUP BY 1 ORDER BY 1;"
}

# AC-9 probe item 6 — prompt-bearing row count (user-role rows over the
# whole copy) and, for the OQ-1 explanation path, the default-role count.
probe_prompt_bearing() {
  local ux dp
  ux=$(user_row_expr)
  dp=$(defaulted_row_expr)
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "SELECT COALESCE(SUM($ux),0), COALESCE(SUM($dp),0) FROM $CHAT_MESSAGE_TABLE;"
}

# Imported rows of the FRESH scratch activity.db:
# day | events | tok-in | tok-out | prompts.
dump_imported_daily() {
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" "
    SELECT day_local, COUNT(*), COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(prompt_count),0)
    FROM usage_event WHERE tool = '$CHAT_TOOL_NAME' GROUP BY day_local ORDER BY day_local;"
}

# Stored task_type dump for the Uncategorised share.
dump_stored_types() {
  "$SQLITE3_BIN" -noheader -separator "$SEP" "$1" \
    "SELECT task_type FROM usage_event WHERE tool = '$CHAT_TOOL_NAME';"
}

check_integrity() {
  local r
  r=$("$SQLITE3_BIN" "$1" 'PRAGMA integrity_check;' 2>/dev/null | head -n 1 || true)
  printf '%s\n' "${r:-unreadable}"
}

# Compare selected columns of the imported dump against selected columns of
# the probe dump (the two shapes differ, so each side gets its own cut -f
# string). Prints "0" on agreement, else the differing-row count; on a
# mismatch the two sides are saved into the scratch dir and printed.
compare_columns() {
  local label="$1" imp="$2" imp_fields="$3" probe="$4" probe_fields="$5" tag="$6" n
  cut_dump "$imp"   "$imp_fields"   > "$SCRATCH_ABS/$tag.imported"
  cut_dump "$probe" "$probe_fields" > "$SCRATCH_ABS/$tag.probe"
  n=$(diff_rows "$SCRATCH_ABS/$tag.imported" "$SCRATCH_ABS/$tag.probe")
  if [ "$n" = "0" ]; then
    observed "$label: per-day totals EQUAL the probe ($(rows_in_dump "$SCRATCH_ABS/$tag.imported") days)"
    return 0
  fi
  observed "$label: $n differing rows — sides saved as $SCRATCH_REL/$tag.{imported,probe}"
  note "  imported side (day | selected columns):"
  tr '\037' '|' < "$SCRATCH_ABS/$tag.imported" | sed 's/^/    /' || true
  note "  probe side  (day | selected columns):"
  tr '\037' '|' < "$SCRATCH_ABS/$tag.probe" | sed 's/^/    /' || true
  return 1
}

# ---------------------------------------------------------------------------
# Phase 1 — pre-flight. Nothing is written; the named volume is not opened.
# ---------------------------------------------------------------------------
phase1_preflight() {
  phase "Phase 1/6 — pre-flight"

  local missing="" c
  for c in docker "$SQLITE3_BIN"; do
    command -v "$c" >/dev/null 2>&1 || missing="$missing $c"
  done
  if [ -n "$missing" ]; then
    printf 'FATAL: missing required command(s):%s\n' "$missing" >&2
    printf 'Docker Desktop ships docker + the compose plugin; sqlite3 ships with macOS (a current one via Homebrew is fine).\n' >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "FATAL: the docker compose plugin is missing (Docker Desktop ships it)." >&2
    exit 1
  fi
  expected "docker, the docker compose plugin and sqlite3 all present"
  observed "required commands present (docker, docker compose, sqlite3 CLI)"

  if ! docker info >/dev/null 2>&1; then
    echo "FATAL: the Docker daemon is not reachable — start Docker Desktop." >&2
    exit 1
  fi

  # The probes need JSON1 + unixepoch + the UTC-offset date arithmetic.
  local fx
  fx=$("$SQLITE3_BIN" :memory: "SELECT unixepoch('2026-01-01T00:00:00Z'), json_valid('{\"a\":1}'), date(1767225600,'unixepoch','+8 hours');" 2>/dev/null || true)
  if [ "$fx" != "1767225600|1|2026-01-01" ]; then
    echo "FATAL: this sqlite3 lacks unixepoch/JSON1 — install a current sqlite3 (e.g. via Homebrew) and rerun." >&2
    exit 1
  fi

  # Probe-vocabulary hygiene before anything is interpolated into SQL.
  local v k
  for v in "$CHAT_MESSAGE_TABLE" "$CHAT_COL_INSTANT" "$CHAT_COL_ROLE" "$CHAT_COL_USAGE" "$CHAT_COL_MODEL"; do
    if ! valid_ident "$v"; then
      printf 'FATAL: probe vocabulary "%s" is not a plain SQL identifier — fix the overrides at the top of this script.\n' "$v" >&2
      exit 1
    fi
  done
  for v in "$CHAT_INPUT_KEYS" "$CHAT_OUTPUT_KEYS" "$CHAT_CACHE_KEYS" "$CHAT_OPENAI_KEYS" "$CHAT_OLLAMA_KEYS"; do
    for k in $(split_keys "$v"); do
      if ! valid_key "$k"; then
        printf 'FATAL: JSON key "%s" is not a plain identifier — fix the key-chain overrides at the top.\n' "$k" >&2
        exit 1
      fi
    done
  done
  if [ -n "$CHAT_DB_FILENAME" ] && ! valid_filename "$CHAT_DB_FILENAME"; then
    printf 'FATAL: CHAT_DB_FILENAME "%s" is not a plain file name.\n' "$CHAT_DB_FILENAME" >&2
    exit 1
  fi

  if [ ! -f "$DEPLOY_DIR/docker-compose.yml" ]; then
    echo "FATAL: deploy/docker-compose.yml not found — run this from the repository." >&2
    exit 1
  fi
  if [ ! -f "$ENV_FILE" ]; then
    echo "FATAL: deploy/.env not found — the compose stack context is missing (see deploy/.env.example)." >&2
    exit 1
  fi
  if ! run_compose config -q; then
    echo "FATAL: 'docker compose config' rejects deploy/ — fix deploy/.env per deploy/.env.example first." >&2
    exit 1
  fi
  expected "the compose stack context validates from deploy/ (compose config -q clean)"
  observed "compose context from deploy/ validates; stack context resolved"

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
  CHAT_VOLUME=$(env_value CHAT_TOOL_DATA_VOLUME)
  if [ -z "$CHAT_VOLUME" ]; then
    echo "FATAL: CHAT_TOOL_DATA_VOLUME is unset in deploy/.env — the Chat-tool's named volume is not wired (see deploy/.env.example)." >&2
    exit 1
  fi
  if ! docker volume inspect "$CHAT_VOLUME" >/dev/null 2>&1; then
    echo "FATAL: the Chat-tool's named volume (CHAT_TOOL_DATA_VOLUME) does not exist." >&2
    exit 1
  fi
  expected "the stack image is built; the activity-data and Chat-tool named volumes exist"
  observed "image $IMAGE_NAME built; $ACTIVITY_VOLUME_NAME and the Chat-tool named volume present"

  local running
  running=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -c importer || true)
  if [ "${running:-0}" != "0" ]; then
    echo "FATAL: an importer container is already running — wait for it (daily import or any other run) to finish." >&2
    exit 1
  fi

  # Single-writer discipline: the pass runs its importer command like the
  # US-14 nightly wrapper does — stay outside the minutes around it (ADR-7).
  local mins
  mins=$(( 10#$(TZ=Asia/Singapore date +%H) * 60 + 10#$(TZ=Asia/Singapore date +%M) ))
  if [ "$mins" -lt "$DAILY_WINDOW_WARN_MINUTES" ] || \
     [ "$mins" -ge $((1440 - DAILY_WINDOW_WARN_MINUTES)) ]; then
    note "WARNING: it is $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore — inside the minutes around the"
    note "US-14 daily import window (deploy/run-import.sh, shortly after midnight SGT). The runbook"
    note "says on-demand importer runs go OUTSIDE it (single-writer discipline, ADR-7)."
    ask "Confirm the nightly import job is NOT running right now and continue anyway?"
  else
    observed "current time $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore sits outside the ±${DAILY_WINDOW_WARN_MINUTES}-minute nightly window"
  fi

  # Scratch dir + Docker Desktop file sharing for the bind mounts below.
  if [ -e "$SCRATCH_ABS" ]; then
    printf 'FATAL: the scratch path %s already exists — remove it or set SCRATCH_DIR elsewhere.\n' "$SCRATCH_REL" >&2
    exit 1
  fi
  mkdir -p "$SCRATCH_ABS"
  CREATED_SCRATCH=1
  RECORD_FILE="$SCRATCH_ABS/US-18-owner-record.txt"
  : > "$RECORD_FILE"
  record "setup: scratch $SCRATCH_REL created for the copy/probes/fresh scratch db (removed at exit unless KEEP_SCRATCH=1)"
  if ! docker run --rm -v "$SCRATCH_ABS:/u18check:ro" "$IMAGE_REF" sh -c 'test -d /u18check' >/dev/null 2>&1; then
    echo "FATAL: the scratch dir cannot be bind-mounted into containers — add the repository's path" >&2
    echo "to Docker Desktop → Settings → Resources → File Sharing, then rerun." >&2
    exit 1
  fi
  expected "the scratch dir is bind-mountable into containers (Docker Desktop File Sharing)"
  observed "scratch $SCRATCH_REL mounts into the stack image read-only"

  ask "Pre-flight looks right — proceed to the copy of the Chat-tool's live database?"
}

# ---------------------------------------------------------------------------
# Phase 2 — copy-before-read snapshot of the Chat-tool's LIVE database from
# its named volume (main file + -wal/-shm sidecars, ADR-6) into scratch. The
# one-shot container only copies bytes; no SQLite handle ever opens the live
# file.
# ---------------------------------------------------------------------------
CHAT_COPY=""
phase2_copy_live_db() {
  phase "Phase 2/6 — copy the Chat-tool's live database out of its named volume"
  mkdir -p "$SCRATCH_ABS/copy"
  CHAT_COPY="$SCRATCH_ABS/copy/chat-copy.db"

  expected "a one-shot container copies the database + its -wal/-shm sidecars into the scratch dir (never deletes anything there)"
  local out code=0
  out=$(docker run --rm --entrypoint node \
          -v "$CHAT_VOLUME:/src:ro" -v "$SCRATCH_ABS/copy:/dst" \
          -e "US18_DB_FILE=$CHAT_DB_FILENAME" "$IMAGE_REF" -e '
            const fs = require("fs");
            const want = process.env.US18_DB_FILE || "";
            const isDb = (f) => /\.(db|sqlite3?|db3)$/i.test(f) && !/-(wal|shm|journal)$/i.test(f);
            const files = fs.readdirSync("/src").filter(isDb);
            let pick = want;
            if (!pick) {
              if (files.length !== 1) { console.log("ambiguous=" + files.length); process.exit(0); }
              pick = files[0];
            } else if (!files.includes(pick)) { console.log("missing"); process.exit(0); }
            let copied = 0, side = 0;
            for (const suffix of ["", "-wal", "-shm"]) {
              const s = "/src/" + pick + suffix;
              if (fs.existsSync(s)) {
                fs.copyFileSync(s, "/dst/chat-copy.db" + suffix);
                if (suffix) side++; else copied = 1;
              }
            }
            console.log("copied=" + copied + " sidecars=" + side);
          ' 2>/dev/null) || code=$?
  if [ "$code" != "0" ] || ! printf '%s' "$out" | grep -q '^copied=1 '; then
    printf 'FATAL: could not copy a database out of the Chat-tool named volume (%s).\n' "${out:-copy container failed}" >&2
    printf 'If it reports ambiguous=N, set CHAT_DB_FILENAME at the top of this script to the database file name inside the volume.\n' >&2
    exit 1
  fi
  local sidecars
  sidecars=$(printf '%s' "$out" | sed -n 's/.*sidecars=\([0-9]*\).*/\1/p')
  expected "the -wal sidecar came along (a WAL copy without it may silently miss recent rows — ADR-6)"
  observed "copied 1 database + $sidecars sidecar(s) into $SCRATCH_REL/copy (file name never printed)"
  if [ "$sidecars" = "0" ]; then
    note "NOTE: no -wal sidecar was present at copy time — the probe-vs-imported comparison is"
    note "then the only guard against a silently stale copy; record that it ran."
  fi
  local ig
  ig=$(check_integrity "$CHAT_COPY")
  expected "PRAGMA integrity_check = ok on the scratch copy"
  observed "integrity_check = $ig on the copied database"
  if [ "$ig" != "ok" ]; then
    echo "FATAL: the copied database does not answer integrity_check with ok — investigate before probing." >&2
    exit 1
  fi
  record "phase2: live-copy taken from the named volume, sidecars=$sidecars integrity=$ig"
  ask "Copy ready — proceed to the probe snapshot? (it MUST run before any import)"
}

# ---------------------------------------------------------------------------
# Phase 3 — the probe snapshot FIRST (AC-9: message-row count, usage typeof()
# census, both key-variant counts, distinct model-reference shapes, row-level
# per-day token sums, prompt-bearing row count). Only after every [r] line
# below exists may the import phase run.
# ---------------------------------------------------------------------------
PROBE_RECORDED=0
phase3_probe_snapshot() {
  phase "Phase 3/6 — probe snapshot of the copy (before any import)"
  mkdir -p "$SCRATCH_ABS/probes"

  local rows census variants models instants prompts daily
  rows=$(probe_row_count "$CHAT_COPY")
  census=$(probe_usage_census "$CHAT_COPY" | tr '\037' '=')
  variants=$(probe_key_variants "$CHAT_COPY" | tr '\037' '|')
  models=$(probe_model_shapes "$CHAT_COPY" | tr '\037' '|')
  instants=$(probe_instant_census "$CHAT_COPY" | tr '\037' '=')
  prompts=$(probe_prompt_bearing "$CHAT_COPY" | tr '\037' '|')

  expected "probe item 1: message-row count of $CHAT_MESSAGE_TABLE"
  observed "message rows = $rows"
  expected "probe item 2: usage-column typeof() census (storage class | rows)"
  observed "typeof($CHAT_COL_USAGE) census: $census"
  expected "probe item 3: both key-variant counts over the D-T1 chains (json_valid rows | OpenAI-style | Ollama-style | malformed | NULL usage)"
  observed "variants: json_valid=… -> ${variants:-0|0|0|0|0}"
  expected "probe item 4: distinct model-reference shapes (distinct count + brace rows, expected 0)"
  observed "model shapes: ${models:-0|0|0} (distinct | brace-guard | absent/blank)"
  note "  (instant-shape/magnitude census — context for the day bucketing: $instants)"

  daily=$(probe_daily "$CHAT_COPY" | tee "$SCRATCH_ABS/probes/probe.daily" | wc -l | tr -d ' ')
  expected "probe item 5: row-level per-day token sums taken straight from the copy (day | in | out | cache-aug | user | defaulted | rows)"
  observed "probe covers $daily Asia/Singapore days; table saved as $SCRATCH_REL/probes/probe.daily"
  note "  top rows (day | tok-in | tok-out | prompts-bearing):"
  cut -d "$SEP" -f1,2,3,5 "$SCRATCH_ABS/probes/probe.daily" 2>/dev/null \
    | head -n 6 | tr '\037' '|' | sed 's/^/    /' || true

  expected "probe item 6: prompt-bearing row count (user-role rows over the copy)"
  observed "prompt-bearing rows = ${prompts%%|*} (default-role rows = ${prompts##*|})"

  PROBE_RECORDED=1
  record "phase3: probe-before-import rows=$rows usage-census[$census] variants[${variants}] model-shapes[${models}] probe-days=$daily prompt-bearing=${prompts%%|*} default-role=${prompts##*|}"
  ask "Probe snapshot recorded — proceed to the import into a FRESH scratch activity.db?"
}

# ---------------------------------------------------------------------------
# Phase 4 — the import into a FRESH scratch activity.db via the compose
# importer service (dist/import/cli.js = the import:usage command). Gate:
# exit 0 AND events_written > 0; an events_seen=0 run is never recordable as
# passing. The US-21 /backup mount is redirected to scratch so this scratch
# import cannot write a copy into the owner's real backup destination.
# ---------------------------------------------------------------------------
IMPORT_LINE=""
IMPORT_CODE=0
WALL_SECONDS=0
phase4_import() {
  phase "Phase 4/6 — import into a FRESH scratch activity.db (never the live db)"

  if [ "$PROBE_RECORDED" != "1" ]; then
    echo "FATAL: the probe snapshot was never recorded — the import must not run before it (AC-9)." >&2
    exit 1
  fi
  rm -f "$SCRATCH_ABS/activity.db" "$SCRATCH_ABS/activity.db-wal" "$SCRATCH_ABS/activity.db-shm"

  # Scratch compose env: a full copy of deploy/.env with ONLY
  # ACTIVITY_BACKUP_DIR_HOST changed (scratch sub-dir), so the importer's
  # required /backup mount lands in scratch and the US-21 backup step of this
  # scratch run cannot touch the owner's real destination. The VALUES of the
  # file never leave it — nothing below prints them.
  mkdir -p "$SCRATCH_ABS/backups-import"
  sed -E "s|^ACTIVITY_BACKUP_DIR_HOST=.*|ACTIVITY_BACKUP_DIR_HOST=$SCRATCH_ABS/backups-import|" "$ENV_FILE" > "$SCRATCH_ABS/compose-us18.env"
  grep -q '^ACTIVITY_BACKUP_DIR_HOST=' "$SCRATCH_ABS/compose-us18.env" \
    || printf 'ACTIVITY_BACKUP_DIR_HOST=%s\n' "$SCRATCH_ABS/backups-import" >> "$SCRATCH_ABS/compose-us18.env"

  note "The command mirrors deploy/RUNBOOK.md + the spec's task 9 (entry point + flags):"
  note "  docker compose --env-file <scratch copy of .env> run --rm -v <scratch>:/u18 \\"
  note "    -e ACTIVITY_DB_PATH=/u18/activity.db importer node dist/import/cli.js \\"
  note "    --tool chat-tool --db /u18/copy/chat-copy.db --now <now> --window-days $WINDOW_DAYS"
  note 'The compose importer mounts ${ACTIVITY_BACKUP_DIR_HOST}:/backup; the scratch env copy'
  note "re-points ONLY that variable into scratch, keeping the run off the owner's real destination."
  ask "Tools idle, nightly window clear — run the scratch import now?"

  local NOW_ISO LOG t0 t1
  NOW_ISO=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  LOG="$SCRATCH_ABS/import.log"
  t0=$(date +%s)
  IMPORT_CODE=0
  run_compose --env-file "$SCRATCH_ABS/compose-us18.env" run -T --rm \
    -v "$SCRATCH_ABS:/u18" \
    -e ACTIVITY_DB_PATH=/u18/activity.db \
    importer node dist/import/cli.js \
    --tool chat-tool --db "/u18/copy/chat-copy.db" \
    --now "$NOW_ISO" --window-days "$WINDOW_DAYS" \
    > "$LOG" 2>&1 || IMPORT_CODE=$?
  t1=$(date +%s)
  WALL_SECONDS=$((t1 - t0))
  if ! grep -q '^import:success' "$LOG"; then IMPORT_CODE=1; fi
  IMPORT_LINE=$(grep -E '^import:(success|failed)' "$LOG" | tail -n 1 || true)
  [ -n "$IMPORT_LINE" ] || IMPORT_LINE="(no summary line — see $SCRATCH_REL/import.log)"
  expected "exit 0 and one sanitised summary line (import:success ... events_written=<n>)"
  observed "import outcome: $([ "$IMPORT_CODE" = 0 ] && echo 'success line present' || echo 'NO success line'); line (counts and dates only):"
  note "      $IMPORT_LINE"
  note "      (host wall clock ${WALL_SECONDS}s for the whole compose run)"

  local es ew
  es=$(summary_field "$IMPORT_LINE" events_seen);    [ -n "$es" ] || es=0
  ew=$(summary_field "$IMPORT_LINE" events_written); [ -n "$ew" ] || ew=0
  if [ "$es" = "0" ]; then
    observed "events_seen=0 — this run exercises the window filter, NOT the mapping:"
    note "  it is NEVER RECORDABLE AS PASSING. Widen WINDOW_DAYS (now $WINDOW_DAYS) or check"
    note "  that the copy carries recent rows, then rerun phases 3+4 before recording AC-9."
  fi
  if [ "$IMPORT_CODE" != "0" ] || [ "$ew" -le 0 ] 2>/dev/null; then
    observed "gate FAILED (exit ${IMPORT_CODE}, events_written=$ew) — inspect $SCRATCH_REL/import.log"
    note "  The pass cannot be recorded from this run. Fix the cause and rerun (a rerun imports"
    note "  into a fresh scratch db and changes nothing on the owner's live data)."
    record "phase4: import gate FAILED exit=$IMPORT_CODE events_written=$ew — this run is NOT recordable as passing"
    ask "Record the failed gate and continue to the comparison anyway (numbers only)?"
  else
    record "phase4: import exit=0 events_seen=$es events_written=$ew wall_host=${WALL_SECONDS}s window_days=$WINDOW_DAYS"
  fi
  ask "Import recorded — proceed to the compare phase?"
}

# ---------------------------------------------------------------------------
# Phase 5 — compare and print as NUMBERS: events_seen/events_written, the
# token-missing and skip tallies, the "Uncategorised" share (expected ~100),
# per-day imported totals vs the step-3 probe row-level sums (equality with
# a differing-row count) and the run wall time vs NFR-3's 1-minute budget.
# ---------------------------------------------------------------------------
UNSHARE=""
TOKENS_MISSING=0
USAGE_SKIPPED=0
COMPARE_OK=1
phase5_compare() {
  phase "Phase 5/6 — compare: numbers only"
  mkdir -p "$SCRATCH_ABS/compare"

  local es ew tm us rf mf iu it ir wall_ms
  es=$(summary_field "$IMPORT_LINE" events_seen);        [ -n "$es" ] || es=0
  ew=$(summary_field "$IMPORT_LINE" events_written);     [ -n "$ew" ] || ew=0
  tm=$(summary_field "$IMPORT_LINE" tokens_missing);     [ -n "$tm" ] || tm=0
  us=$(summary_field "$IMPORT_LINE" usage_skipped);      [ -n "$us" ] || us=0
  rf=$(summary_field "$IMPORT_LINE" rows_folded);        [ -n "$rf" ] || rf=0
  mf=$(summary_field "$IMPORT_LINE" model_fallbacks);    [ -n "$mf" ] || mf=0
  iu=$(summary_field "$IMPORT_LINE" instants_unresolved);[ -n "$iu" ] || iu=0
  it=$(summary_field "$IMPORT_LINE" instants_truncated); [ -n "$it" ] || it=0
  ir=$(summary_field "$IMPORT_LINE" instants_rescaled);  [ -n "$ir" ] || ir=0
  wall_ms=$(summary_field "$IMPORT_LINE" wall_ms);       [ -n "$wall_ms" ] || wall_ms=0
  TOKENS_MISSING=$tm; USAGE_SKIPPED=$us

  expected "events_seen / events_written as the headline pair"
  observed "events_seen=$es events_written=$ew"
  expected "the token-missing and skip tallies as numbers (AC-2 shapes)"
  observed "tokens_missing=$tm usage_skipped=$us rows_folded=$rf model_fallbacks=$mf instants(unresolved/truncated/rescaled)=$iu/$it/$ir"

  # Uncategorised share off the fresh scratch db (expected 100 — AC-3).
  dump_stored_types "$SCRATCH_ABS/activity.db" > "$SCRATCH_ABS/compare/types.dump" || : > "$SCRATCH_ABS/compare/types.dump"
  UNSHARE=$(share_from_dump "$SCRATCH_ABS/compare/types.dump")
  expected "the \"Uncategorised\" share is 100.00% (AC-3 honest fallback — a number, not a shrug)"
  observed "Uncategorised share of stored $CHAT_TOOL_NAME rows = ${UNSHARE}%"

  # Per-day imported totals vs the probe's row-level sums — the AC-9 pin.
  # The comparison runs inside the window the run itself reported (the
  # line's window= field), so both sides see exactly the imported span.
  local window since until
  window=$(summary_field "$IMPORT_LINE" window)
  since=${window%%/*}; until=${window##*/}
  if valid_instant "$since" && valid_instant "$until"; then
    probe_daily "$CHAT_COPY" "$since" "$until" > "$SCRATCH_ABS/probes/probe.window"
  else
    note "window= unreadable off the line — comparing against the full probe (day boundaries may differ)"
    cp "$SCRATCH_ABS/probes/probe.daily" "$SCRATCH_ABS/probes/probe.window"
  fi
  dump_imported_daily "$SCRATCH_ABS/activity.db" > "$SCRATCH_ABS/compare/imported.daily"
  local days_i days_p
  days_i=$(rows_in_dump "$SCRATCH_ABS/compare/imported.daily")
  days_p=$(rows_in_dump "$SCRATCH_ABS/probes/probe.window")

  # (day, tok-in, tok-out) — spec task-9 chains; (day, cache-aug in, out)
  # covers D-T1's cache-pair rows the plain chains leave at 0.
  expected "per-day imported (day, tok-in, tok-out) EQUAL to the probe's row-level sums — 0 differing rows"
  if compare_columns "tokens (spec chains)" "$SCRATCH_ABS/compare/imported.daily" "1,3,4" "$SCRATCH_ABS/probes/probe.window" "1,2,3" "cmp-tokens"; then
    record "phase5: per-day (tok-in, tok-out) EQUAL the probe row-level sums ($days_i days)"
  elif compare_columns "tokens (cache-aug chains)" "$SCRATCH_ABS/compare/imported.daily" "$SCRATCH_ABS/probes/probe.window" "1,4,4" "cmp-tokens-aux" ; then
    observed "…but EQUAL once the D-T1 cache-pair column is used — the differing rows carry cache-hit/miss pairs; record the explanation"
    record "phase5: per-day token totals needed the cache-pair column on some rows — explanation recorded (plain-chain diffs)"
    COMPARE_OK=0
  else
    COMPARE_OK=0
    record "phase5: per-day token totals MISMATCHED the probe ($(diff_rows "$SCRATCH_ABS/compare/imported.daily" "$SCRATCH_ABS/probes/probe.window") raw rows) — owner to record an explanation"
    ask "The token totals disagree with the probe. Inspect the printed tables, then confirm you have noted an explanation for the record. (press ENTER)"
  fi

  # (day, prompts) vs the probe's user-role count; the defaulted-with-role
  # total is the OQ-1 explanation column (rows the adapter stores as
  # default-with-signal prompts the plain user count does not carry).
  expected "per-day imported prompts EQUAL the probe's user-role per-day count — 0 differing rows"
  if compare_columns "prompts (user rule)" "$SCRATCH_ABS/compare/imported.daily" "$SCRATCH_ABS/probes/probe.window" "1,5,5" "cmp-prompts"; then
    record "phase5: per-day prompt totals EQUAL the probe user-role counts"
  elif compare_columns "prompts (user+defaulted)" "$SCRATCH_ABS/compare/imported.daily" "$SCRATCH_ABS/probes/probe.window" "1,5,6" "cmp-prompts-aux"; then
    observed "…but EQUAL once the D-P1 default-with-signal rows are added (OQ-1's live check) — record the explanation"
    record "phase5: per-day prompt totals matched only with the default-role rows (OQ-1) — explanation recorded"
  else
    COMPARE_OK=0
    record "phase5: per-day prompt totals MISMATCHED the probe — owner to record an explanation (OQ-1 shape: user rows lacking model refs are skipped; compare the saved sides)"
    ask "The prompt totals disagree with the probe. Inspect the printed tables, then confirm you have noted an explanation for the record. (press ENTER)"
  fi
  observed "days compared: imported=$days_i probe(window)=$days_p (a probe-only day means the import window missed it)"

  expected "run wall time inside NFR-3's ≤ ${NFR3_BUDGET_SECONDS}s daily budget"
  if [ "$WALL_SECONDS" -le "$NFR3_BUDGET_SECONDS" ]; then
    observed "wall time ${WALL_SECONDS}s (import-reported wall_ms=${wall_ms}ms) — inside the ${NFR3_BUDGET_SECONDS}s budget"
  else
    observed "wall time ${WALL_SECONDS}s EXCEEDS the ${NFR3_BUDGET_SECONDS}s budget (import-reported wall_ms=${wall_ms}ms) — record it with a one-line look at the copy size"
  fi
  record "phase5: events_seen=$es events_written=$ew tokens_missing=$tm usage_skipped=$us unshared=${UNSHARE}% wall_host=${WALL_SECONDS}s (budget ${NFR3_BUDGET_SECONDS}s)"
  ask "Comparison recorded — proceed to the final checklist?"
}

# ---------------------------------------------------------------------------
# Phase 6 — the checklist to copy into the US-18 story file's record and the
# sprint-7 §Manual gate records. Agreements, statuses, counts and numbers
# only — never row values, never paths.
# ---------------------------------------------------------------------------
phase6_summary() {
  phase "Phase 6/6 — owner record (copy these lines into the US-18 story's record)"
  note "All lines below are agreements/counts/numbers (AC-9: counts and shapes only)."
  note "Do NOT copy scratch dump content (JSON key sets beyond the named families, model strings, paths) into the story file."
  printf -- '---------------------------------------------------------------\n'
  cat "$RECORD_FILE" 2>/dev/null || note "(record file empty)"
  printf -- '---------------------------------------------------------------\n'
  local es ew
  es=$(summary_field "$IMPORT_LINE" events_seen);    [ -n "$es" ] || es=0
  ew=$(summary_field "$IMPORT_LINE" events_written); [ -n "$ew" ] || ew=0
  note "Suggested AC-9 verdicts to write down:"
  note "  - probe snapshot BEFORE import: 6 items recorded (rows/census/variants/models/per-day/prompts)"
  note "  - fresh scratch activity.db import: exit 0 with events_written=$ew (never the live db)"
  if [ "$es" = "0" ]; then
    note "  - *** events_seen=0: this run is NOT recordable as passing — rerun with a wider window ***"
  else
    note "  - events_seen=$es; token-missing=$TOKENS_MISSING usage-skipped=$USAGE_SKIPPED; Uncategorised ${UNSHARE}%"
    note "  - per-day imported totals vs probe row-level sums: $([ "$COMPARE_OK" = 1 ] && echo 'EQUAL' || echo 'differing — explanation above')"
  fi
  note "  - wall time ${WALL_SECONDS}s vs NFR-3's ${NFR3_BUDGET_SECONDS}s daily budget"
  note "Reminder: the story record carries counts and shapes only; the scratch"
  note "copies (live db bytes!) are working files and never go into git."
  if [ "$KEEP_SCRATCH" = "1" ]; then
    note "KEEP_SCRATCH=1 — scratch dir $SCRATCH_REL was left in place. DELETE it when done: it holds a copy of the live Chat-tool database."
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

# Split the key-list variables once (word-splitting happens HERE, at the
# top level, so the probe builders receive plain tokens).
U18_INPUT_KEYS=$(split_keys "$CHAT_INPUT_KEYS")
U18_OUTPUT_KEYS=$(split_keys "$CHAT_OUTPUT_KEYS")
U18_OPENAI_KEYS=$(split_keys "$CHAT_OPENAI_KEYS")
U18_OLLAMA_KEYS=$(split_keys "$CHAT_OLLAMA_KEYS")
_u18_cache1=$(printf '%s\n' "$CHAT_CACHE_KEYS" | cut -d, -f1)
_u18_cache2=$(printf '%s\n' "$CHAT_CACHE_KEYS" | cut -d, -f2)
for _c in $_u18_cache1 $_u18_cache2; do
  valid_key "$_c" || { echo "FATAL: CHAT_CACHE_KEYS must carry exactly two comma-separated identifier keys." >&2; exit 1; }
done
unset _c

main() {
  printf 'US-18 owner acceptance run — Chat-tool probe snapshot first, then import into a fresh scratch activity.db.\n'
  printf 'Working from this repository checkout; only repo-relative paths are shown.\n'

  phase1_preflight
  phase2_copy_live_db
  phase3_probe_snapshot
  phase4_import
  phase5_compare
  phase6_summary

  printf '\nOwner script complete — record the [r] lines in the US-18 story file (sprint-7 §Manual gate records mirrors it).\n'
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
