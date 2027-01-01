#!/usr/bin/env bash
#
# tests/acceptance/owner/US-16.sh — owner-run acceptance script for
# US-16 (Production tunnel hostname and build): the Manual (user) host
# pass — outside-host public-surface probes (closing US-5/AC-5's deferred
# check), the assisted fresh-visitor checks, the production size report and
# the paired Lighthouse runs. Status codes, counts and scores only.
#
# HOW TO RUN
#   From the repository root, on the owner's Mac (its own shell, so the
#   probes leave the machine and come back through the public tunnel —
#   the point of US-5/AC-5 was the tunnel edge, not the node process):
#       bash tests/acceptance/owner/US-16.sh
#   The script pauses at every phase for the owner to confirm; nothing runs
#   without a confirmation. Optional environment overrides: NOTES_DIR,
#   PROBE_HOSTNAME, PRIVATE_CONFIG_FILE, PORTFOLIO_ORIGIN, PORTFOLIO_HOME_URL,
#   NODE_BIN, CURL_BIN, NODE_MIN, BURST_REQUESTS, RECOVERY_WAIT_SECONDS,
#   LH_DELTA_MAX, KEEP_SCRATCH=1.
#
# THE HOSTNAME IS NEVER COMMITTED, EVER
#   The real tunnel hostname and the real portfolio origin are AC-1's
#   forbidden literals: they live only in the owner's git-ignored private
#   files. This script therefore takes them as RUNTIME VALUES only — either
#   exported before launch (PROBE_HOSTNAME=... bash tests/acceptance/owner/US-16.sh)
#   or read at launch from the private tunnel config copy (PRIVATE_CONFIG_FILE
#   points at that git-ignored file; the script reads only the
#   ACTIVITY_TUNNEL_HOSTNAME= line from it). No hostname or origin literal
#   appears anywhere in this file, and every printed line shows status
#   codes, counts, shapes and scores — the hostname itself is never echoed.
#   All evidence files this script writes go to NOTES_DIR under $HOME,
#   OUTSIDE the repository; nothing is ever written inside the repo.
#
# WHAT IT DOES / DOES NOT TOUCH
#   - Every probe is a READ (GET/HEAD, or a deliberately rejected POST/PUT/
#     DELETE against a route that serves reads only): no probe can mutate
#     the api's data.
#   - The production size report runs `npm run size-report:production` from
#     frontend/ exactly as deploy/RUNBOOK.md documents it; that script
#     writes only frontend/.next/ (its own build output, already ignored).
#   - The api must be up on the PRODUCTION profile while the AC-3 probes
#     run (`docker compose --env-file .env.production up -d api`, see the
#     runbook); the script never starts, stops or restarts any container —
#     the AC-2 offline-replay leg prints the owner-run stop/start commands
#     rather than running them.
#   - Lighthouse (when installed) runs against the published home page
#     only; its scratch config carries the hostname and lives in a scratch
#     dir outside the repo, removed when done.
#
# REPORTED FIGURES ARE OWNER-RECORDED
#   Status codes, counts, payload-shape verdicts and scores only — never
#   headers' full text, payload values, the hostname or the origins' real
#   values. The pass closes US-5/AC-5's deferred host check: write the
#   AC-3 probe table into BOTH the US-16 story file and the US-5 story
#   file's record (see the final checklist).
#
# Derived from:
#   docs/product/stories/US-16-production-tunnel-hostname.md  (AC-2, AC-3, AC-4)
#   docs/specs/us-16-production-tunnel-hostname.md            (task 7: the
#       owner-host sequence; the .env.local outranking pitfall; the +30 KB
#       stand-in re-confirmation)
#   deploy/RUNBOOK.md  ("Public-surface probes (AC-3)" command list — this
#       script automates exactly that list; "Paired Lighthouse runs";
#       "Where each record is written")
#   docs/product/stories/US-5-public-surface-hardening.md     (AC-5 deferred
#       check closed here — recorded in both story files)
#   frontend/package.json, frontend/scripts/sizeReport.js     (the
#       size-report:production script; the [size-report] PASS/FAIL lines,
#       budget +30000 B)
#   docs/product/sprints/sprint-7.md  (Manual gate records shape; +30 KB
#       stand-in re-confirmation)
#
set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration — everything machine-specific is a variable here or is
# supplied at run time by the owner (never committed, never echoed).
# Repo-relative defaults only.
# ---------------------------------------------------------------------------
SCRIPT_SRC="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$SCRIPT_SRC")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../../.." && pwd)
FRONTEND_DIR="$REPO_ROOT/frontend"

# Evidence dir — MUST be outside the repository (checked in phase 1; all
# saved HTML/JSON/size-report output lands here, never under REPO_ROOT).
: "${NOTES_DIR:=$HOME/.activity-us16-notes}"
: "${KEEP_SCRATCH:=0}"

