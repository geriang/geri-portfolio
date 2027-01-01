/**
 * US-34 acceptance (AC-1, AC-3). Run with the frontend jest config:
 *   cd frontend && npx jest -c jest.config.js --roots $PWD/../tests/acceptance --rootDir $PWD --modulePaths $PWD/node_modules us34
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import HomePage from '@/app/page';
import { ACTIVITY_INTRO } from '@/components/activity/activityCopy';

const EXPECTED =
  'A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time.';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue;
      walk(p, out);
    } else if (/\.(ts|tsx|css|md|json)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

describe('US-34', () => {
  beforeEach(() => {
    (global as any).fetch = jest.fn(() => new Promise(() => {}));
  });

  test('AC-1: constant equals the exact text', () => {
    expect(ACTIVITY_INTRO).toBe(EXPECTED);
  });

  test('AC-1: home page activity intro renders the exact text', () => {
    const { container } = render(<HomePage />);
    const p = container.querySelector('.activity-intro');
    expect(p).not.toBeNull();
    expect(p!.textContent).toBe(EXPECTED);
  });

  test('AC-3: "how much I work" absent from non-test frontend source', () => {
    const root = path.resolve(__dirname, '..', '..', 'frontend', 'src');
    const hits = walk(root).filter(f => /how much I work/.test(fs.readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
