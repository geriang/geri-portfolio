#!/usr/bin/env bash
#
# tests/acceptance/owner/US-15.sh — owner-run acceptance script for
# US-15 (Backfill and reclassify commands), AC-7: the Manual (user) host
# pass on the owner's own machine (the Docker Desktop host that runs the
# US-13 compose stack).
#
# HOW TO RUN
#   From the repository root, on the owner's host:
#       bash tests/acceptance/owner/US-15.sh
#   The script pauses at every phase for the owner to confirm; nothing runs
#   without a confirmation. Keep Docker Desktop running and the tools idle
#   for the session. Optional environment overrides: SCRATCH_DIR,
#   STATS_SAMPLE_SECONDS, DAILY_WINDOW_WARN_MINUTES, KEEP_SCRATCH=1, the
#   probe-vocabulary variables below.
#
# WHAT IT DOES / DOES NOT TOUCH
#   - It NEVER mutates the live activity.db directly: every activity.db read
#     happens on a snapshot copied out of the compose volume into the scratch
#     dir (main file + -wal/-shm sidecars when present — copy-before-read).
#   - The tools' source databases are read the same way: the main file and
#     its -wal sidecar are copied into the scratch dir first; sqlite3 reads
#     ONLY the copies.
#   - The only writes to the live volume go through the app's OWN importer
#     commands, run via the compose `importer` service (the AC-7 flow).
#   - The rules config in the repo is NEVER edited by this script. The owner
#     edits a scratch COPY (rules-edited.json), mounted read-only into the
#     reclassify container via --rules-config.
#   - It never deletes anything it did not create; the scratch dir it
#     creates is removed on exit unless KEEP_SCRATCH=1 is set.
#
# REPORTED FIGURES ARE OWNER-RECORDED
#   Every figure printed and recorded is an agreement, a count, a date or a
#   percentage — counts and shapes only (AC-7 wording). No row values, host
#   paths or config content ever reach the printed record; the scratch dumps
#   are working files only and are never committed.
#
# Derived from:
#   docs/product/stories/US-15-backfill-reclassify.md   (AC-7)
#   docs/specs/us-15-backfill-reclassify.md             (entry points, the
#       12-month SGT-anchored window, task_type-only reclassify semantics,
#       the sources_aged skip signal, runbook operator-timing note)
#   deploy/docker-compose.yml, deploy/.env.example, deploy/RUNBOOK.md
#       (compose importer service; dist/import/backfillCli.js and
#        dist/import/reclassifyCli.js entry points; run-import.sh keeps the
#        default deploy/.env for the nightly wrapper)
#   docs/product/sprints/sprint-5.md + sprint-6.md §Manual gate records
#       (the US-26/US-27 probe shapes reproduced below)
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
: "${SCRATCH_DIR:=.us15-scratch}"
: "${KEEP_SCRATCH:=0}"

# Compose contract (mirror of deploy/docker-compose.yml + .env.example).
: "${IMAGE_NAME:=activity-heatmap-api}"
: "${ACTIVITY_VOLUME_NAME:=activity-data}"
: "${ACTIVITY_DB_PATH_DEFAULT:=/data/activity.db}"       # when .env omits it
: "${OPENCODE_DB_FILENAME_DEFAULT:=opencode.db}"         # compose default
: "${TASK_RULES_REPO_PATH:=backend/config/task-rules.json}"   # ADR-4 rules, read only
: "${RULES_ORIGINAL_NAME:=rules-original.json}"          # scratch copy names
: "${RULES_EDITED_NAME:=rules-edited.json}"

# Agent-tool probe vocabulary — the physical names the US-26/US-27 host
# passes recorded; the adapter itself resolves roles through candidate
# chains, so override here if a deployment presents different names.
: "${AGENT_USAGE_TABLE:=session_model_usage}"
: "${AGENT_COL_SESSION:=session_id}"
: "${AGENT_COL_MODEL:=model}"
: "${AGENT_COL_PROVIDER:=billing_provider}"
: "${AGENT_COL_TASK:=task}"
: "${AGENT_COL_TOKENS_IN:=input_tokens}"
: "${AGENT_COL_TOKENS_OUT:=output_tokens}"
: "${AGENT_COL_PROMPTS:=api_call_count}"                 # US-27 request-count column
: "${AGENT_COL_INSTANT:=last_seen}"                      # time_updated role
: "${AGENT_COL_INSTANT_FALLBACK:=first_seen}"            # time_created role
# opencode probe vocabulary — the fixed column contract in the merged
# opencode adapter (token figures ride the data JSON on assistant rows;
# prompts are the user rows).
: "${OPENCODE_MESSAGE_TABLE:=session_message}"

# Observation tuning.
: "${UNCATEGORISED:=Uncategorised}"              # classifier fallback (committed config)
: "${STATS_SAMPLE_SECONDS:=2}"                   # docker stats sampling period
: "${DETACHED_SNAPSHOT_SECONDS:=120}"            # snapshot container lifetime
: "${DAILY_WINDOW_WARN_MINUTES:=45}"             # warn band around the US-14 nightly run (SGT midnight)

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
# Pure helpers (no sqlite3, no docker) — exercised by the fixture self-test
# in this repo's test run; kept free of I/O for that reason.
# ---------------------------------------------------------------------------

# Convert one docker stats MemUsage first token ("123.4MiB") to MiB as a
# decimal number — the NFR-17 peak-memory figure is reported in MiB.
to_mib() {
  printf '%s' "$1" | awk '{
    v = $1; u = v; gsub(/[0-9.]/, "", u); v += 0;
    if (u == "GiB") v = v * 1024;
    else if (u == "KiB") v = v / 1024;
    else if (u == "B")   v = v / 1048576;
    printf "%.3f", v;
  }'
}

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

# "Uncategorised" share (percent, 2dp) over the LAST dump field.
share_from_dump() {
  awk -F "$SEP" -v u="$UNCATEGORISED" '
    { t++; if ($NF == u) c++ }
    END { if (t == 0) { printf "0.00"; exit } printf "%.2f", 100 * c / t }
  ' "$1"
}

# Signed difference of two 2dp percentages, with an explicit sign.
pct_delta() {
  awk -v a="$1" -v b="$2" 'BEGIN { printf "%+.2f", b - a }'
}

# Guard identifiers interpolated into probe SQL (defence in depth; the
# defaults are the names recorded by the US-26/US-27 passes).
valid_ident() {
  case "$1" in
    '') return 1 ;;
    [A-Za-z_]*) case "$1" in *[!A-Za-z0-9_]*) return 1 ;; esac; return 0 ;;
    *) return 1 ;;
  esac
}

# Guard ISO instants taken from the printed summary line before SQL use.
valid_instant() {
  case "$1" in
    '') return 1 ;;
    *[!0-9TZ:.+-]*) return 1 ;;
  esac
  return 0
}