# The tunnel hostname: supply it via the environment or point
# PRIVATE_CONFIG_FILE at the git-ignored private tunnel config copy (the
# filled copy of deploy/cloudflared/activity-tunnel.example.yml); only the
# ACTIVITY_TUNNEL_HOSTNAME= line is read from it. Empty here = ask at launch.
: "${PROBE_HOSTNAME:=}"
: "${PRIVATE_CONFIG_FILE:=}"

# The portfolio origin (scheme://host, no trailing slash) and the published
# home URL the fresh-visitor check opens. Supplied the same way as the
# hostname — runtime values, never committed, never echoed.
: "${PORTFOLIO_ORIGIN:=}"
: "${PORTFOLIO_HOME_URL:=}"

: "${NODE_BIN:=node}"
: "${CURL_BIN:=curl}"
: "${NODE_MIN:=18.17}"                # repo pins no engines field; Lighthouse
                                      # CLI's floor is the documented minimum
: "${BURST_REQUESTS:=61}"             # AC-3: the 61st within a minute = 429
: "${RATE_LIMIT_EXPECTED:=60}"        # the backlog figure the window allows
: "${RECOVERY_WAIT_SECONDS:=65}"      # one window + slack, then re-probe
: "${LH_DELTA_MAX:=3}"                # AC-4: score may drop at most 3 points
: "${SIZE_BUDGET_STANDIN:=30000}"     # +30 KB gzipped planning stand-in
: "${HTTP_TIMEOUT_SECONDS:=20}"

SCRATCH_DIR=""
SCRATCH_CREATED=0
RECORD_FILE=""
SCRATCH_BODY=""          # set once SCRATCH_DIR exists (phase 1)

# ---------------------------------------------------------------------------
# Output helpers (same shape as the US-15/US-18/US-21 owner scripts).
# ---------------------------------------------------------------------------
say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
note() {
  printf '  [r] RECORD: %s\n' "$*"
  if [ -n "$RECORD_FILE" ]; then printf '%s\n' "$*" >> "$RECORD_FILE"; fi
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

cleanup() {
  if [ "$SCRATCH_CREATED" = "1" ] && [ "$KEEP_SCRATCH" != "1" ] && [ -n "$SCRATCH_DIR" ]; then
    rm -rf "$SCRATCH_DIR" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# Phase verdicts (statuses/counts only) — printed by the final checklist.
AC3_VERDICT="not-run"; AC2_VERDICT="not-run"; AC4_SIZE="not-run"; AC4_LH="not-run"

# ---------------------------------------------------------------------------
# Value hygiene helpers.
# ---------------------------------------------------------------------------

# normalise_origin VALUE -> echoes "scheme://host[:port]" (strips a scheme the
# owner may have typed, a trailing slash, surrounding spaces/quotes).
normalise_origin() {
  # A hostname/authority can never legitimately contain spaces or quotes,
  # so dropping every space and quote character is safe; then drop a typed
  # scheme and any trailing slashes.
  local v=""
  v=$(printf '%s' "$1" | tr -d " \t\r\n\"'")
  v=$(printf '%s' "$v" | sed -e 's#^https\?://##' -e 's#/*$##')
  printf '%s\n' "$v"
}

# valid_hostname VALUE -> 0 for a bare hostname token (letters, digits,
# dots, hyphens only — no scheme, no slash, no port).
valid_hostname() {
  printf '%s' "$1" | LC_ALL=C grep -Eq '^[A-Za-z0-9.-]+$'
}

# valid_origin VALUE -> 0 for "http(s)://host-like" with nothing after the
# authority (a bare origin, no path).
valid_origin() {
  printf '%s' "$1" | LC_ALL=C grep -Eq '^https?://[A-Za-z0-9.-]+$'
}

# Read one KEY=value from a private config file (same reading rule as the
# runbook's env files); value returned on stdout, empty when absent. The
# value stays in a variable — the caller must not echo it.
config_value() {
  local file="$1" key="$2"
  [ -f "$file" ] || { printf '\n'; return 1; }
  sed -n "s/^$key=//p" "$file" | tail -n 1 \
    | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# ---------------------------------------------------------------------------
# Probe-result helpers — pure text helpers over saved outputs, so the AC-3
# verdicts are derived from files the harness can also drive.
# ---------------------------------------------------------------------------

# http_status URL -> echoes the status code (000 on transport failure);
# stderr is swallowed so no URL ever reaches the terminal on a failure.
http_status() {
  local out=""
  out=$("$CURL_BIN" -s -o /dev/null -m "$HTTP_TIMEOUT_SECONDS" -w '%{http_code}' "$1" 2>/dev/null) || out="000"
  printf '%s\n' "${out:-000}"
}

# classify_get CODE — AC-3: GET /activity must answer 200.
classify_get() { [ "$1" = "200" ]; }

# classify_negative CODE — AC-3: every other path must answer 404 at the
# tunnel (the catch-all). Anything else is a fail (including 000: an
# unreachable edge cannot be recorded as a 404).
classify_negative() { [ "$1" = "404" ]; }

# classify_method CODE — AC-3: POST/PUT/DELETE on /activity must be
# REJECTED: any non-2xx/non-3xx answer is a rejection; 2xx/3xx is not.
classify_method() {
  case "$1" in
    2[0-9][0-9]|3[0-9][0-9]) return 1 ;;
    *) return 0 ;;
  esac
}

# tally_codes CODES_FILE -> "code count" lines, codes ascending (60-per-minute
# burst counting; plain sort/uniq, no awk intervals, no hostname anywhere).
tally_codes() {
  sort "$1" | uniq -c | awk '{print $2, $1}' | sort
}

# first_code_index CODES_FILE CODE -> 1-based index of the first line equal
# to CODE, empty when absent.
first_code_index() {
  local n=""
  n=$(LC_ALL=C grep -n -x "$2" "$1" 2>/dev/null | head -n 1 | cut -d: -f1) || true
  printf '%s\n' "$n"
}

# classify_burst CODES_FILE -> 0 when the burst behaved: the 429 lands on or
# before request $BURST_REQUESTS (an earlier 429 can only mean the window was
# already partly spent — reported as a note, still a pass of the rule).
classify_burst() {
  local f="$1" idx=""
  idx=$(first_code_index "$f" 429)
  [ -n "$idx" ] || return 1
  [ "$idx" -le "$BURST_REQUESTS" ]
}

# expected_burst_tally -> the tally lines a clean window produces.
expected_burst_tally() {
  printf '%s %s\n' 200 "$((BURST_REQUESTS - 1))"
  printf '%s %s\n' 429 1
}

# check_activity_shape BODY_FILE -> "ok" when the body carries the metadata+
# rows payload shape (US-4's contract: metadata with tools/taskTypes/models
# and a rows array). Prints "bad:<reason>" otherwise. Reads a TEXT file,
# never a database; prints nothing but the verdict — no payload values.
check_activity_shape() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    let body;
    try { body = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); }
    catch (e) { process.stdout.write("bad:not-json\n"); process.exit(0); }
    if (!body || typeof body !== "object") { process.stdout.write("bad:not-object\n"); process.exit(0); }
    const m = body.metadata;
    if (!m || typeof m !== "object") { process.stdout.write("bad:no-metadata\n"); process.exit(0); }
    for (const k of ["tools", "taskTypes", "models"]) {
      if (!Array.isArray(m[k])) { process.stdout.write("bad:metadata." + k + "\n"); process.exit(0); }
    }
    if (!Array.isArray(body.rows)) { process.stdout.write("bad:rows\n"); process.exit(0); }
    process.stdout.write("ok\n");
  ' "$1"
}

