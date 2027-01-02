#!/usr/bin/env bash
# US-37 owner-run script. Builds the static site from a copy, serves it from a
# temporary folder, checks the header markup and prints what must be judged by eye.
# Usage: EVIDENCE_DIR=docs/evidence/US-37 bash tests/acceptance/owner/US-37.sh
set -u
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
EVIDENCE_DIR="${EVIDENCE_DIR:-$ROOT/docs/evidence/US-37}"
PORT="${PORT:-3100}"
mkdir -p "$EVIDENCE_DIR"
WORK="$(mktemp -d)"
SRV=""
cleanup() { [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

mkdir -p "$WORK/frontend"
( cd "$ROOT/frontend" && tar --exclude=./node_modules --exclude=./out --exclude=./.next --exclude=./test-results -cf - . ) | ( cd "$WORK/frontend" && tar -xf - )
mkdir -p "$WORK/docs/ux" && cp "$ROOT/docs/ux/tokens.json" "$WORK/docs/ux/"
ln -s "$ROOT/frontend/node_modules" "$WORK/frontend/node_modules"
( cd "$WORK/frontend" && nice -n 19 npm run build ) >"$EVIDENCE_DIR/build.log" 2>&1
if [ $? -eq 0 ]; then echo "PASS AC-8 static export builds (build.log)"; else echo "FAIL AC-8 build failed (see build.log)"; fi

OUT="$WORK/frontend/out"
( cd "$OUT" && python3 -m http.server "$PORT" --bind 127.0.0.1 ) >"$EVIDENCE_DIR/server.log" 2>&1 &
SRV=$!
sleep 2
HTML="$EVIDENCE_DIR/index.html"
curl -fsS "http://127.0.0.1:$PORT/" -o "$HTML" || { echo "FAIL site did not serve"; exit 1; }

# Header markup only (from <header to </header>).
HDR="$EVIDENCE_DIR/header.html"
python3 - "$HTML" "$HDR" <<'PY'
import re, sys
s = open(sys.argv[1], encoding="utf8").read()
m = re.search(r"<header.*?</header>", s, re.S)
open(sys.argv[2], "w", encoding="utf8").write(m.group(0) if m else "")
PY
chk() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fi; }
NAVLINKS="$(python3 - "$HDR" <<'PY'
import re, sys
h = open(sys.argv[1], encoding="utf8").read()
nav = re.search(r"<nav.*?</nav>", h, re.S)
nav = nav.group(0) if nav else ""
print("|".join(f"{t.strip()}={a}" for a, t in re.findall(r'<a[^>]*href="([^"]*)"[^>]*>(.*?)</a>', nav, re.S) for t in [re.sub(r"<[^>]+>", "", t)]))
PY
)"
echo "$NAVLINKS" >"$EVIDENCE_DIR/nav-links.txt"
chk "AC-1 nav links are exactly Home=/ | About=/about | Logs=/logs" "[ '$NAVLINKS' = 'Home=/|About=/about|Logs=/logs' ]"
chk "AC-2 menu button named Menu with aria-expanded and aria-controls" "grep -q 'aria-label=\"Menu\"' '$HDR' && grep -q 'aria-expanded=\"false\"' '$HDR' && grep -q 'aria-controls=\"site-menu\"' '$HDR'"
chk "AC-3 Home marked aria-current=page on /" "grep -q 'aria-current=\"page\"' '$HDR'"
for w in "Technical Skill" "Framework" "Resume" "Portfolio"; do
  chk "AC-7 '$w' absent from header" "! grep -q '$w' '$HDR'"
done
chk "AC-8 no redirect/rewrite/headers in next.config.js" "! grep -Eq 'redirects|rewrites|headers' '$ROOT/frontend/next.config.js'"
chk "AC-8 no middleware file" "[ ! -e '$ROOT/frontend/src/middleware.ts' ] && [ ! -e '$ROOT/frontend/middleware.ts' ]"

cat <<MSG | tee "$EVIDENCE_DIR/manual-steps.txt"

MANUAL AC-9: open http://127.0.0.1:$PORT/ (the server stays up until you press Enter).
Compare with docs/ux/wireframes/US-37-navigation-and-phone-menu.html.
Note: /about and /logs show the not-found page until their stories merge; that is expected.
At 1280 px wide (browser dev tools, responsive mode):
  1. Header shows exactly three entries at the right: Home, About, Logs. No menu button.
  2. Home is the current page: red text and a short red underline; others have none until hover.
  3. Technical Skill, Framework, Resume and Portfolio appear nowhere in the header.
  4. Press Tab: focus ring on each link is a white 2 px ring, clearly visible.
  5. No horizontal scrollbar on the page (AC-5).
At 360 px wide:
  6. The three entries are hidden; a menu button (bars icon, about 44 px target) is at the right.
  7. Click the button: a panel lists exactly Home, About, Logs; icon becomes an x. Home is red
     with a 3 px red bar on its left edge; the others are plain.
  8. Click the button again: the panel closes and the icon is bars again.
  9. Keyboard: Tab to the button (white focus ring), Enter or Space opens it, Tab moves through
     the three entries (white ring each), Escape closes the panel and focus returns to the button.
 10. Open the menu, then widen the window to 1280 px: the panel closes and the full nav shows.
 11. No horizontal scrollbar at 360 px on /, with the menu closed and open (AC-5).
Record PASS/FAIL per numbered item in $EVIDENCE_DIR/manual-result.txt (screenshots welcome).
MSG
if [ -t 0 ]; then read -r -p "Press Enter to stop the server... " _; fi
