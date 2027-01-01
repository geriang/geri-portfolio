import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runImport } from '../../backend/src/import/runImport';
import { ChatToolAdapter } from '../../backend/src/import/adapters/chatToolAdapter';
import { loadTaskRulesConfig } from '../../backend/src/import/taskRules';
import { writeChatToolFixture } from '../../backend/tests/fixtures/chatToolDb';

/**
 * US-18 AC-5 acceptance: a completed import that is rerun over the same
 * window, or over an overlapping shifted window, changes COUNT(*) and every
 * per-day SUM (input, output, prompts) by exactly 0; UNIQUE(tool, source_id)
 * never folds two genuinely distinct events
 * (COUNT(*) = COUNT(DISTINCT tool || source_id)).
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-acc5-'));
const config = loadTaskRulesConfig();
const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

const fixture = writeChatToolFixture({ dir: path.join(tmpRoot, 'source') });

const NOW = () => new Date('2026-11-28T00:00:00Z');
const SAME = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };
const OVERLAP_EARLY = { sinceUtc: '2026-11-23T00:00:00Z', untilUtc: '2026-11-27T06:00:00Z' };
/* until stays at the canonical edge: msg_edge_out sits exactly on it
 * (exclusive), so widening past it would ADD a row — a different truth. */
const OVERLAP_LATE = { sinceUtc: '2026-11-25T12:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };

afterAll(() => {
  try {
    fixture.close();
  } catch {
    /* already closed */
  }
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function importChat(activityPath: string, window: { sinceUtc: string; untilUtc: string }) {
  return runImport({
    adapters: [new ChatToolAdapter({ sourceDbPath: fixture.dbPath, tempRootHint: tmpRoot })],
    activityDbPath: activityPath,
    window,
    rulesConfig: config,
    now: NOW,
  });
}

interface Snapshot {
  count: number;
  perDay: Array<{ day: string; input: number; output: number; prompt: number }>;
}

function snapshot(activityPath: string): Snapshot {
  const db = new Database(activityPath, { readonly: true });
  try {
    const count = (db.prepare('SELECT COUNT(*) AS n FROM usage_event').get() as { n: number }).n;
    const perDay = db
      .prepare(
        `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                SUM(prompt_count) AS prompt
         FROM usage_event GROUP BY day_local ORDER BY day_local`
      )
      .all() as Snapshot['perDay'];
    return { count, perDay };
  } finally {
    db.close();
  }
}

describe('US-18 AC-5: re-runs and overlapping windows are idempotent', () => {
  const activityPath = path.join(tmpRoot, `activity-${Math.random().toString(36).slice(2)}.db`);

  const first = importChat(activityPath, SAME);
  const baseline = snapshot(activityPath);

  it('the first run stores a nonzero merged series', () => {
    expect(first.status).toBe('success');
    expect(baseline.count).toBeGreaterThan(0);
  });

  it('re-running the exact same window changes COUNT(*) by 0', () => {
    const again = importChat(activityPath, SAME);
    expect(again.status).toBe('success');
    expect(snapshot(activityPath).count - baseline.count).toBe(0);
  });

  it('overlapping shifted windows change every per-day SUM (input, output, prompts) by 0', () => {
    const early = importChat(activityPath, OVERLAP_EARLY);
    const late = importChat(activityPath, OVERLAP_LATE);
    expect(early.status).toBe('success');
    expect(late.status).toBe('success');
    expect(snapshot(activityPath)).toEqual(baseline);
  });

  it('source ids stay stable across re-reads and UNIQUE(tool, source_id) never folds distinct events', () => {
    const db = new Database(activityPath, { readonly: true });
    try {
      const distinct = (
        db.prepare('SELECT COUNT(DISTINCT tool || source_id) AS n FROM usage_event').get() as {
          n: number;
        }
      ).n;
      const total = (db.prepare('SELECT COUNT(*) AS n FROM usage_event').get() as { n: number }).n;
      expect(distinct).toBe(total);
      // The three msg_dup rows: a/b share one derived id (folded), c is a
      // genuinely distinct event that must NOT have been folded into it.
      const dup = db
        .prepare(
          `SELECT source_id, input_tokens, output_tokens FROM usage_event
           WHERE tool = 'chat-tool' AND source_id LIKE 'derived:%'
             AND input_tokens IN (15, 1) AND day_local = '2026-11-26'`
        )
        .all() as Array<{ source_id: string; input_tokens: number; output_tokens: number }>;
      const folded = dup.filter((r) => r.input_tokens === 15 && r.output_tokens === 35);
      const separate = dup.filter((r) => r.input_tokens === 1 && r.output_tokens === 2);
      expect(folded).toHaveLength(1);
      expect(separate).toHaveLength(1);
      expect(folded[0].source_id).not.toBe(separate[0].source_id);
    } finally {
      db.close();
    }
  });
});