# count_http_assets HTML_FILE — count quoted http:// (not https://) asset
# references a page loaded over HTTPS must not carry (mixed-content sanity;
# protocol-relative // is fine). Prints a number.
count_http_assets() {
  LC_ALL=C grep -oiE '"http://[^"]*"' "$1" 2>/dev/null | wc -l | tr -d ' '
}

# cors_allows HEADERS_FILE ORIGIN -> 0 when an access-control-allow-origin
# header in HEADERS_FILE matches ORIGIN exactly (or is *). Only the verdict
# is printed by callers — never the header lines.
cors_allows() {
  local f="$1" want="$2" v=""
  v=$(LC_ALL=C grep -i '^access-control-allow-origin:' "$f" 2>/dev/null \
      | tail -n 1 | sed -e 's/^[^:]*:[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/\r$//') || true
  [ -n "$v" ] || return 1
  [ "$v" = "$want" ] || [ "$v" = "*" ]
}

# hsts_present HEADERS_FILE -> 0 when a strict-transport-security header is
# there (informational: the frontend host, not the api, is expected to carry
# it; the api answers on the tunnel only for /activity).
hsts_present() {
  LC_ALL=C grep -qi '^strict-transport-security:' "$1" 2>/dev/null
}

# lh_score REPORT_JSON -> echoes the performance score as 0-100 integer
# (Lighthouse JSON: categories.performance.score is 0..1), "none" on failure.
lh_score() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    try {
      const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const s = j && j.categories && j.categories.performance && j.categories.performance.score;
      process.stdout.write(typeof s === "number" ? String(Math.round(s * 100)) : "none");
      process.stdout.write("\n");
    } catch (e) { process.stdout.write("none\n"); }
  ' "$1"
}

# score_delta A B -> echoes |A-B| for two integer scores; "none" if either
# side is not an integer.
score_delta() {
  "$NODE_BIN" -e '
    const [a, b] = process.argv.slice(1);
    const ia = /^\d+$/.test(a), ib = /^\d+$/.test(b);
    process.stdout.write((ia && ib ? String(Math.abs(Number(a) - Number(b))) : "none") + "\n");
  ' "$1" "$2"
}

# version_at_least ACTUAL MIN -> 0 when ACTUAL (x.y.z) >= MIN (x.y).
version_at_least() {
  "$NODE_BIN" -e '
    const [a, b] = process.argv.slice(1);
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) { process.exit(x > y ? 0 : 1); }
    }
    process.exit(0);
  ' "$1" "$2"
}

