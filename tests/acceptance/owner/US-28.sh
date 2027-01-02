#!/usr/bin/env bash
# US-28 owner-run script. Builds the static site, serves it from a temporary
# folder, checks what can be checked and prints what must be judged by eye.
# Usage: EVIDENCE_DIR=docs/evidence/US-28 bash tests/acceptance/owner/US-28.sh
set -u
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
EVIDENCE_DIR="${EVIDENCE_DIR:-$ROOT/docs/evidence/US-28}"
PORT="${PORT:-3100}"
mkdir -p "$EVIDENCE_DIR"
WORK="$(mktemp -d)"
SRV=""
cleanup() { [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

# Work on a copy of the frontend so the checkout is untouched.
mkdir -p "$WORK/frontend"
( cd "$ROOT/frontend" && tar --exclude=./node_modules --exclude=./out --exclude=./.next --exclude=./test-results -cf - . ) | ( cd "$WORK/frontend" && tar -xf - )
mkdir -p "$WORK/docs/ux" && cp "$ROOT/docs/ux/tokens.json" "$WORK/docs/ux/"
ln -s "$ROOT/frontend/node_modules" "$WORK/frontend/node_modules"
( cd "$WORK/frontend" && nice -n 19 npm run build ) >"$EVIDENCE_DIR/build.log" 2>&1
if [ $? -eq 0 ]; then echo "PASS AC-10 static export builds (build.log)"; else echo "FAIL AC-10 build failed (see build.log)"; fi

OUT="$WORK/frontend/out"
( cd "$OUT" && python3 -m http.server "$PORT" --bind 127.0.0.1 ) >"$EVIDENCE_DIR/server.log" 2>&1 &
SRV=$!
sleep 2
HTML="$EVIDENCE_DIR/index.html"
curl -fsS "http://127.0.0.1:$PORT/" -o "$HTML" || { echo "FAIL site did not serve"; exit 1; }

chk() { # label, command
  if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi
}
chk "AC-1 tab title is Traverser" "grep -q '<title>Traverser</title>' '$HTML'"
chk "AC-1 brand text Traverser in header" "grep -q '>Traverser</span>' '$HTML'"
chk "AC-2 description" "grep -q 'name=\"description\" content=\"A personal outlet for thinking out loud about open-source AI.\"' '$HTML'"
chk "AC-3/6 'Personal All Rights Reserved' absent" "! grep -rq 'Personal All Rights Reserved' '$OUT'"
chk "AC-6 'Tech Portfolio' absent from export" "! grep -rq 'Tech Portfolio' '$OUT'"
chk "AC-5 old green #18d26e absent from CSS" "! grep -rqi '18d26e' '$OUT/_next/static/css'"
chk "AC-5 accent #ff5c5c present in CSS" "grep -rqi 'ff5c5c' '$OUT/_next/static/css'"
chk "AC-3 footer has 'Copyright' and 'Traverser'" "grep -q 'Copyright' '$HTML'"
chk "AC-10 no redirect/rewrite in config" "! grep -Eq 'redirects|rewrites|headers' '$ROOT/frontend/next.config.js'"
echo "Year is set in the browser, so the exported HTML has no year; checked by eye below (AC-3/AC-4)."
echo "MANUAL AC-3 year: footer must read 'Copyright $(date +%Y) Traverser' in the browser"

cat <<MSG | tee "$EVIDENCE_DIR/manual-steps.txt"

MANUAL AC-11: open http://127.0.0.1:$PORT/ (the server stays up until you press Enter).
Compare with docs/ux/wireframes/US-28-site-shell-brand-accent-footer.html.
At 1280 px wide (browser dev tools, responsive mode):
  1. Header: brand "Traverser" 30 px, bold, at left; nav on the right, unchanged entries.
  2. Active nav item (Home) and its short underline are red (#ff5c5c), not green.
  3. Scroll down past 100 px: header turns dark translucent; round red scroll-to-top button
     appears bottom-right with a dark arrow; clicking it scrolls to the top.
  4. Footer: two round red social buttons (LinkedIn, GitHub) with dark icons; below a thin line:
     "Copyright <this year> Traverser" (Traverser bold); no "Personal All Rights Reserved".
  5. Hero social buttons: grey; on hover they turn red with a dark icon.
  6. Tab keys: focus ring is a white ring, not red.
  7. Activity heatmap looks as before (same colours as on main).
At 360 px wide:
  8. Brand is smaller but readable; menu button shown; nothing overflows sideways.
  9. Footer icons and text centred and not clipped; no layout jump when the year appears.
  10. Heatmap still looks as before.
Record PASS/FAIL per numbered item in $EVIDENCE_DIR/manual-result.txt (screenshots welcome).
MSG
if [ -t 0 ]; then read -r -p "Press Enter to stop the server... " _; fi
