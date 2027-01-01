import request from 'supertest';
import express from 'express';
import { execSync } from 'child_process';
import path from 'path';
import chatRouter, { starterPrompts } from '../../backend/src/routes/chat';

const repo = path.join(__dirname, '..', '..');
const BASE = '9a5dcc4da4c34f23fb9d290eb0eb8f4d87dfd3d6';

function app() {
  const a = express();
  a.use(express.json());
  a.use('/chat', chatRouter);
  return a;
}

describe('US-35 AC-1 starter prompts count and topic', () => {
  test('same number as before (4)', () => {
    expect(starterPrompts).toHaveLength(4);
  });
  test('each refers to the site or its topics', () => {
    for (const p of starterPrompts) {
      expect(typeof p).toBe('string');
      expect(p).toMatch(/traverser|\babout\b|\blogs?\b|\bai\b|open-source/i);
    }
  });
});

describe('US-35 AC-2 forbidden words', () => {
  test.each(['resume', 'portfolio', 'technical skill', 'framework', 'alex', 'morgan'])(
    'no prompt contains %s',
    (word) => {
      for (const p of starterPrompts) expect(p.toLowerCase()).not.toContain(word);
    }
  );
});

describe('US-35 AC-3 endpoint shape and cache unchanged', () => {
  test('missing prompt -> 400 with error', async () => {
    const r = await request(app()).post('/chat').send({});
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: 'Missing prompt in request body' });
  });
  test('starter prompt: message shape, second call cached fast and identical', async () => {
    const a = app();
    const p = starterPrompts[1];
    const first = await request(a).post('/chat').send({ prompt: p });
    expect(first.status).toBe(200);
    expect(typeof first.body.message).toBe('string');
    const t = Date.now();
    const second = await request(a).post('/chat').send({ prompt: p });
    expect(Date.now() - t).toBeLessThan(100);
    expect(second.body).toEqual(first.body);
  });
});

describe('US-35 AC-4 diff scope', () => {
  const git = (c: string) => execSync(`git ${c}`, { cwd: repo }).toString();
  test('only chat.ts and chat test changed outside docs/tests/acceptance', () => {
    const files = git(`diff --name-only ${BASE}...HEAD`).split('\n').filter(Boolean)
      .filter((f) => !f.startsWith('tests/acceptance/') && !f.startsWith('docs/'));
    expect(files.sort()).toEqual(['backend/src/routes/chat.ts', 'backend/tests/chat.test.ts']);
  });
  test('chat.ts diff changes only the four strings and the export keyword', () => {
    const lines = git(`diff -U0 ${BASE}...HEAD -- backend/src/routes/chat.ts`).split('\n')
      .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
    const removed = lines.filter((l) => l[0] === '-');
    const added = lines.filter((l) => l[0] === '+');
    expect(removed).toHaveLength(5);
    expect(added).toHaveLength(5);
    expect(added[0]).toBe('+export const starterPrompts = [');
    expect(added.slice(1).every((l) => /^\+  '.*',$/.test(l))).toBe(true);
  });
});