# ---------------------------------------------------------------------------
# Compose + snapshot plumbing.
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
TRACKED_CIDS=""
cleanup() {
  local cid
  for cid in $TRACKED_CIDS; do
    docker stop "$cid" >/dev/null 2>&1 || true
  done
  if [ "$CREATED_SCRATCH" = "1" ] && [ "$KEEP_SCRATCH" != "1" ] && [ -n "${SCRATCH_ABS:-}" ]; then
    rm -rf "$SCRATCH_ABS" 2>/dev/null || true
  fi
}
trap cleanup EXIT
track_cid() { TRACKED_CIDS="$TRACKED_CIDS $1"; }

# Snapshot the volume-resident activity.db: start a one-off detached
# `importer` container, docker cp the db (+ -wal/-shm sidecars when present)
# out to the scratch dir, stop the container. The live file is never opened
# from the host; all later reads hit the copies. $1 = destination db path.
# Returns 1 when no activity.db exists on the volume yet (first run).
snapshot_activity() {
  local dest="$1" cid out
  out=$(run_compose run -d --rm importer sleep "$DETACHED_SNAPSHOT_SECONDS" 2>/dev/null \
    | grep -Eo '[0-9a-f]{64}' | tail -n 1 || true)
  [ -n "$out" ] || return 1
  cid="$out"
  track_cid "$cid"
  if ! docker cp "$cid:$CONTAINER_ACTIVITY_PATH" "$dest" >/dev/null 2>&1; then
    docker stop "$cid" >/dev/null 2>&1 || true
    return 1
  fi
  # No writer holds the volume during the copy (phase 1 refused while an
  # importer container ran; the pre-flight warns inside the US-14 nightly
  # window), so db + sidecar copies form a consistent snapshot.
  docker cp "$cid:${CONTAINER_ACTIVITY_PATH}-wal" "$dest-wal" >/dev/null 2>&1 || true
  docker cp "$cid:${CONTAINER_ACTIVITY_PATH}-shm" "$dest-shm" >/dev/null 2>&1 || true
  docker stop "$cid" >/dev/null 2>&1 || true
  return 0
}

# Copy a tool's live source db (+ -wal/-shm sidecars when present) into the
# scratch dir; echoes the copy path; returns 1 when the source is missing.
copy_source_db() {
  local src="$1" name="$2" dest
  mkdir -p "$SCRATCH_ABS/sources" || return 1
  dest="$SCRATCH_ABS/sources/$name.db"
  [ -f "$src" ] || return 1
  cp "$src" "$dest"
  if [ -f "$src-wal" ]; then cp "$src-wal" "$dest-wal"; fi
  if [ -f "$src-shm" ]; then cp "$src-shm" "$dest-shm"; fi
  printf '%s\n' "$dest"
}

check_integrity() {
  local r
  r=$(sqlite3 "$1" 'PRAGMA integrity_check;' 2>/dev/null | head -n 1 || true)
  printf '%s\n' "${r:-unreadable}"
}

# Deep snapshot dumps of usage_event, ordered on the UNIQUE key.
dump_all() {
  sqlite3 -noheader -separator "$SEP" "$1" "SELECT id, tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens, prompt_count, model, task_type FROM usage_event ORDER BY tool, source_id;"
}
# The same dump WITHOUT task_type — the ADR-7 equality pin (reclassify may
# only ever move task_type).
dump_nontask() {
  sqlite3 -noheader -separator "$SEP" "$1" "SELECT id, tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens, prompt_count, model FROM usage_event ORDER BY tool, source_id;"
}
# Per-day totals of the imported rows for one tool inside one window:
# day | events | tok-in | tok-out | prompts (the US-26/US-27 table shape).
dump_imported_daily() {
  sqlite3 -noheader -separator "$SEP" "$1" "SELECT day_local, COUNT(*), COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(prompt_count),0) FROM usage_event WHERE tool = '$2' AND occurred_at_utc >= '$3' AND occurred_at_utc < '$4' GROUP BY day_local ORDER BY day_local;"
}

