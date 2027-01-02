import fs from 'fs';
import path from 'path';

// US-29 AC-3 (BR-11): the hero wording is defined in the content data module
// only, so a later wording edit touches one file. Follows the source-walk
// pattern of siteShellScan.test.ts (walks src, skips __tests__). Deliberately
// NOT scanned: single typed words as bare substrings (the comment in
// components/activity/overlayPlacement.ts contains "environments") and the
// note string (it also lives in app/layout.tsx metadata, pinned by
// metadata.test.ts).

const SRC = path.join(__dirname, '..', '..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(p);
    return /\.(tsx?|css|js|jsx)$/.test(e.name) ? [p] : [];
  });
}

const files = walk(SRC);
const read = (f: string) => fs.readFileSync(f, 'utf8');
const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');

const PRONUNCIATION = '/trəˈvəːsə/ · noun · one who travels across, over or through something';

test('the pronunciation line literal appears only in the content data module', () => {
  const hits = files.filter(f => read(f).includes(PRONUNCIATION)).map(rel);
  expect(hits).toEqual(['data/content.ts']);
});

test('the quoted typed-lead literal appears only in the content data module', () => {
  const hits = files.filter(f => /['"]Traversing['"]/.test(read(f))).map(rel);
  expect(hits).toEqual(['data/content.ts']);
});

test('the typed words array literal appears only in the content data module', () => {
  const wordsArray = /\[\s*['"]domains['"]\s*,\s*['"]roles['"]\s*,\s*['"]environments['"]\s*\]/;
  const hits = files.filter(f => wordsArray.test(read(f))).map(rel);
  expect(hits).toEqual(['data/content.ts']);
});

test('the hero page passes the typed words to Typed solely as SITE.typedWords', () => {
  const page = read(path.join(SRC, 'app', 'page.tsx'));
  expect(page).toContain('<Typed items={SITE.typedWords} />');
  expect(page).not.toMatch(/<Typed\s+items={\[/);
});
