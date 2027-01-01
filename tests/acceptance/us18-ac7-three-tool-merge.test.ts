import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import { createActivityRouter } from '../../backend/src/activity/activityRouter';
import { runImport } from '../../backend/src/import/runImport';
import { ChatToolAdapter } from '../../backend/src/import/adapters/chatToolAdapter';
import { AgentToolAdapter } from '../../backend/src/import/adapters/agentToolAdapter';
import { OpenCodeAdapter } from '../../backend/src/import/adapters/opencodeAdapter';
import { loadTaskRulesConfig } from '../../backend/src/import/taskRules';
import { writeChatToolFixture } from '../../backend/tests/fixtures/chatToolDb';
import { writeAgentToolFixture } from '../../backend/tests/fixtures/agentToolDb';
import { writeOpencodeFixture } from '../../backend/tests/fixtures/opencodeDb';

/**
 * US-18 AC-7 acceptance: with the opencode and Agent-tool fixtures imported
 * first, the Chat-tool import into the same database leaves all three tools
 * coexisting as one merged series — GET /activity metadata lists chat-tool
 * among its tools, and the combined per-day totals equal the sum of the
 * three tools' independent per-day totals (each measured solo, here, in
 * plain SQL rather than through any per-tool helper).
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-acc7-'));
const config = loadTaskRulesConfig();
const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

const chat = writeChatToolFixture({ dir: path.join(tmpRoot, 'chat') });
const agent = writeAgentToolFixture({ dir: path.join(tmpRoot, 'agent') });
const opencode = writeOpencodeFixture({ dir: path.join(tmpRoot, 'opencode') });

const NOW = () => new Date('2026-11-28T00:00:00Z');
const WINDOW = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };

afterAll(() => {
  try {
    chat.close();
  } catch {
    /* already closed */
  }
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function importTools(activityPath: string, adapters: Array<ReturnType<typeof adapterSet>>) {
  return runImport({
    adapters,
    activityDbPath: activityPath,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
}

function adapterSet(tool: 'chat' | 'agent' | 'opencode') {
  if (tool === 'chat') {
    return new ChatToolAdapter({ sourceDbPath: chat.dbPath, tempRootHint: tmpRoot });
  }
  if (tool === 'agent') {
    return new AgentToolAdapter({ sourceDbPath: agent.dbPath, tempRootHint: tmpRoot, rulesConfig: config });
  }
  return new OpenCodeAdapter({ sourceDbPath: opencode.dbPath, tempRootHint: tmpRoot });
}

interface DayTotal {
  day: string;
  input: number;
  output: number;
  prompt: number;
}

function perDayTotals(activityPath: string, tool: string): DayTotal[] {
  const db = new Database(activityPath, { readonly: true });
  try {
    return db
      .prepare(
        `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                SUM(prompt_count) AS prompt
         FROM usage_event WHERE tool = ? GROUP BY day_local ORDER BY day_local`
      )
      .all(tool) as DayTotal[];
  } finally {
    db.close();
  }
}

function addTotals(series: DayTotal[][]): DayTotal[] {
  const byDay = new Map<string, DayTotal>();
  for (const days of series) {
    for (const row of days) {
      const held = byDay.get(row.day) ?? { day: row.day, input: 0, output: 0, prompt: 0 };
      held.input += row.input;
      held.output += row.output;
      held.prompt += row.prompt;
      byDay.set(row.day, held);
    }
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

describe('US-18 AC-7: three tools coexist as one merged series behind GET /activity', () => {
  // Independent per-tool totals: each tool imported alone into its own db.
  const soloChat = path.join(tmpRoot, 'solo-chat.db');
  const soloAgent = path.join(tmpRoot, 'solo-agent.db');
  const soloOpencode = path.join(tmpRoot, 'solo-opencode.db');
  expect(importTools(soloChat, [adapterSet('chat')]).status).toBe('success');
  expect(importTools(soloAgent, [adapterSet('agent')]).status).toBe('success');
  expect(importTools(soloOpencode, [adapterSet('opencode')]).status).toBe('success');

  // Merged database: opencode + Agent-tool first, Chat-tool last.
  const merged = path.join(tmpRoot, 'merged.db');
  expect(importTools(merged, [adapterSet('opencode'), adapterSet('agent')]).status).toBe('success');
  expect(importTools(merged, [adapterSet('chat')]).status).toBe('success');

  it('GET /activity metadata lists the Chat-tool among its tools', async () => {
    const app = express();
    app.use('/activity', createActivityRouter({ dbPath: merged }));
    const res = await request(app).get('/activity?from=2026-11-24&to=2026-12-31');
    expect(res.status).toBe(200);
    expect(res.body.metadata.tools).toEqual(expect.arrayContaining(['opencode', 'agent-tool', 'chat-tool']));
    expect(res.body.metadata.taskTypes).toContain('Uncategorised');
  });

  it('combined per-day totals equal the sum of the three tools independent per-day totals', () => {
    const expected = addTotals([
      perDayTotals(soloChat, 'chat-tool'),
      perDayTotals(soloAgent, 'agent-tool'),
      perDayTotals(soloOpencode, 'opencode'),
    ]);
    expect(expected.length).toBeGreaterThan(0);
    const combinedDb = new Database(merged, { readonly: true });
    let combined: DayTotal[];
    try {
      combined = combinedDb
        .prepare(
          `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                  SUM(prompt_count) AS prompt
           FROM usage_event GROUP BY day_local ORDER BY day_local`
        )
        .all() as DayTotal[];
    } finally {
      combinedDb.close();
    }
    expect(combined).toEqual(expected);
  });
});
