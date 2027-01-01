import Database from 'better-sqlite3';
import { UsageEvent } from './types';

/**
 * Own activity.db: file lifecycle (path from ACTIVITY_DB_PATH only — the
 * legacy portfolio-database __dirname pattern is deliberately not reused),
 * WAL, schema DDL and the idempotent upsert on the unique key (FR-17 primitive).
 */
export interface ActivityDbOptions {
  path?: string;
  readonly?: boolean;
}

export interface UpsertResult {
  seen: number;
  written: number;
}

/** US-15: which DO UPDATE arm upsertUsageEvents uses (ADR-7). */
export type ConflictUpdate = 'full' | 'taskTypeOnly';

/** Schema DDL — matches the architecture data model column-for-column. */
export const ACTIVITY_SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS usage_event (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tool            TEXT    NOT NULL,
  source_id       TEXT    NOT NULL,
  occurred_at_utc TEXT    NOT NULL,
  day_local       TEXT    NOT NULL CHECK (day_local GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  input_tokens    INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  prompt_count    INTEGER NOT NULL DEFAULT 0 CHECK (prompt_count >= 0),
  model           TEXT    NOT NULL,
  task_type       TEXT    NOT NULL,
  UNIQUE (tool, source_id)
);
CREATE INDEX IF NOT EXISTS idx_usage_event_day_local ON usage_event (day_local);
CREATE INDEX IF NOT EXISTS idx_usage_event_tool_day  ON usage_event (tool, day_local);

CREATE TABLE IF NOT EXISTS import_run (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at     TEXT    NOT NULL,
  finished_at    TEXT,
  status         TEXT    NOT NULL CHECK (status IN ('running','success','failed')),
  events_seen    INTEGER NOT NULL DEFAULT 0,
  events_written INTEGER NOT NULL DEFAULT 0,
  error          TEXT
);
CREATE INDEX IF NOT EXISTS idx_import_run_status_started ON import_run (status, started_at);
`;

/**
 * Open activity.db. Path precedence: options.path > env ACTIVITY_DB_PATH;
 * neither => throw (no silent default, no __dirname fallback).
 */
export function openActivityDb(options: ActivityDbOptions = {}): Database.Database {
  const dbPath = options.path ?? process.env.ACTIVITY_DB_PATH;
  if (!dbPath) {
    throw new Error(
      'ACTIVITY_DB_PATH is not set and no path option was given; ' +
        'activity.db has no default location (no __dirname fallback)',
    );
  }
  const db = new Database(dbPath, options.readonly ? { readonly: true } : {});
  if (!options.readonly) {
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
  }
  return db;
}

/** Create the schema. Idempotent (IF NOT EXISTS), so callers may run it every time. */
export function initActivitySchema(db: Database.Database): void {
  db.exec(ACTIVITY_SCHEMA_DDL);
}

/**
 * Insert or update events in a single transaction on UNIQUE(tool, source_id).
 * written counts inserted + updated rows (US-3's import_run counters).
 * Any error rolls the whole call's transaction back.
 *
 * US-15 (ADR-7): `conflictUpdate` picks the DO UPDATE arm. The default
 * 'full' keeps the merged daily-import statement byte-for-byte; the
 * 'taskTypeOnly' arm is reclassify's bounded re-import — same INSERT column
 * list, same single transaction, only the conflict-update set differs.
 */
const UPSERT_FULL = `
    INSERT INTO usage_event (
      tool, source_id, occurred_at_utc, day_local,
      input_tokens, output_tokens, prompt_count, model, task_type
    ) VALUES (
      @tool, @sourceId, @occurredAtUtc, @dayLocal,
      @inputTokens, @outputTokens, @promptCount, @model, @taskType
    )
    ON CONFLICT(tool, source_id) DO UPDATE SET
      occurred_at_utc = excluded.occurred_at_utc,
      day_local       = excluded.day_local,
      input_tokens    = excluded.input_tokens,
      output_tokens   = excluded.output_tokens,
      prompt_count    = excluded.prompt_count,
      model           = excluded.model,
      task_type       = excluded.task_type
  `;

/**
 * US-15 (ADR-7) settled conflict-update statement: only task_type appears in
 * the DO UPDATE arm — token counts, prompt counts, ids, instants and
 * day_local keep their stored values. No other column may join this arm.
 */
const UPSERT_TASK_TYPE_ONLY = `
    INSERT INTO usage_event (
      tool, source_id, occurred_at_utc, day_local,
      input_tokens, output_tokens, prompt_count, model, task_type
    ) VALUES (
      @tool, @sourceId, @occurredAtUtc, @dayLocal,
      @inputTokens, @outputTokens, @promptCount, @model, @taskType
    )
    ON CONFLICT(tool, source_id) DO UPDATE SET task_type = excluded.task_type
  `;

export function upsertUsageEvents(
  db: Database.Database,
  events: readonly UsageEvent[],
  conflictUpdate: ConflictUpdate = 'full',
): UpsertResult {
  const insert = db.prepare(
    conflictUpdate === 'taskTypeOnly' ? UPSERT_TASK_TYPE_ONLY : UPSERT_FULL,
  );
  const run = db.transaction((rows: readonly UsageEvent[]) => {
    let written = 0;
    for (const event of rows) {
      const info = insert.run(event);
      written += info.changes;
    }
    return written;
  });
  const written = run(events);
  return { seen: events.length, written };
}
