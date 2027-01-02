import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '..', 'globals.css'), 'utf8');

test('focus-visible rule uses the focus token, not the accent', () => {
  const match = css.match(/a:focus-visible,\s*button:focus-visible\s*\{([^}]*)\}/);
  expect(match).not.toBeNull();
  const body = match![1];
  expect(body).toContain('var(--color-focus)');
  expect(body).not.toContain('--color-accent');
  expect(body).toContain('outline-offset: 2px');
});