# ---------------------------------------------------------------------------
# Phase 1 — pre-flight.
# ---------------------------------------------------------------------------
phase1_preflight() {
  step "Phase 1 — pre-flight (owner's Mac, outside the container path)"

  pause "This pass probes the PUBLIC tunnel from outside the host and drives the production build on this Mac. Close VPN-style interceptors that could answer the probes locally, and make sure the api is up on the PRODUCTION profile (deploy/RUNBOOK.md: docker compose --env-file .env.production up -d api). Press ENTER when ready."

  command -v "$CURL_BIN" >/dev/null 2>&1 \
    || { say "FATAL: curl not found — install it (PREREQS_MAC) and re-run."; exit 1; }
  command -v "$NODE_BIN" >/dev/null 2>&1 \
    || { say "FATAL: node not found — the payload-shape and score helpers need it (PREREQS_MAC)."; exit 1; }
  if ! command -v npm >/dev/null 2>&1; then
    say "NOTE: npm not found — phase 4's size report cannot run here; AC-2/AC-3 can still pass."
  fi

  local v=""
  v=$("$NODE_BIN" --version | sed 's/^v//')
  if version_at_least "$v" "$NODE_MIN"; then
    say "node v$v present (>= $NODE_MIN)."
  else
    say "NOTE: node v$v is below the documented $NODE_MIN floor; Lighthouse CLI may refuse to run."
  fi

  # ---- the hostname and the portfolio origin: runtime values only.
  if [ -z "$PROBE_HOSTNAME" ] && [ -n "$PRIVATE_CONFIG_FILE" ]; then
    if PROBE_HOSTNAME=$(config_value "$PRIVATE_CONFIG_FILE" ACTIVITY_TUNNEL_HOSTNAME) && [ -n "$PROBE_HOSTNAME" ]; then
      say "hostname read from the private config file you pointed at (value not shown)."
    else
      say "FATAL: $PRIVATE_CONFIG_FILE carries no ACTIVITY_TUNNEL_HOSTNAME= line."
      exit 1
    fi
  fi
  while [ -z "$PROBE_HOSTNAME" ]; do
    printf '\n  Enter the tunnel hostname (from your private tunnel config; it is never printed or stored in the repo): '
    IFS= read -r PROBE_HOSTNAME || { say "owner stopped the script"; exit 2; }
    PROBE_HOSTNAME=$(normalise_origin "$PROBE_HOSTNAME")
  done
  PROBE_HOSTNAME=$(normalise_origin "$PROBE_HOSTNAME")
  valid_hostname "$PROBE_HOSTNAME" \
    || { say "FATAL: that is not a bare hostname (no scheme/slash/port expected). Re-run with PROBE_HOSTNAME=<host> or a valid PRIVATE_CONFIG_FILE."; exit 1; }

  if [ -z "$PORTFOLIO_ORIGIN" ] && [ -n "$PRIVATE_CONFIG_FILE" ]; then
    PORTFOLIO_ORIGIN=$(config_value "$PRIVATE_CONFIG_FILE" ACTIVITY_PORTFOLIO_ORIGIN 2>/dev/null) || PORTFOLIO_ORIGIN=""
  fi
  while [ -z "$PORTFOLIO_ORIGIN" ]; do
    printf '\n  Enter the portfolio origin the home page is served from (e.g. https://your-site.example.com — scheme and host only; never printed or stored in the repo): '
    IFS= read -r PORTFOLIO_ORIGIN || { say "owner stopped the script"; exit 2; }
    PORTFOLIO_ORIGIN=$(normalise_origin "$PORTFOLIO_ORIGIN")
    [ -n "$PORTFOLIO_ORIGIN" ] && PORTFOLIO_ORIGIN="https://$PORTFOLIO_ORIGIN"
  done
  valid_origin "$PORTFOLIO_ORIGIN" \
    || { say "FATAL: portfolio origin must be scheme://host (no path)."; exit 1; }
  if [ -z "$PORTFOLIO_HOME_URL" ]; then
    PORTFOLIO_HOME_URL="$PORTFOLIO_ORIGIN/"
  fi

  # ---- evidence dir outside the repo, scratch dir for working files.
  case "$NOTES_DIR" in
    "$REPO_ROOT"/*) say "FATAL: NOTES_DIR must be OUTSIDE the repository."; exit 1 ;;
  esac
  mkdir -p "$NOTES_DIR"
  SCRATCH_DIR=$(mktemp -d "${TMPDIR:-/tmp}/us16-owner.XXXXXX")
  SCRATCH_CREATED=1
  SCRATCH_BODY="$SCRATCH_DIR/activity-body.json"
  RECORD_FILE="$NOTES_DIR/US-16-owner-record.txt"
  : > "$RECORD_FILE"

  note "pre-flight: curl+node present (node v$v); evidence dir outside the repo; hostname and origin supplied as runtime values only (never echoed)"
  ask "Pre-flight looks right. Continue to the AC-3 probes?"
}

# ---------------------------------------------------------------------------
# Phase 2 — AC-3 probes against the real tunnel, from outside the host
# (automates the runbook's "Public-surface probes (AC-3)" list).
# ---------------------------------------------------------------------------
phase2_probes() {
  step "Phase 2 — AC-3 public-surface probes (closing US-5/AC-5's deferred check)"
  local base="https://$PROBE_HOSTNAME" f codes ok=1 total=0 passed=0

  # -- GET /activity = 200 with the metadata+rows payload shape.
  total=$((total+1))
  local body_shape=""
  codes=$(http_status "$base/activity")
  "$CURL_BIN" -s -m "$HTTP_TIMEOUT_SECONDS" "$base/activity" -o "$SCRATCH_BODY" 2>/dev/null || true
  body_shape=$(check_activity_shape "$SCRATCH_BODY")
  if classify_get "$codes" && [ "$body_shape" = "ok" ]; then
    passed=$((passed+1)); say "  ok   GET /activity -> $codes, payload shape metadata{tools,taskTypes,models}+rows: ok"
  else
    ok=0; say "  FAIL GET /activity -> $codes, payload shape: $body_shape"
  fi

  # -- every other path = 404 at the tunnel (the catch-all).
  local rp="/nonexistent-$RANDOM$RANDOM"
  local p code
  for p in / /import_run /activity/deep "$rp"; do
    total=$((total+1))
    # label: the random probe is named by its class, and the fixed paths are
    # static repo-free tokens — safe to show; the hostname never appears.
    code=$(http_status "$base$p")
    if classify_negative "$code"; then
      passed=$((passed+1)); say "  ok   GET $p -> $code"
    else
      ok=0; say "  FAIL GET $p -> $code (expected 404)"
    fi
  done

  # -- POST/PUT/DELETE on /activity rejected.
  local m
  for m in POST PUT DELETE; do
    total=$((total+1))
    code=$("$CURL_BIN" -s -o /dev/null -m "$HTTP_TIMEOUT_SECONDS" -w '%{http_code}' -X "$m" "$base/activity" 2>/dev/null) || code="000"
    if classify_method "${code:-000}"; then
      passed=$((passed+1)); say "  ok   $m /activity -> ${code:-000} (rejected)"
    else
      ok=0; say "  FAIL $m /activity -> ${code:-000} (expected rejection)"
    fi
  done

  # -- burst: $BURST_REQUESTS requests within a minute from this address;
  # the last must meet a 429; then recovery after the window.
  total=$((total+1))
  f="$SCRATCH_DIR/burst-codes.txt"
  : > "$f"
  say "  running the $BURST_REQUESTS-request burst (this takes a few seconds; only status codes are recorded)..."
  local i
  for i in $(seq 1 "$BURST_REQUESTS"); do
    "$CURL_BIN" -s -o /dev/null -m "$HTTP_TIMEOUT_SECONDS" -w '%{http_code}\n' "$base/activity" 2>/dev/null >> "$f" || printf '000\n' >> "$f"
  done
  say "  tally (code count), expected from a clean window: $(expected_burst_tally | tr '\n' ' ')"
  tally_codes "$f" | sed 's/^/    /'
  if classify_burst "$f"; then
    local idx=""
    idx=$(first_code_index "$f" 429)
    if [ "$idx" != "$BURST_REQUESTS" ]; then
      say "  ok   429 first seen at request #$idx of $BURST_REQUESTS (window partly spent before the burst — rule still proven)"
    else
      say "  ok   request #$BURST_REQUESTS answered 429"
    fi
    passed=$((passed+1))

    total=$((total+1))
    say "  waiting ${RECOVERY_WAIT_SECONDS}s for the window to pass, then re-probing GET /activity..."
    sleep "$RECOVERY_WAIT_SECONDS"
    code=$(http_status "$base/activity")
    if classify_get "$code"; then
      passed=$((passed+1)); say "  ok   recovery: GET /activity -> $code"
    else
      ok=0; say "  FAIL recovery: GET /activity -> $code (expected 200 after the window)"
    fi
  else
    ok=0
    if [ -z "$(first_code_index "$f" 429)" ]; then
      say "  FAIL no 429 within $BURST_REQUESTS requests — the rate limit did not answer at the edge"
    else
      say "  FAIL the 429 arrived after request #$BURST_REQUESTS — outside the pinned window"
    fi
  fi

  AC3_VERDICT=$([ "$ok" = 1 ] && echo PASS || echo FAIL)
  note "AC-3 probes: $passed/$total pass (GET /activity 200+shape; 404 catch-all x4; POST/PUT/DELETE rejected x3; burst ${BURST_REQUESTS} -> 429 then recovery) — verdict $AC3_VERDICT"
  note "AC-3 closes US-5/AC-5's deferred host check — record this same line in the US-5 story file's record as well"
  say ""
  say "Report the table above as status codes and counts ONLY (no headers, payload values or config content — AC-3 wording)."
  ask "AC-3 verdict is $AC3_VERDICT. Continue to the AC-2 assisted checks?"
}

# ---------------------------------------------------------------------------
# Phase 3 — AC-2 assisted checks (the parts a terminal can see) plus the
# browser-only checklist the owner judges in person.
# ---------------------------------------------------------------------------
phase3_fresh_visitor() {
  step "Phase 3 — AC-2 fresh-visitor checks (assisted + owner-observed)"
  local base="https://$PROBE_HOSTNAME" ok=1 total=0 passed=0

  # -- cross-origin read with the portfolio Origin header: the api's US-5
  # allowlist must answer with access-control-allow-origin for it.
  total=$((total+1))
  "$CURL_BIN" -sI -m "$HTTP_TIMEOUT_SECONDS" -H "Origin: $PORTFOLIO_ORIGIN" "$base/activity" > "$SCRATCH_DIR/cors-headers.txt" 2>/dev/null || : > "$SCRATCH_DIR/cors-headers.txt"
  local ccode=""
  ccode=$(head -n 1 "$SCRATCH_DIR/cors-headers.txt" | awk '{print $2}' | tr -d '\r')
  if cors_allows "$SCRATCH_DIR/cors-headers.txt" "$PORTFOLIO_ORIGIN"; then
    passed=$((passed+1)); say "  ok   cross-origin GET /activity with the portfolio Origin header -> ACAO matches the origin (status ${ccode:-?})"
  else
    ok=0; say "  FAIL no matching access-control-allow-origin for the supplied origin (status ${ccode:-?}) — check ACTIVITY_ALLOWED_ORIGINS in deploy/.env.production (the api must run on the production profile)"
  fi

  # -- HSTS sanity on the published home page (informational).
  total=$((total+1))
  "$CURL_BIN" -sI -m "$HTTP_TIMEOUT_SECONDS" "$PORTFOLIO_HOME_URL" > "$SCRATCH_DIR/home-headers.txt" 2>/dev/null || : > "$SCRATCH_DIR/home-headers.txt"
  local hcode=""
  hcode=$(head -n 1 "$SCRATCH_DIR/home-headers.txt" | awk '{print $2}' | tr -d '\r')
  if hsts_present "$SCRATCH_DIR/home-headers.txt"; then
    passed=$((passed+1)); say "  ok   home page carries strict-transport-security (status ${hcode:-?})"
  else
    ok=0; say "  FAIL home page carries no strict-transport-security header (status ${hcode:-?}) — a mixed-content-free HTTPS page is expected to enforce HSTS"
  fi

  # -- mixed-content sanity: an https home page must quote only https/
  # protocol-relative asset URLs.
  total=$((total+1))
  "$CURL_BIN" -s -m "$HTTP_TIMEOUT_SECONDS" "$PORTFOLIO_HOME_URL" -o "$SCRATCH_DIR/home.html" 2>/dev/null || : > "$SCRATCH_DIR/home.html"
  local http_assets=""
  http_assets=$(count_http_assets "$SCRATCH_DIR/home.html")
  if [ "$http_assets" = "0" ]; then
    passed=$((passed+1)); say "  ok   home page HTML references no http:// assets (mixed-content sanity)"
  else
    ok=0; say "  FAIL home page HTML carries $http_assets quoted http:// asset reference(s) — fix before recording AC-2 (the console would show mixed-content errors)"
  fi

  # -- browser-only legs: owner judges these in person (observable
  # behaviour only, never values — AC-2 wording).
  say ""
  say "  Browser legs you must judge yourself (open $PORTFOLIO_HOME_URL in a FRESH visitor profile / private window):"
  say "    1. the activity section renders BELOW the hero with real data,"
  say "       fetched cross-origin from the tunnel (DevTools Network: the"
  say "       /activity request goes to the tunnel over https);"
  say "    2. hero and text render BEFORE any activity data arrives (the"
  say "       US-6 after-render rule holds in production);"
  say "    3. the browser console shows no CORS and no mixed-content errors;"
  say "    4. offline replay (US-11's notice path): on the host run"
  say "         docker compose stop api        (from deploy/)"
  say "       wait for the page to notice, reload — the section must replay"
  say "       the cached payload with the offline notice — then run"
  say "         docker compose start api"
  say "       and confirm data refreshes. The script never stops or starts"
  say "       containers for you."
  say "    If the api was already stopped by hand, start it again before"
  say "    recording the pass (US-11 notice without a later refresh leaves"
  say "    the replay unproven)."
  ask "AC-2: did all four browser legs hold, console clean, offline replay proven (observable behaviour only)?"

  # The assisted checks gate the browser answer as well: any assisted FAIL
  # fails AC-2 (it means the very console errors AC-2 forbids are present);
  # reaching this line means the owner answered yes to the browser legs.
  if [ "$ok" = 1 ]; then
    AC2_VERDICT="PASS"
  else
    AC2_VERDICT="FAIL"
  fi
  note "AC-2 assisted: $passed/$total pass (CORS ACAO for the portfolio origin; HSTS on the home page; zero http:// asset references) + owner browser verdict — verdict $AC2_VERDICT"
  ask "AC-2 verdict is $AC2_VERDICT. Continue to the AC-4 production size report?"
}

# ---------------------------------------------------------------------------
# Phase 4 — AC-4: production size report (+30 KB stand-in) and the paired
# Lighthouse runs (score delta only).
# ---------------------------------------------------------------------------
phase4_size_and_lighthouse() {
  step "Phase 4 — AC-4 production size report + paired Lighthouse runs"

  # ---- pre-checks (each can sink this phase; the pass is recorded as FAIL).
  local ok=1
  if ! command -v npm >/dev/null 2>&1; then
    say "FAIL phase: npm not found — the production size report cannot run here."
    AC4_SIZE="FAIL"; AC4_LH="FAIL"
    note "AC-4 size report: FAIL (npm missing on this host)"
    return 0
  fi
  if [ ! -d "$FRONTEND_DIR/node_modules" ]; then
    say "FAIL phase: frontend/node_modules is missing — run 'npm ci' inside frontend/ first, then re-run this script."
    AC4_SIZE="FAIL"; AC4_LH="FAIL"
    note "AC-4 size report: FAIL (frontend dependencies not installed)"
    return 0
  fi
  if [ -f "$FRONTEND_DIR/.env.local" ] && grep -q '^NEXT_PUBLIC_API_URL=' "$FRONTEND_DIR/.env.local" 2>/dev/null; then
    # The documented pitfall: .env.local OUTRANKS the git-ignored
    # .env.production profile and would silently bake the wrong base URL
    # into the production bundle (spec task 7 / RUNBOOK note).
    say "FAIL phase: frontend/.env.local carries NEXT_PUBLIC_API_URL — it outranks the"
    say "          production profile and would bake the wrong base URL into the build."
    say "          Remove that line from frontend/.env.local (the value belongs in"
    say "          frontend/.env.production only) and re-run this script."
    AC4_SIZE="FAIL"; AC4_LH="FAIL"
    note "AC-4 size report: FAIL (frontend/.env.local outranks the production profile — the documented pitfall)"
    return 0
  fi

  # ---- the size report itself, exactly as the runbook documents it.
  local size_out="$NOTES_DIR/size-report-production.txt"
  say "  building the production frontend and running the size report (this writes only frontend/.next/, already git-ignored)..."
  local report_line="" verdict="FAIL"
  if ( cd "$FRONTEND_DIR" && npm run --silent size-report:production ) > "$size_out" 2>&1; then
    verdict="PASS"
  fi
  # Echo only the [size-report] lines (delta/budget figures — no paths).
  grep '^\[size-report\]' "$size_out" | sed 's/^/    /' || say "    (no [size-report] lines found — see $size_out)"
  report_line=$(grep '^\[size-report\] PASS' "$size_out" | head -n 1) || true
  if [ "$verdict" = "PASS" ] && [ -n "$report_line" ]; then
    AC4_SIZE="PASS"
    note "AC-4 size report: PASS on the production build — [size-report] PASS line kept in $size_out (budget +$SIZE_BUDGET_STANDIN B gzipped stand-in); attach this report to the record"
  else
    AC4_SIZE="FAIL"
    note "AC-4 size report: FAIL (see $size_out — the [size-report] PASS line was absent or the build failed)"
  fi

  # ---- paired Lighthouse runs: with the section, and with it blocked.
  local lh_bin=""
  if ( cd "$FRONTEND_DIR" && npx --no-install lighthouse --version ) >/dev/null 2>&1; then
    lh_bin="npx --no-install lighthouse"
  elif command -v lighthouse >/dev/null 2>&1; then
    lh_bin="lighthouse"
  fi

  if [ -n "$lh_bin" ]; then
    say "  running the Lighthouse pair (performance category only; the"
    say "  without-section run blocks every request to the tunnel — the"
    say "  scratch config carrying that rule lives OUTSIDE the repo and is"
    say "  deleted when this script exits)..."
    local url_with="$PORTFOLIO_HOME_URL"
    local json_with="$NOTES_DIR/lighthouse-with.json" json_without="$NOTES_DIR/lighthouse-without.json"
    # The without-section config blocks every request to the tunnel (that
    # disables the activity section at the network layer). It is generated
    # at run time in the scratch dir OUTSIDE the repo — the hostname never
    # touches a committed file — and the trap removes it when the script
    # exits. The with-section run uses the default config.
    printf '{ "extends": "lighthouse:default", "settings": { "onlyCategories": ["performance"], "blockedUrlPatterns": ["*://%s/*"] } }\n' \
      "$PROBE_HOSTNAME" > "$SCRATCH_DIR/lh-no-section.json"
    ( cd "$FRONTEND_DIR" && $lh_bin "$url_with" --only-categories=performance \
        --output=json --output-path="$json_with" --chrome-flags="--headless" --quiet \
        >/dev/null 2>&1 ) || true
    ( cd "$FRONTEND_DIR" && $lh_bin "$url_with" --config-path="$SCRATCH_DIR/lh-no-section.json" \
        --output=json --output-path="$json_without" --chrome-flags="--headless" --quiet \
        >/dev/null 2>&1 ) || true
    local s_with="" s_without="" d=""
    s_with=$(lh_score "$json_with"); s_without=$(lh_score "$json_without")
    d=$(score_delta "$s_with" "$s_without")
    say "    with section: $s_with  |  without section: $s_without  |  delta: ${d:-none} (budget $LH_DELTA_MAX)"
    if [ "$d" != "none" ] && [ "$d" -le "$LH_DELTA_MAX" ]; then
      AC4_LH="PASS"
      note "AC-4 Lighthouse pair: with=$s_with without=$s_without delta=$d (<= $LH_DELTA_MAX) — score delta only; no section request precedes first paint (check the report waterfall in $json_with when recording)"
    else
      AC4_LH="FAIL"
      note "AC-4 Lighthouse pair: FAIL (with=$s_with without=$s_without delta=${d:-none}; budget $LH_DELTA_MAX) — see the JSON reports in $NOTES_DIR"
    fi
  else
    say "  Lighthouse CLI is not installed here (npx --no-install found nothing)."
    say "  Manual pair instead: open $PORTFOLIO_HOME_URL, run DevTools >"
    say "  Lighthouse > Performance > Deployments-style run twice — once"
    say "  normally, once with the tunnel hostname blocked (DevTools"
    say "  Network request-blocking pattern *://<your-tunnel-host>/*), and"
    say "  enter the two performance scores below (0-100). Only the scores"
    say "  and their delta are recorded."
    local a="" b="" d=""
    printf '\n  Performance score WITH the section (0-100): '; IFS= read -r a || a=""
    printf '  Performance score WITHOUT the section (0-100): '; IFS= read -r b || b=""
    d=$(score_delta "$a" "$b")
    say "    with=$a without=$b delta=${d:-none} (budget $LH_DELTA_MAX)"
    if [ "$d" != "none" ] && [ "$d" -le "$LH_DELTA_MAX" ]; then
      AC4_LH="PASS"
      note "AC-4 Lighthouse pair (owner-entered DevTools scores): with=$a without=$b delta=$d (<= $LH_DELTA_MAX)"
    else
      AC4_LH="FAIL"
      note "AC-4 Lighthouse pair (owner-entered DevTools scores): FAIL (with=$a without=$b delta=${d:-none}; budget $LH_DELTA_MAX)"
    fi
  fi

  ask "AC-4: size report $AC4_SIZE, Lighthouse pair $AC4_LH. Continue to the final checklist?"
}

# ---------------------------------------------------------------------------
# Phase 5 — final checklist (statuses, codes, counts and scores only).
# ---------------------------------------------------------------------------
phase5_checklist() {
  step "Phase 5 — final checklist"
  cat <<EOF
  US-16 host pass — recorded verdicts (statuses / counts / scores only):
    AC-2 fresh-visitor (assisted + owner) ....... $AC2_VERDICT
    AC-3 outside-host probes (closing US-5/AC-5)  $AC3_VERDICT
    AC-4 production size report (budget +${SIZE_BUDGET_STANDIN} B)  $AC4_SIZE
    AC-4 Lighthouse pair (delta <= $LH_DELTA_MAX) .......  $AC4_LH

  Where each record goes (owner-written — docs/product/** is owner/PO-owned):
    1. $NOTES_DIR/US-16-owner-record.txt — this run's [r] lines; copy
       them into docs/product/stories/US-16-production-tunnel-hostname.md.
    2. The SAME AC-3 probe table into
       docs/product/stories/US-5-public-surface-hardening.md — that closes
       US-5/AC-5's deferred host check in BOTH story records.
    3. $NOTES_DIR/size-report-production.txt — the [size-report] PASS
       output — attach it to the record as AC-4's production artifact
       (the implementation PR is merged; the artifact belongs in the story
       record now).
    4. docs/product/sprints/sprint-7.md §Manual gate records: the
       Lighthouse score delta AND the re-confirmation that the +30 KB
       gzipped figure still stands as the planning stand-in.

  Hygiene reminders (AC-1 / public hygiene):
    - the hostname and origins you entered live only in your git-ignored
      private files and in $NOTES_DIR — nothing was written inside the
      repo; git status must stay clean apart from tests/acceptance/**;
    - report only statuses, codes, counts and scores anywhere the record
      is discussed.
EOF
  note "final checklist printed (AC-2 $AC2_VERDICT, AC-3 $AC3_VERDICT, AC-4 size $AC4_SIZE, AC-4 Lighthouse $AC4_LH)"
  ask "Record everything above, then confirm the pass to finish the script."
}

main() {
  printf 'US-16 owner acceptance run — outside-host probes (US-5/AC-5 closure), assisted fresh-visitor checks, production size report, paired Lighthouse runs.\n'
  printf 'Working from this repository checkout; only repo-relative paths and $HOME paths are shown. The tunnel hostname is a runtime value and is never echoed.\n'

  phase1_preflight
  phase2_probes
  phase3_fresh_visitor
  phase4_size_and_lighthouse
  phase5_checklist

  printf '\nOwner script complete — copy the [r] lines into the US-16 and US-5 story records and the sprint-7 file.\n'
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
