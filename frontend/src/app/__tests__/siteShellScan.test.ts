import fs from 'fs';
import path from 'path';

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

test.each(['#18d26e', 'Tech Portfolio', 'Personal All Rights Reserved'])('no "%s" in front-end source', literal => {
  const hits = files.filter(f => read(f).toLowerCase().includes(literal.toLowerCase()));
  expect(hits).toEqual([]);
});

test.each(['components/Layout.tsx', 'components/SocialLinks.tsx'])('no text-black in %s', rel => {
  expect(read(path.join(SRC, rel))).not.toContain('text-black');
});

test('globals.css defines the accent and on-accent colours', () => {
  const css = read(path.join(SRC, 'app', 'globals.css'));
  expect(css).toContain('--color-accent: #ff5c5c');
  expect(css).toContain('--color-on-accent: #0a0a0a');
});
