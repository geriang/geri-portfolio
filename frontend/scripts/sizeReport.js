/* eslint-disable @typescript-eslint/no-require-imports */
// US-6 NFR-1 size report (design §NFR-1 size measurement; follows the
// scripts/verifyLazy.js post-build pattern).
//
// Reads the static export's out/index.html, takes every <script src=…js> —
// that IS the home route's client JS — excludes polyfills-*.js (matching
// Next's own First Load JS definition, which omits the polyfill bundle),
// gzips each file with zlib at level 9 and sums the bytes. The sum is gated
// against scripts/size-baseline.json + 30,000 B (decimal kB; the
// conservative reading of the +30 KB budget — owner confirms the NFR-1
// wording at sprint exit, story AC-5). No stdout scraping, no new deps.
//
// Cross-check (printed, not gating): the SAME `next build` run prints the
// "/" row's First Load JS; the two figures must agree within ±1 kB — guards
// against this script missing a chunk category.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'out');
const BASELINE_PATH = path.join(__dirname, 'size-baseline.json');
const BUDGET_DELTA_BYTES = 30000;

function homeRouteScripts() {
  const htmlPath = path.join(OUT_DIR, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    console.error(`[size-report] missing ${htmlPath} — run the static export build first`);
    process.exit(1);
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  const urls = [];
  const pattern = /<script[^>]+src="([^"]+\.js)[^"]*"[^>]*>/g;
  let match = pattern.exec(html);
  while (match !== null) {
    urls.push(match[1]);
    match = pattern.exec(html);
  }
  const files = [];
  for (const url of urls) {
    const clean = url.split('?')[0].split('#')[0];
    const name = path.basename(clean);
    if (/^polyfills-.*\.js$/.test(name)) {
      continue; // First Load JS definition excludes the polyfill bundle
    }
    const filePath = path.join(OUT_DIR, clean.replace(/^\//, ''));
    if (!fs.existsSync(filePath)) {
      console.error(`[size-report] referenced script not found: ${filePath}`);
      process.exit(1);
    }
    files.push(filePath);
  }
  return [...new Set(files)];
}

function sumGzippedBytes(files) {
  return files.reduce((sum, file) => {
    const gz = zlib.gzipSync(fs.readFileSync(file), { level: 9 });
    return sum + gz.length;
  }, 0);
}

/** Test hook (spec task 11 proof): sum as if an extra dummy script existed. */
function sumWithExtraScript(extraBuffer) {
  const files = homeRouteScripts();
  return sumGzippedBytes(files) + zlib.gzipSync(extraBuffer, { level: 9 }).length;
}

function main() {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const files = homeRouteScripts();
  const sum = sumGzippedBytes(files);
  const budget = baseline.bytesGzip + BUDGET_DELTA_BYTES;
  const delta = sum - baseline.bytesGzip;
  console.log(
    `[size-report] home route "${baseline.root}": ${sum} B gzipped over ${files.length} script tag(s) ` +
      `(polyfills excluded, zlib level 9) — baseline ${baseline.bytesGzip} B @ ${baseline.commit}, ` +
      `delta ${delta >= 0 ? '+' : ''}${delta} B vs budget +${BUDGET_DELTA_BYTES} B`,
  );
  console.log(
    '[size-report] cross-check (not gating): the "/" First Load JS printed by this same `next build` ' +
      'run should agree with the sum above within ±1 kB',
  );
  if (sum > budget) {
    console.error(`[size-report] FAIL: ${sum} B exceeds ${budget} B (baseline + ${BUDGET_DELTA_BYTES} B).`);
    process.exit(1);
  }
  console.log('[size-report] PASS');
}

if (require.main === module) {
  main();
}

module.exports = { homeRouteScripts, sumGzippedBytes, sumWithExtraScript, BUDGET_DELTA_BYTES };