# Stored rows whose task_type left the rules file's own taskTypes list
# (AC-3 space containment). Prints a number, or ERR if the list is unusable.
# The awk core slurps the file and cuts text between "taskTypes" and its
# closing bracket, so single-line and multi-line array styles both parse;
# quoted tokens land at the even indexes of the split (index 2 is the key).
count_types_outside_config() {
  local db="$1" rules="$2" list
  list=$(awk '
    { buf = buf $0 "\n" }
    END {
      i = index(buf, "\"taskTypes\"")
      if (i == 0) exit 3
      s = substr(buf, i)
      j = index(s, "]")
      if (j == 0) exit 3
      s = substr(s, 1, j - 1)
      n = split(s, a, "\"")
      out = ""
      for (k = 4; k <= n; k += 2) {
        t = a[k]
        if (t ~ /'"'"'/) exit 3
        out = out ((out == "") ? "" : ", ") "'"'"'" t "'"'"'"
      }
      if (out == "") exit 3
      printf "%s", out
    }' "$rules") || { echo "ERR"; return 0; }
  [ -n "$list" ] || { echo "ERR"; return 0; }
  sqlite3 "$db" "SELECT COUNT(*) FROM usage_event WHERE task_type NOT IN ($list);"
}

# ---------------------------------------------------------------------------
# Source probes — the US-26/US-27 pass shapes, run against the scratch
# COPIES of the tools' databases (copy-before-read done by copy_source_db).
# Each prints rows of: day | count | tok-in | tok-out | prompts.
# ---------------------------------------------------------------------------

# Agent-tool, row-level per-day probe (the US-26/US-27 pass table): each
# usable source row lands on its own SGT day; the recorded instant columns
# are epoch-seconds (US-25); a row with no usable instant is the adapter's
# numeric skip case (US-24/25) and is excluded from the sums.
probe_agent_daily() {
  local db="$1" since="$2" until="$3"
  sqlite3 -noheader -separator "$SEP" "$db" "
    WITH r2 AS (
      SELECT CASE WHEN typeof($AGENT_COL_INSTANT) IN ('integer','real') THEN $AGENT_COL_INSTANT
                  WHEN typeof($AGENT_COL_INSTANT_FALLBACK) IN ('integer','real') THEN $AGENT_COL_INSTANT_FALLBACK END AS ins,
             $AGENT_COL_TOKENS_IN AS ti, $AGENT_COL_TOKENS_OUT AS tou,
             COALESCE(CASE WHEN typeof($AGENT_COL_PROMPTS) IN ('integer','real') THEN $AGENT_COL_PROMPTS END, 1) AS pc
      FROM $AGENT_USAGE_TABLE
    )
    SELECT date(ins, '+8 hours', 'unixepoch'), COUNT(*),
           COALESCE(SUM(ti),0), COALESCE(SUM(tou),0), COALESCE(SUM(pc),0)
    FROM r2
    WHERE ins IS NOT NULL AND ins >= unixepoch('$since') AND ins < unixepoch('$until')
    GROUP BY 1 ORDER BY 1;"
}
# Agent-tool on the settled US-26 event grain: one summed event per basis
# group, bucketed at the group's LATER instant (this is exactly what the
# importer stores, so day-level equality is the strict pin).
probe_agent_pair_daily() {
  local db="$1" since="$2" until="$3"
  sqlite3 -noheader -separator "$SEP" "$db" "
    WITH r AS (
      SELECT $AGENT_COL_SESSION AS s, $AGENT_COL_MODEL AS m,
             CASE WHEN typeof($AGENT_COL_PROVIDER) = 'text' AND $AGENT_COL_PROVIDER <> '' THEN $AGENT_COL_PROVIDER END AS b,
             CASE WHEN typeof($AGENT_COL_TASK) = 'text' AND $AGENT_COL_TASK <> '' THEN $AGENT_COL_TASK END AS k,
             CASE WHEN typeof($AGENT_COL_INSTANT) IN ('integer','real') THEN $AGENT_COL_INSTANT
                  WHEN typeof($AGENT_COL_INSTANT_FALLBACK) IN ('integer','real') THEN $AGENT_COL_INSTANT_FALLBACK END AS ins,
             $AGENT_COL_TOKENS_IN AS ti, $AGENT_COL_TOKENS_OUT AS tou,
             COALESCE(CASE WHEN typeof($AGENT_COL_PROMPTS) IN ('integer','real') THEN $AGENT_COL_PROMPTS END, 1) AS pc
      FROM $AGENT_USAGE_TABLE
    )
    SELECT date(mi, '+8 hours', 'unixepoch'), COUNT(*), ti, tou, pc FROM (
      SELECT s, m, b, k, MAX(ins) AS mi, COALESCE(SUM(ti),0) AS ti, COALESCE(SUM(tou),0) AS tou, COALESCE(SUM(pc),0) AS pc
      FROM r
      WHERE ins IS NOT NULL AND ins >= unixepoch('$since') AND ins < unixepoch('$until')
      GROUP BY s, m, b, k
    ) GROUP BY 1 ORDER BY 1;"
}
# opencode per-day probe from the fixed column contract: user rows carry the
# prompt, assistant rows carry the token figures (data JSON, text dropped);
# the merged adapter keeps ONE record per source id (later duplicates are
# discarded — the ADR-3 merge limit), so the probe collapses each source-id
# group to a single row too: rows sharing a derived id carry equal instants
# and token figures by construction. (The Agent-tool probe below SUMS its
# groups instead — the settled US-26 grain folds and sums, this one discards.)
probe_opencode_daily() {
  local db="$1" since="$2" until="$3"
  sqlite3 -noheader -separator "$SEP" "$db" "
    WITH r AS (
      SELECT COALESCE(NULLIF(m.id, ''),
               'd|' || m.session_id || '|' || m.type || '|' || m.time_created || '|' ||
               COALESCE(json_extract(m.data, '\$.tokens.input'), 0) || '|' ||
               COALESCE(json_extract(m.data, '\$.tokens.output'), 0)) AS k,
             CASE WHEN typeof(m.time_created) = 'integer' THEN m.time_created / 1000.0
                  WHEN typeof(m.time_created) = 'text' THEN unixepoch(m.time_created) END AS ins,
             CASE WHEN m.type = 'assistant' THEN COALESCE(json_extract(m.data, '\$.tokens.input'), 0) ELSE 0 END AS ti,
             CASE WHEN m.type = 'assistant' THEN COALESCE(json_extract(m.data, '\$.tokens.output'), 0) ELSE 0 END AS tou,
             CASE WHEN m.type = 'user' THEN 1 ELSE 0 END AS pc
      FROM $OPENCODE_MESSAGE_TABLE m
      WHERE m.type IN ('user','assistant')
    ), k1 AS (
      SELECT k, MIN(ins) AS ins, MIN(ti) AS ti, MIN(tou) AS tou, MIN(pc) AS pc
      FROM r WHERE ins IS NOT NULL
      GROUP BY k
    )
    SELECT date(ins, '+8 hours', 'unixepoch'), COUNT(*), ti, tou, pc
    FROM k1
    WHERE ins >= unixepoch('$since') AND ins < unixepoch('$until')
    GROUP BY 1 ORDER BY 1;"
}

# Compare imported per-day totals against a source probe table (both files
# are day | count | tok-in | tok-out | prompts dumps). On a mismatch the two
# tables are copied into the scratch dir and printed for the record.
compare_daily() {
  local label="$1" imp="$2" probe="$3" tag="$4" n
  n=$(diff_rows "$imp" "$probe")
  if [ "$n" = "0" ]; then
    observed "$label: per-day totals EQUAL the source probe ($(rows_in_dump "$imp") days)"
    return 0
  fi
  observed "$label: $n differing probe rows — tables saved as $SCRATCH_REL/$tag.{imported,source}; record an explanation"
  cp "$imp" "$SCRATCH_ABS/$tag.imported"
  cp "$probe" "$SCRATCH_ABS/$tag.source"
  note "  imported side (day | events | tok-in | tok-out | prompts):"
  tr '\037' '|' < "$imp" | sed 's/^/    /' || true
  note "  source side   (day | rows | tok-in | tok-out | prompts):"
  tr '\037' '|' < "$probe" | sed 's/^/    /' || true
  return 1
}

# ---------------------------------------------------------------------------
# Phase 1 — pre-flight. Serves: AC-7 preconditions (US-13's compose stack on
# the owner's host; the runbook note that backfill/reclassify run outside
# the US-14 daily window).
# ---------------------------------------------------------------------------
phase1_preflight() {
  phase "Phase 1/6 — pre-flight (nothing is written in this phase)"

  local missing="" c
  for c in docker sqlite3; do
    command -v "$c" >/dev/null 2>&1 || missing="$missing $c"
  done
  if [ -n "$missing" ]; then
    printf 'FATAL: missing required command(s):%s\n' "$missing" >&2
    printf 'Install them (Docker Desktop ships docker + the compose plugin; sqlite3 ships with macOS) and rerun.\n' >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "FATAL: the docker compose plugin is missing (Docker Desktop ships it)." >&2
    exit 1
  fi
  expected "docker, the docker compose plugin and sqlite3 all present"
  observed "required commands present: docker, docker compose, sqlite3 $(sqlite3 --version | awk '{print $1}')"

  if ! docker info >/dev/null 2>&1; then
    echo "FATAL: the Docker daemon is not reachable — start Docker Desktop." >&2
    exit 1
  fi

  # sqlite3 must understand the probe functions (unixepoch + JSON1).
  local fx
  fx=$(sqlite3 :memory: "SELECT unixepoch('2026-01-01T00:00:00Z'), json_extract('{\"a\":1}','\$.a');" 2>/dev/null || true)
  if [ "$fx" != "1767225600|1" ]; then
    echo "FATAL: this sqlite3 lacks unixepoch/JSON1 — install a current sqlite3 (e.g. via Homebrew)." >&2
    exit 1
  fi

  # Probe-vocabulary hygiene before anything is interpolated into SQL.
  local v
  for v in "$AGENT_USAGE_TABLE" "$AGENT_COL_SESSION" "$AGENT_COL_MODEL" "$AGENT_COL_PROVIDER" \
           "$AGENT_COL_TASK" "$AGENT_COL_TOKENS_IN" "$AGENT_COL_TOKENS_OUT" "$AGENT_COL_PROMPTS" \
           "$AGENT_COL_INSTANT" "$AGENT_COL_INSTANT_FALLBACK" "$OPENCODE_MESSAGE_TABLE"; do
    if ! valid_ident "$v"; then
      printf 'FATAL: probe vocabulary "%s" is not a plain SQL identifier — fix the overrides at the top of this script.\n' "$v" >&2
      exit 1
    fi
  done

  # Compose stack context from deploy/ (run-import.sh keeps the default
  # deploy/.env — so does this script).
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
  expected "the stack image is built and the shared activity-data volume exists"
  observed "image $IMAGE_NAME built; $ACTIVITY_VOLUME_NAME volume present"

  local running
  running=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -c importer || true)
  if [ "${running:-0}" != "0" ]; then
    echo "FATAL: an importer container is already running — wait for it (daily import or any other importer run) to finish." >&2
    exit 1
  fi

  # US-14 wrapper timing (spec decision 5 / RUNBOOK "When"): backfill and
  # reclassify run OUTSIDE the minutes around the nightly run shortly after
  # midnight Asia/Singapore — the two single-writer Units of Work must never
  # interleave (ADR-7 Concurrency).
  local hh mm mins
  mins=$(( 10#$(TZ=Asia/Singapore date +%H) * 60 + 10#$(TZ=Asia/Singapore date +%M) ))
  if [ "$mins" -lt "$DAILY_WINDOW_WARN_MINUTES" ] || \
     [ "$mins" -ge $((1440 - DAILY_WINDOW_WARN_MINUTES)) ]; then
    note "WARNING: it is $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore — inside the minutes around the"
    note "US-14 daily import window (deploy/run-import.sh, shortly after midnight SGT). The runbook"
    note "says reclassify/backfill run OUTSIDE it (single-writer discipline, ADR-7)."
    ask "Confirm the nightly import job is NOT running right now and continue anyway?"
  else
    observed "current time $(TZ=Asia/Singapore date '+%H:%M') Asia/Singapore sits outside the ±${DAILY_WINDOW_WARN_MINUTES}-minute nightly window"
  fi

  # Scratch dir + Docker Desktop file sharing (needed to mount the scratch
  # rules copy read-only for --rules-config).
  if [ -e "$SCRATCH_ABS" ]; then
    printf 'FATAL: the scratch path %s already exists — remove it or set SCRATCH_DIR elsewhere.\n' "$SCRATCH_REL" >&2
    exit 1
  fi
  mkdir -p "$SCRATCH_ABS"
  CREATED_SCRATCH=1
  RECORD_FILE="$SCRATCH_ABS/US-15-owner-record.txt"
  : > "$RECORD_FILE"
  record "setup: scratch $SCRATCH_REL created for snapshots/probes/logs (removed at exit unless KEEP_SCRATCH=1)"
  if ! docker run --rm -v "$SCRATCH_ABS:/u15check:ro" "$IMAGE_REF" sh -c 'test -d /u15check' >/dev/null 2>&1; then
    echo "FATAL: the scratch dir cannot be bind-mounted into containers — add the repository's path" >&2
    echo "to Docker Desktop → Settings → Resources → File Sharing, then rerun." >&2
    exit 1
  fi
  expected "the scratch dir is bind-mountable into containers (Docker Desktop File Sharing)"
  observed "scratch $SCRATCH_REL mounts into the stack image read-only"

  if [ ! -f "$REPO_ROOT/$TASK_RULES_REPO_PATH" ]; then
    printf 'FATAL: rules config %s not found (ADR-4 versioned config).\n' "$TASK_RULES_REPO_PATH" >&2
    exit 1
  fi

  # Resolve the compose contract out of deploy/.env. Values (host paths etc.)
  # live in variables only — never printed.
  CONTAINER_ACTIVITY_PATH=$(env_value ACTIVITY_DB_PATH)
  [ -n "$CONTAINER_ACTIVITY_PATH" ] || CONTAINER_ACTIVITY_PATH="$ACTIVITY_DB_PATH_DEFAULT"
  OPENCODE_DB=$(env_value OPENCODE_DB_FILENAME)
  [ -n "$OPENCODE_DB" ] || OPENCODE_DB="$OPENCODE_DB_FILENAME_DEFAULT"
  OPENCODE_DIR=$(env_value OPENCODE_DATA_DIR_HOST)
  AGENT_DIR=$(env_value AGENT_TOOL_DATA_DIR_HOST)
  AGENT_DB=$(env_value AGENT_TOOL_DB_FILENAME)
  local missing_env=""
  [ -n "$OPENCODE_DIR" ] || missing_env="$missing_env OPENCODE_DATA_DIR_HOST"
  [ -n "$AGENT_DIR" ]    || missing_env="$missing_env AGENT_TOOL_DATA_DIR_HOST"
  [ -n "$AGENT_DB" ]     || missing_env="$missing_env AGENT_TOOL_DB_FILENAME"
  if [ -n "$missing_env" ]; then
    printf 'FATAL: deploy/.env is missing required variable(s):%s — see deploy/.env.example.\n' "$missing_env" >&2
    exit 1
  fi
  # Container-side --db arguments mirror deploy/RUNBOOK.md's commands exactly.
  OPENCODE_DB_ARG="/tool-data/opencode/$OPENCODE_DB"
  AGENT_DB_ARG="/tool-data/agent/$AGENT_DB"
  expected "deploy/.env resolves the importer contract (source dirs, db file names — no values printed)"
  observed "stack context resolved from deploy/ (AC-7 entry points: dist/import/backfillCli.js, dist/import/reclassifyCli.js)"

  ask "Pre-flight looks right — proceed to the pre-touch snapshot?"
}

# ---------------------------------------------------------------------------
# Phase 2 — "rule-edit snapshot": deep snapshot of the stored task_type
# state BEFORE touching anything. Serves: the Uncategorised-share baseline
# and the restore pin of the reclassify round-trip (AC-7 second half).
# ---------------------------------------------------------------------------
share_pre=""
snap_pre_exists=0
phase2_baseline_snapshot() {
  phase "Phase 2/6 — pre-touch deep snapshot of the stored task_type state"
  mkdir -p "$SCRATCH_ABS/snapshots"
  SNAP2="$SCRATCH_ABS/snapshots/phase2.db"
  if ! snapshot_activity "$SNAP2"; then
    snap_pre_exists=0
    record "phase2: no activity.db on the volume yet — pre-touch baseline rows=0, Uncategorised share n/a (first run)"
    observed "no activity.db yet: pre-touch rows=0, Uncategorised share n/a"
    ask "The first-run backfill will create the database. Proceed to the backfill?"
    return 0
  fi
  snap_pre_exists=1
  local ig rows
  ig=$(check_integrity "$SNAP2")
  dump_all "$SCRATCH_ABS/snapshots/phase2.db" > "$SCRATCH_ABS/phase2.all"
  dump_nontask "$SCRATCH_ABS/snapshots/phase2.db" > "$SCRATCH_ABS/phase2.nontask"
  rows=$(rows_in_dump "$SCRATCH_ABS/phase2.all")
  share_pre=$(share_from_dump "$SCRATCH_ABS/phase2.all")
  expected "a scratch copy of activity.db answering PRAGMA integrity_check = ok (copy + -wal sidecars first)"
  observed "integrity_check = $ig on the phase-2 snapshot copy"
  expected "per-day per-tool SUM/COUNT snapshot of usage_event taken BEFORE anything runs"
  observed "pre-touch usage_event rows = $rows ; Uncategorised share = ${share_pre}%"
  note "  per-tool rows | days stored so far:"
  sqlite3 -noheader -separator "$SEP" "$SNAP2" \
    "SELECT tool, COUNT(*), COUNT(DISTINCT day_local) FROM usage_event GROUP BY tool ORDER BY tool;" \
    | tr '\037' '|' | sed 's/^/    /' || true
  record "phase2: pre-touch usage_event rows=$rows, Uncategorised share=${share_pre}% (integrity $ig)"
  ask "Baseline recorded — proceed to the live-data backfill? (it WRITES via the compose importer)"
}

# ---------------------------------------------------------------------------
# Phases 3 + 4 — one backfill over live data via the compose importer, with
# docker stats sampling in flight. Serves: AC-7's first half (exit 0; the
# success line's events_written / skip-signal numbers) and the NFR-17
# MUST-check peak importer memory.
# ---------------------------------------------------------------------------
BACKFILL_LINE=""
BACKFILL_CODE=0
PEAK_MIB=0
STATS_SAMPLES=0
POST_SNAP_OK=0
BF_SINCE=""
BF_UNTIL=""

sample_stats() {
  local line mib
  line=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' 2>/dev/null | grep importer | head -n 1 || true)
  [ -n "$line" ] || return 0
  mib=$(to_mib "${line#* }")
  STATS_SAMPLES=$((STATS_SAMPLES + 1))
  PEAK_MIB=$(awk -v a="$PEAK_MIB" -v b="$mib" 'BEGIN { printf "%.3f", (b > a) ? b : a }')
}

phase3_backfill() {
  phase "Phase 3/6 — first-run backfill over live data via the compose importer"
  note "The command mirrors deploy/RUNBOOK.md 'How:' (entry point + flags):"
  note "  docker compose run --rm importer node dist/import/backfillCli.js \\"
  note "    --tool opencode --db /tool-data/opencode/<db> --tool agent-tool --db /tool-data/agent/<db>"
  note "It reruns the merged window filter + adapters + ADR-4 rule engine over"
  note "up to twelve Asia/Singapore calendar months and upserts each event once."
  ask "Tools idle, nightly window clear — run the backfill now? (peak-memory sampling starts with it)"

  local LOG t0 t1
  LOG="$SCRATCH_ABS/backfill.log"
  t0=$(date +%s)
  ( run_compose run -T --rm importer node dist/import/backfillCli.js \
      --tool opencode --db "$OPENCODE_DB_ARG" \
      --tool agent-tool --db "$AGENT_DB_ARG" \
      > "$LOG" 2>&1 ) &
  local bf_pid=$!

  # Phase 4 rides along: sample docker stats for the importer container
  # while the run is alive (NFR-17 MUST-check figure).
  PEAK_MIB=0
  STATS_SAMPLES=0
  while kill -0 "$bf_pid" 2>/dev/null; do
    sample_stats || true
    sleep "$STATS_SAMPLE_SECONDS"
  done
  BACKFILL_CODE=0
  wait "$bf_pid" || BACKFILL_CODE=$?
  t1=$(date +%s)

  BACKFILL_LINE=$(grep -E '^import:(success|failed)' "$LOG" | tail -n 1 || true)
  [ -n "$BACKFILL_LINE" ] || BACKFILL_LINE="(no summary line — see $SCRATCH_REL/backfill.log)"
  expected "exit code 0 and one sanitised summary line (import:success ... events_written=<n> wall_ms=<n>)"
  observed "backfill exit code = $BACKFILL_CODE; summary line (sanitised by contract — counts and dates only):"
  note "      $BACKFILL_LINE"
  note "      (host wall clock $((t1 - t0)) s for the whole compose run)"

  local es ew folded wall days days_count
  es=$(summary_field "$BACKFILL_LINE" events_seen);     [ -n "$es" ]     || es=0
  ew=$(summary_field "$BACKFILL_LINE" events_written);  [ -n "$ew" ]     || ew=0
  folded=$(summary_field "$BACKFILL_LINE" rows_folded); [ -n "$folded" ] || folded=0
  wall=$(summary_field "$BACKFILL_LINE" wall_ms);       [ -n "$wall" ]   || wall=0
  days=$(summary_field "$BACKFILL_LINE" days)
  if [ -n "$days" ]; then
    days_count=$(printf '%s\n' "$days" | tr ',' '\n' | wc -l | tr -d ' ')
  else
    days_count=0
  fi
  local fallbacks
  fallbacks=$(summary_field "$BACKFILL_LINE" model_fallbacks); [ -n "$fallbacks" ] || fallbacks=0
  local window
  window=$(summary_field "$BACKFILL_LINE" window)
  BF_SINCE=${window%%/*}
  BF_UNTIL=${window##*/}
  if ! valid_instant "$BF_SINCE" || ! valid_instant "$BF_UNTIL"; then
    echo "FATAL: could not read a sane window= off the backfill line — aborting before the probes." >&2
    exit 1
  fi
  if [ "$es" = "0" ]; then
    note "NOTE: events_seen=0 exercises the window filter, not the mapping —"
    note "per the sprint gate-pass discipline such a run may NOT be recorded as AC-7 passing."
  fi
  record "phase3: backfill exit=$BACKFILL_CODE events_seen=$es events_written=$ew model_fallbacks=$fallbacks rows_folded=$folded wall_ms=$wall days=$days_count (12-month SGT-anchored first-run window)"

  # Snapshot the post-backfill state for the probe comparison (reads hit
  # this scratch copy, never the volume).
  if snapshot_activity "$SCRATCH_ABS/post-backfill.db"; then
    POST_SNAP_OK=1
  else
    observed "post-backfill snapshot failed — the straight-from-source probes cannot run"
  fi

  phase "Phase 4/6 — peak importer memory during the backfill (NFR-17 MUST-check)"
  expected "a peak Mem Usage sample from docker stats --no-stream for the importer container"
  if [ "$STATS_SAMPLES" = "0" ]; then
    observed "NO samples captured — the run finished inside a sampling gap"
    note "  → re-run the backfill (a second identical-window run changes 0 rows and is safe)"
    note "    while watching 'docker stats', or lower STATS_SAMPLE_SECONDS, before recording NFR-17."
    record "phase4: peak importer memory NOT captured (0 docker stats samples) — NFR-17 figure owed"
  else
    observed "peak importer Mem Usage = ${PEAK_MIB} MiB over $STATS_SAMPLES docker stats --no-stream samples (${STATS_SAMPLE_SECONDS}s period)"
    record "phase4: peak importer memory = ${PEAK_MIB} MiB ($STATS_SAMPLES samples, docker stats --no-stream)"
  fi

  ask "Backfill + peak-memory recorded — proceed to the straight-from-source probe equality?"
}

# ---------------------------------------------------------------------------
# Phase 3b — per-tool per-day probe equality between the imported rows and a
# probe read straight from the tools' source databases (the US-26/US-27
# probe shapes; copy-before-read with -wal sidecars into the scratch dir).
# Serves: AC-7's "every tool's per-day totals equal to a probe read straight
# from each source".
# ---------------------------------------------------------------------------
probe_overall_ok=1
phase3b_probe_equality() {
  phase "Phase 3b/6 — per-tool per-day equality: imported rows vs straight-from-source probes"
  mkdir -p "$SCRATCH_ABS/probes"
  expected "every tool's imported per-day totals equal a probe read from a COPY of its source db"

  if [ "$POST_SNAP_OK" != "1" ]; then
    observed "no post-backfill snapshot — probes NOT RUN for both tools"
    probe_overall_ok=0
    record "phase3b: both source probes NOT RUN (post-backfill snapshot unavailable)"
    return 0
  fi

  local ig
  # ---- opencode -----------------------------------------------------------
  local oc_copy
  if oc_copy=$(copy_source_db "$OPENCODE_DIR/$OPENCODE_DB" opencode); then
    ig=$(check_integrity "$oc_copy")
    note "opencode source copy integrity_check = $ig (main file + -wal/-shm sidecars copied to the scratch dir first; only the copies are read)"
    dump_imported_daily "$SCRATCH_ABS/post-backfill.db" opencode "$BF_SINCE" "$BF_UNTIL" > "$SCRATCH_ABS/probes/opencode.imported"
    probe_opencode_daily "$oc_copy" "$BF_SINCE" "$BF_UNTIL" > "$SCRATCH_ABS/probes/opencode.probe"
    if compare_daily "opencode" "$SCRATCH_ABS/probes/opencode.imported" "$SCRATCH_ABS/probes/opencode.probe" "probe-opencode"; then
      record "phase3b: opencode per-day imported totals EQUAL the straight-from-source probe ($(rows_in_dump "$SCRATCH_ABS/probes/opencode.imported") days; source copy integrity $ig)"
    else
      probe_overall_ok=0
      record "phase3b: opencode per-day probe MISMATCHED ($(diff_rows "$SCRATCH_ABS/probes/opencode.imported" "$SCRATCH_ABS/probes/opencode.probe") rows) — owner recorded an explanation"
    fi
  else
    observed "opencode: source db not found — probe NOT RUN for this tool"
    probe_overall_ok=0
    record "phase3b: opencode source probe NOT RUN (source db not copyable)"
  fi

  # ---- agent-tool (US-26/US-27 pass shapes) --------------------------------
  local ag_copy
  if ag_copy=$(copy_source_db "$AGENT_DIR/$AGENT_DB" agent-tool); then
    ig=$(check_integrity "$ag_copy")
    note "Agent-tool source copy integrity_check = $ig (main file + -wal/-shm sidecars copied to the scratch dir first; only the copies are read)"
    dump_imported_daily "$SCRATCH_ABS/post-backfill.db" agent-tool "$BF_SINCE" "$BF_UNTIL" > "$SCRATCH_ABS/probes/agent-tool.imported"
    probe_agent_daily "$ag_copy" "$BF_SINCE" "$BF_UNTIL" > "$SCRATCH_ABS/probes/agent-tool.probe-rows"
    probe_agent_pair_daily "$ag_copy" "$BF_SINCE" "$BF_UNTIL" > "$SCRATCH_ABS/probes/agent-tool.probe-pairs"
    local rowsn pairs unusable
    rowsn=$(sqlite3 "$ag_copy" "SELECT COUNT(*) FROM $AGENT_USAGE_TABLE;")
    pairs=$(sqlite3 "$ag_copy" "SELECT COUNT(*) FROM (SELECT 1 FROM $AGENT_USAGE_TABLE GROUP BY $AGENT_COL_SESSION, $AGENT_COL_MODEL);")
    unusable=$(sqlite3 "$ag_copy" "SELECT COUNT(*) FROM (SELECT CASE WHEN typeof($AGENT_COL_INSTANT) IN ('integer','real') THEN 1 WHEN typeof($AGENT_COL_INSTANT_FALLBACK) IN ('integer','real') THEN 1 END AS x FROM $AGENT_USAGE_TABLE) WHERE x IS NULL;")
    note "      usage rows = $rowsn ; distinct (session, model) pairs = $pairs ; rows with no usable instant = $unusable (the adapter's numeric skip signals cover these)"
    if compare_daily "agent-tool (row-level probe)" "$SCRATCH_ABS/probes/agent-tool.imported" "$SCRATCH_ABS/probes/agent-tool.probe-rows" "probe-agent-rows"; then
      record "phase3b: agent-tool row-level per-day totals EQUAL the straight-from-source probe ($(rows_in_dump "$SCRATCH_ABS/probes/agent-tool.imported") days; usage rows=$rowsn, pairs=$pairs, unusable instants=$unusable, integrity $ig)"
    else
      note "  (row-level can legitimately differ only when one (session, model) pair straddles SGT"
      note "   midnight — the settled grain buckets a pair at its LATER instant; check the pair probe:)"
      if compare_daily "agent-tool (settled-grain pair probe)" "$SCRATCH_ABS/probes/agent-tool.imported" "$SCRATCH_ABS/probes/agent-tool.probe-pairs" "probe-agent-pairs"; then
        record "phase3b: agent-tool row-level probe differed once (midnight-straddling pair shape) while the settled-grain pair probe EQUALS the imported totals exactly — explanation recorded"
      else
        probe_overall_ok=0
        record "phase3b: agent-tool per-day probe MISMATCHED on both shapes ($(diff_rows "$SCRATCH_ABS/probes/agent-tool.imported" "$SCRATCH_ABS/probes/agent-tool.probe-rows") row-level / $(diff_rows "$SCRATCH_ABS/probes/agent-tool.imported" "$SCRATCH_ABS/probes/agent-tool.probe-pairs") pair) — owner recorded an explanation"
        ask "The agent-tool totals disagree with the source on both probe shapes. Inspect the printed tables, then confirm you have noted an explanation for the record. (press ENTER)"
      fi
    fi
  else
    observed "agent-tool: source db not found — probe NOT RUN for this tool"
    probe_overall_ok=0
    record "phase3b: agent-tool source probe NOT RUN (source db not copyable)"
  fi

  ask "Probe equality recorded — proceed to the reclassify round-trip?"
}

# ---------------------------------------------------------------------------
# Phase 5 — reclassify round-trip. Serves: AC-7's second half — the owner
# edits ONE task rule; reclassify moves ONLY task_type (deep compare of all
# other columns on scratch copies); the "Uncategorised" share moves as a
# number; the sources_aged skip signal is 0 or recorded-and-explained
# (ADR-7 aged-out rows keep their stored label); revert + rerun restores the
# previous classification exactly.
# ---------------------------------------------------------------------------
phase5_reclassify() {
  phase "Phase 5/6 — reclassify round-trip (rule edit -> reclassify -> revert -> reclassify)"

  if ! snapshot_activity "$SCRATCH_ABS/phase5.pre.db"; then
    echo "FATAL: activity.db unreadable before reclassify." >&2
    exit 1
  fi
  dump_all "$SCRATCH_ABS/phase5.pre.db" > "$SCRATCH_ABS/phase5.pre.all"
  dump_nontask "$SCRATCH_ABS/phase5.pre.db" > "$SCRATCH_ABS/phase5.pre.nontask"
  local rows_pre share5
  rows_pre=$(rows_in_dump "$SCRATCH_ABS/phase5.pre.all")
  share5=$(share_from_dump "$SCRATCH_ABS/phase5.pre.all")

  # Where the rules live (ADR-4 / spec decision 1): the versioned repo file
  # $TASK_RULES_REPO_PATH, baked into the image at /app/config/task-rules.json,
  # selectable per machine via TASK_RULES_CONFIG_PATH, per run via
  # --rules-config (highest precedence). THIS SCRIPT NEVER EDITS IT — the
  # owner edits a scratch COPY mounted read-only at /rules in the container.
  cp "$REPO_ROOT/$TASK_RULES_REPO_PATH" "$SCRATCH_ABS/$RULES_ORIGINAL_NAME"
  cp "$REPO_ROOT/$TASK_RULES_REPO_PATH" "$SCRATCH_ABS/$RULES_EDITED_NAME"
  note "Rules (spec): $TASK_RULES_REPO_PATH (repo, versioned) -> baked at /app/config/task-rules.json."
  note "This run reads /rules/$RULES_EDITED_NAME from the scratch dir — the repo file is NOT touched."
  pause "Edit ONE task rule in $SCRATCH_REL/$RULES_EDITED_NAME with your editor — e.g. widen one rule's match list so rows that are today '$UNCATEGORISED' gain that rule's task type (every taskType value must stay inside the file's own taskTypes list). Save the file, then press ENTER."

  if cmp -s "$SCRATCH_ABS/$RULES_ORIGINAL_NAME" "$SCRATCH_ABS/$RULES_EDITED_NAME"; then
    note "The edited copy is byte-identical to the repo file — reclassify would move nothing."
    ask "Continue anyway (the round-trip still proves the 0-change pins)?"
  fi

  expected "reclassify exit 0, import:success line with events_written=<n>, wall_ms=<n>, and no sources_aged suffix (absence means the skip signal is 0)"
  local RC_LOG rc_code
  RC_LOG="$SCRATCH_ABS/reclassify-edited.log"
  ask "Run reclassify with the edited rules via the compose importer? (it may only ever write task_type)"
  # Entry point per deploy/RUNBOOK.md; --rules-config precedence per spec.
  rc_code=0
  run_compose run -T --rm -v "$SCRATCH_ABS:/rules:ro" importer node dist/import/reclassifyCli.js \
    --tool opencode --db "$OPENCODE_DB_ARG" \
    --tool agent-tool --db "$AGENT_DB_ARG" \
    --rules-config "/rules/$RULES_EDITED_NAME" \
    > "$RC_LOG" 2>&1 || rc_code=$?
  local rc_line rc_ew rc_aged rc_wall rc_outside
  rc_line=$(grep -E '^import:(success|failed)' "$RC_LOG" | tail -n 1 || true)
  rc_ew=$(summary_field "${rc_line:-}" events_written);  [ -n "$rc_ew" ]   || rc_ew=0
  rc_aged=$(summary_field "${rc_line:-}" sources_aged);  [ -n "$rc_aged" ] || rc_aged=0
  rc_wall=$(summary_field "${rc_line:-}" wall_ms);       [ -n "$rc_wall" ] || rc_wall=0
  observed "reclassify (edited rules): exit=$rc_code; line: ${rc_line:-<none — see $SCRATCH_REL/reclassify-edited.log>}"

  if ! snapshot_activity "$SCRATCH_ABS/phase5.post.db"; then
    echo "FATAL: activity.db unreadable after reclassify." >&2
    exit 1
  fi
  dump_all "$SCRATCH_ABS/phase5.post.db" > "$SCRATCH_ABS/phase5.post.all"
  dump_nontask "$SCRATCH_ABS/phase5.post.db" > "$SCRATCH_ABS/phase5.post.nontask"
  local rows_post share_edited n_nontask moved
  rows_post=$(rows_in_dump "$SCRATCH_ABS/phase5.post.all")
  share_edited=$(share_from_dump "$SCRATCH_ABS/phase5.post.all")
  n_nontask=$(diff_rows "$SCRATCH_ABS/phase5.pre.nontask" "$SCRATCH_ABS/phase5.post.nontask")
  moved=$(sqlite3 "$SCRATCH_ABS/phase5.pre.db" \
    "ATTACH '$SCRATCH_ABS/phase5.post.db' AS p; SELECT COUNT(*) FROM usage_event u JOIN p.usage_event q ON u.tool=q.tool AND u.source_id=q.source_id WHERE u.task_type IS NOT q.task_type;")
  rc_outside=$(count_types_outside_config "$SCRATCH_ABS/phase5.post.db" "$SCRATCH_ABS/$RULES_EDITED_NAME")

  expected "row count unchanged by reclassify (FR-17: the same (tool, source_id) rows, never twins)"
  observed "usage_event rows: $rows_pre before reclassify = $rows_post after"
  expected "every column EXCEPT task_type byte-equal across the reclassify (deep compare on scratch copies)"
  observed "non-task_type deep compare (ids, tokens, prompts, instants, day_local, model): $n_nontask differing rows"
  expected "some rows moved task_type as the rule intends — the 'Uncategorised' share moves as a number"
  observed "task_type moved on $moved rows; Uncategorised share ${share5}% -> ${share_edited}% (delta $(pct_delta "$share5" "$share_edited") points)"
  expected "no stored task_type outside the rules file's own taskTypes list (task-type space containment)"
  observed "task_types outside the edited rules' taskTypes: ${rc_outside:-ERR}"

  # The ADR-7 skip signal: sources_aged is 0, or recorded-and-explained
  # (stored rows whose source record aged out of the tools' logs keep their
  # stored task_type; the signal is a bare number — AC-5).
  expected "skip signal sources_aged = 0 (the tools' retention still covers the window)"
  if [ "$rc_aged" != "0" ]; then
    observed "sources_aged = $rc_aged — per ADR-7 those rows' sources aged out and keep their stored labels"
    note "   (the skip signal is a bare number by contract — nothing else is printed about them)"
    ask "Record sources_aged=$rc_aged with a one-line explanation (sources aged out; retention shorter than the 12-month window)?"
  else
    observed "no sources_aged suffix on the line => skip signal = 0"
  fi
  record "phase5: reclassify (edited rules) exit=$rc_code events_written=$rc_ew sources_aged=$rc_aged wall_ms=$rc_wall; rows $rows_pre -> $rows_post; non-task_type diffs=$n_nontask; task_type moved=$moved; Uncategorised ${share5}% -> ${share_edited}% (delta $(pct_delta "$share5" "$share_edited")); types-outside-config=${rc_outside:-ERR}"

  # Revert + rerun: the repo rules file was never touched, so its scratch
  # copy is the exact revert of the owner's edit.
  ask "Run the revert: reclassify again under the ORIGINAL rules copy to restore the previous classification?"
  local RV_LOG rv_code rv_line rv_ew rv_aged
  RV_LOG="$SCRATCH_ABS/reclassify-revert.log"
  rv_code=0
  run_compose run -T --rm -v "$SCRATCH_ABS:/rules:ro" importer node dist/import/reclassifyCli.js \
    --tool opencode --db "$OPENCODE_DB_ARG" \
    --tool agent-tool --db "$AGENT_DB_ARG" \
    --rules-config "/rules/$RULES_ORIGINAL_NAME" \
    > "$RV_LOG" 2>&1 || rv_code=$?
  rv_line=$(grep -E '^import:(success|failed)' "$RV_LOG" | tail -n 1 || true)
  rv_ew=$(summary_field "${rv_line:-}" events_written); [ -n "$rv_ew" ]   || rv_ew=0
  rv_aged=$(summary_field "${rv_line:-}" sources_aged); [ -n "$rv_aged" ] || rv_aged=0

  if ! snapshot_activity "$SCRATCH_ABS/phase5.revert.db"; then
    echo "FATAL: activity.db unreadable after the revert reclassify." >&2
    exit 1
  fi
  dump_all "$SCRATCH_ABS/phase5.revert.db" > "$SCRATCH_ABS/phase5.revert.all"
  local n_restore restored_share
  n_restore=$(diff_rows "$SCRATCH_ABS/phase5.pre.all" "$SCRATCH_ABS/phase5.revert.all")
  restored_share=$(share_from_dump "$SCRATCH_ABS/phase5.revert.all")
  expected "revert + rerun restores the pre-reclassify classification EXACTLY (deep compare incl. task_type: 0 differing rows)"
  observed "restoration compare vs the pre-reclassify deep snapshot: $n_restore differing rows"
  expected "the 'Uncategorised' share back to its pre-reclassify number"
  observed "Uncategorised share after the revert run: ${restored_share}% (pre-edit baseline was ${share5}%)"

  if [ "$snap_pre_exists" = "1" ] && [ -s "$SCRATCH_ABS/phase2.all" ]; then
    note "  (context for the record: the phase-2 pre-touch snapshot held $(rows_in_dump "$SCRATCH_ABS/phase2.all") rows / share $(share_from_dump "$SCRATCH_ABS/phase2.all")%; the"
    note "   backfill's added rows are the only expected delta there — reclassify's own before/after"
    note "   equality is the two OBSERVED lines above, taken immediately around the reclassify pair)"
  fi
  record "phase5: revert+rerun exit=$rv_code events_written=$rv_ew sources_aged=$rv_aged; restore diffs=$n_restore (0 = previous classification restored exactly); Uncategorised back to ${restored_share}% (pre-edit was ${share5}%)"
  ask "Round-trip recorded — proceed to the final summary?"
}

# ---------------------------------------------------------------------------
# Phase 6 — the checklist to copy into the US-15 story file's record.
# Agreements, statuses, counts and numbers only — never row values.
# ---------------------------------------------------------------------------
phase6_summary() {
  phase "Phase 6/6 — owner record (copy these lines into the US-15 story's record)"
  note "All lines below are agreements/counts/numbers (AC-7: counts and shapes only)."
  note "Do NOT copy scratch dump content (source ids, model strings) into the story file."
  printf -- '---------------------------------------------------------------\n'
  cat "$RECORD_FILE" 2>/dev/null || note "(record file empty)"
  printf -- '---------------------------------------------------------------\n'
  local tally
  tally="exit=$BACKFILL_CODE"
  if [ "$STATS_SAMPLES" != "0" ]; then tally="$tally peak-importer-MiB=$PEAK_MIB ($STATS_SAMPLES samples)"; fi
  if [ "$probe_overall_ok" = "1" ]; then tally="$tally per-day-probes-equal"; fi
  note "Suggested AC-7 verdicts to write down:"
  note "  - backfill via the compose importer service: $tally"
  note "  - rule edit -> reclassify: only task_type moved, Uncategorised share moved as a number,"
  note "    skip signal 0 or recorded-and-explained (see the phase5 RECORD lines above)"
  note "  - revert + rerun: previous classification restored exactly (restore diffs = 0)"
  note "Reminder: the story record carries counts and shapes only; the scratch"
  note "dumps are working files and never go into git."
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
  printf 'US-15 owner acceptance run — backfill + reclassify via the compose importer service.\n'
  printf 'Working from this repository checkout; only repo-relative paths are shown.\n'

  phase1_preflight
  phase2_baseline_snapshot
  phase3_backfill
  phase3b_probe_equality
  phase5_reclassify
  phase6_summary

  printf '\nOwner script complete — record the [r] lines in the US-15 story file.\n'
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
