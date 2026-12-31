import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import {
  classifyUsage,
  deriveSourceId,
  parseUsageObject,
  resolveModel,
  resolvePromptCount,
  resolveUsageTokens,
} from '../../src/import/adapters/chatToolMap';
import { toInstantParts } from '../../src/import/adapters/agentToolMap';
import { MODEL_FALLBACK } from '../../src/import/modelNormalise';
import { DEFAULT_TIMEZONE, toDayLocal } from '../../src/import/dayLocal';

/**
 * Generated Chat-tool fixture builder (US-18) — invented constants only, no
 * real prompts, paths or personal data (NFR-5). It implements the per-column
 * contract fixed by docs/design/US-18-chat-tool-adapter.md
 * §"The Chat-tool source column contract":
 *
 *   chat_message(id TEXT NULL, chat_id TEXT NOT NULL, user_id TEXT, role TEXT,
 *                parent_id TEXT, content, output, model_id TEXT, files, sources,
 *                embeds, done BOOLEAN, status_history, error, usage,
 *                created_at, updated_at, context_summary TEXT, meta)
 *
 * The per-message table IS the event grain (one immutable row per message) —
 * there is no session/metadata table to JOIN, unlike the Agent-tool's. All
 * inventory columns are created so "never selected" is a real property, not
 * an absence. The content-bearing columns (content, output, status_history,
 * error, context_summary, meta) plus the named bait rows carry the marker;
 * the volatile updated_at and the identity user_id belong to no adapter role.
 * Columns the bait must reach (usage, the content columns, created_at,
 * updated_at) are declared without an affinity: the bait includes malformed
 * JSON text and mixed storage classes, which a hard JSON/BIGINT affinity
 * could not physically store — the adapter never trusts a declared type, it
 * classifies the stored value.
 *
 * `PRAGMA journal_mode = WAL` runs at creation and the WRITER connection
 * stays open until info.close(): the -wal sidecar therefore physically
 * exists beside the file at import time (AC-1's WAL-with-sidecar
 * precondition, ADR-6's falsification risk).
 *
 * Every ChatFixtureInfo fact is DERIVED from the rows this builder
 * physically wrote, through the adapter's own imported rules (toInstantParts,
 * resolveModel, classifyUsage, resolveUsageTokens, resolvePromptCount,
 * deriveSourceId) — never hand-copied, so builder facts and adapter ids
 * cannot drift apart (the US-26 discipline).
 */

/** Default marker when the caller does not supply one. */
export const CHAT_FIXTURE_MARKER = 'MK-chat-content-9e2f7c14';

/** Canonical import window: inclusive since, exclusive until (both edges pinned). */
export const CANONICAL_CHAT_WINDOW = {
  sinceUtc: '2026-11-24T00:00:00Z',
  untilUtc: '2026-11-28T00:00:00Z',
};

const SINCE_MS = Date.parse(CANONICAL_CHAT_WINDOW.sinceUtc);
const UNTIL_MS = Date.parse(CANONICAL_CHAT_WINDOW.untilUtc);

/** Epoch SECONDS of a UTC ISO instant (the live BIGINT shape). */
const s = (isoUtc: string): number => Date.parse(isoUtc) / 1000;

/* ------------------------------------------------------------------ *
 * Named bait texts (marker inside; values the review check must see)
 * ------------------------------------------------------------------ */

/** The malformed-usage TEXT of msg_bad_usage — skipped with a numeric tally. */
export function badUsageText(marker: string): string {
  return `not json: ${marker}`;
}

/** A valid JSON object with NO token keys, marker inside a string value. */
export function noteUsageText(marker: string): string {
  return JSON.stringify({ note: `${marker} filler` });
}

/** Unterminated JSON model descriptor with the marker inside (brace guard). */
export function badModelAliasText(marker: string): string {
  return `{"id":"${marker}`;
}

/** The AC-5 growing-row target: msg_grow's usage filled between runs. */
export const GROWN_USAGE_TEXT = '{"prompt_tokens":999,"completion_tokens":99}';

/* ------------------------------------------------------------------ *
 * The canonical named rows (design §The canonical fixture contract).
 * ------------------------------------------------------------------ */

interface ChatMsgSpec {
  /** Test-visible label; NEVER stored (the id column carries idValue). */
  label: string;
  /** Value physically written to the id column; null forces the derived path. */
  idValue: string | null;
  chatId: string;
  /** Value written to role; unknown on purpose (the NULL-role default pin). */
  role: unknown;
  /** Value written to model_id; null = the row has no model (skipped). */
  modelId: unknown;
  /** Value written to usage: TEXT, malformed TEXT or null. */
  usage: unknown;
  /**
   * Value written to created_at: epoch SECONDS (bound INTEGER via BigInt),
   * TEXT with a UTC designator (the straddle pair) or a REAL fraction
   * (the truncation pin / the below-band row).
   */
  created: unknown;
  /** Value written to updated_at — volatile, never selected. */
  updated: unknown;
}

function mk(
  label: string,
  idValue: string | null,
  chatId: string,
  role: unknown,
  modelId: unknown,
  usage: unknown,
  created: unknown,
): ChatMsgSpec {
  return { label, idValue, chatId, role, modelId, usage, created, updated: null };
}

/** INTEGER epoch-seconds binding (better-sqlite3 stores a JS number as REAL). */
function bindInstant(value: unknown): unknown {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return BigInt(value);
  }
  return value;
}

const OPENAI_USAGE =
  '{"prompt_tokens":100,"completion_tokens":30,"total_tokens":130,' +
  '"prompt_tokens_details":{"cached_tokens":10},"completion_tokens_details":{"reasoning_tokens":5}}';
const OLLAMA_USAGE = '{"prompt_eval_count":200,"eval_count":50,"total_tokens":250,"approximate_total":1}';

/** The 20 named rows of the design's contract table (bulk/variants are opt-in). */
function canonicalRows(marker: string): ChatMsgSpec[] {
  return [
    // The two recorded key-set variants, asserted individually (AC-1).
    mk('msg_oa_assist', 'msg_oa_assist', 'cht_alpha', 'assistant', 'acme/llm-alpha', OPENAI_USAGE,
      s('2026-11-26T02:00:00Z')),
    mk('msg_oa_user', 'msg_oa_user', 'cht_alpha', 'user', 'acme/llm-alpha', null,
      s('2026-11-26T01:59:00Z')),
    mk('msg_ol_assist', 'msg_ol_assist', 'cht_gamma', 'assistant', 'acme/llm-gamma:latest', OLLAMA_USAGE,
      s('2026-11-26T03:00:00Z')),
    mk('msg_ol_user', 'msg_ol_user', 'cht_gamma', 'user', 'acme/llm-gamma:latest', null,
      s('2026-11-26T02:59:00Z')),
    // Cache breakdown summed only because the input chain is empty.
    mk('msg_cache_only', 'msg_cache_only', 'cht_cache', 'assistant', 'acme/llm-alpha',
      '{"prompt_cache_hit_tokens":40,"prompt_cache_miss_tokens":60,"completion_tokens":25}',
      s('2026-11-26T04:00:00Z')),
    // Token-less valid object: prompt-only + the token-missing tally (AC-2).
    mk('msg_missing_note', 'msg_missing_note', 'cht_note', 'user', 'acme/llm-alpha',
      noteUsageText(marker), s('2026-11-26T04:30:00Z')),
    // Malformed usage TEXT: skipped with the usage_skipped tally (AC-2).
    mk('msg_bad_usage', 'msg_bad_usage', 'cht_alpha', 'assistant', 'acme/llm-alpha',
      badUsageText(marker), s('2026-11-26T05:00:00Z')),
    // No usable model: skipped, never guessed.
    mk('msg_norole', 'msg_norole', 'cht_norole', 'assistant', null,
      '{"prompt_tokens":1,"completion_tokens":1}', s('2026-11-26T09:00:00Z')),
    // The straddling pair: ±1 s of Asia/Singapore midnight on two local days.
    mk('msg_strad_eve', 'msg_strad_eve', 'cht_straddle', 'assistant', 'llm-epsilon',
      '{"prompt_tokens":7,"completion_tokens":14,"total_tokens":21}', '2026-11-25T15:59:59Z'),
    mk('msg_strad_morn', 'msg_strad_morn', 'cht_straddle', 'assistant', 'llm-epsilon',
      '{"prompt_eval_count":8,"eval_count":16}', '2026-11-25T16:00:00Z'),
    // Same full basis: ONE derived event, tokens and prompts folded (US-26 route (b)).
    mk('msg_dup_a', null, 'cht_dup', 'assistant', 'llm-omega',
      '{"prompt_tokens":10,"completion_tokens":20,"total_tokens":30}', s('2026-11-26T06:00:00Z')),
    mk('msg_dup_b', null, 'cht_dup', 'assistant', 'llm-omega',
      '{"prompt_tokens":5,"completion_tokens":15,"total_tokens":20}', s('2026-11-26T06:00:00Z')),
    // +1 s: a genuinely distinct event (the never-fold-distinct pin).
    mk('msg_dup_c', null, 'cht_dup', 'assistant', 'llm-omega',
      '{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}', s('2026-11-26T06:00:01Z')),
    // Growing row: usage NULL on the canonical build, filled by the AC-5 test.
    mk('msg_grow', null, 'cht_grow', 'assistant', 'llm-kappa', null, s('2026-11-26T07:00:00Z')),
    // NULL role on a REAL epoch-seconds fraction: default prompt 1 + both instant flags.
    mk('msg_defrole', null, 'cht_edges', null, 'llm-mu', '{"input_tokens":12,"output_tokens":3}',
      1_795_708_799.4007),
    // Window edges: exactly `since` in, exactly `until` out.
    mk('msg_edge_in', 'msg_edge_in', 'cht_edges', 'assistant', 'llm-edge',
      '{"prompt_tokens":3,"completion_tokens":4}', s(CANONICAL_CHAT_WINDOW.sinceUtc)),
    mk('msg_edge_out', 'msg_edge_out', 'cht_edges', 'assistant', 'llm-edge',
      '{"prompt_tokens":900,"completion_tokens":900}', s(CANONICAL_CHAT_WINDOW.untilUtc)),
    // Older than any canonical window: excluded.
    mk('msg_old', 'msg_old', 'cht_old', 'assistant', 'llm-old',
      '{"prompt_tokens":2,"completion_tokens":2}', s('2026-10-01T01:00:00Z')),
    // Unterminated descriptor model alias with the marker inside: MODEL_FALLBACK.
    mk('msg_brace', 'msg_brace', 'cht_brace', 'assistant', badModelAliasText(marker),
      '{"prompt_tokens":5,"completion_tokens":5}', s('2026-11-26T08:00:00Z')),
    // Below the epoch-seconds band: skipped with the unresolved-instant tally.
    mk('msg_bad_inst', 'msg_bad_inst', 'cht_badinst', 'assistant', 'llm-zeta',
      '{"prompt_tokens":2,"completion_tokens":1}', 1.5),
  ];
}

/** Bulk rows: own chats, alternating roles, generated names, 1 s steps back. */
const BULK_BASE_S = s('2026-11-27T00:00:00Z');
const BULK_MODELS = ['llm-bulk-a', 'llm-bulk-b', 'llm-bulk-c'];

function bulkRows(count: number): ChatMsgSpec[] {
  const rows: ChatMsgSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    const isUser = i % 2 === 0;
    rows.push({
      label: `bulk-${i}`,
      idValue: `bulk_msg_${i}`,
      chatId: `cht_bulk_${i}`,
      role: isUser ? 'user' : 'assistant',
      modelId: BULK_MODELS[i % BULK_MODELS.length],
      usage: isUser ? null : `{"prompt_tokens":${i % 500},"completion_tokens":${i % 300}}`,
      created: BULK_BASE_S - i,
      updated: bindInstant(BULK_BASE_S - i + 60),
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ *
 * Facts DERIVED from the specs the builder physically writes.
 * ------------------------------------------------------------------ */

/** One stored event the plan yields, with the merge-aware drift flags. */
interface EventPlan {
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  model: string;
  dayLocal: string;
  occurredAtUtc: string;
  occurredMs: number;
  instantTruncated: boolean;
  instantRescaled: boolean;
  promptCountDefaulted: boolean;
}

interface PlanResult {
  inWindowRows: number;
  skippedModel: number;
  usageSkipped: number;
  tokenMissing: number;
  folded: number;
  unresolved: number;
  events: Map<string, EventPlan>;
}

/**
 * Mirror of the adapter's read loop for the BUILDER's facts only (the tests
 * recompute every AC-1/AC-4 sum in-test from the source rows as well). It
 * calls the very functions the adapter calls, so facts cannot drift.
 */
function planRows(rows: readonly ChatMsgSpec[]): PlanResult {
  let inWindowRows = 0;
  let skippedModel = 0;
  let usageSkipped = 0;
  let tokenMissing = 0;
  let folded = 0;
  let unresolved = 0;
  const events = new Map<string, EventPlan>();
  for (const row of rows) {
    let parts;
    try {
      parts = toInstantParts(row.created, 'created_at');
    } catch {
      unresolved += 1;
      continue;
    }
    const at = Date.parse(parts.iso);
    if (at < SINCE_MS || at >= UNTIL_MS) {
      continue;
    }
    inWindowRows += 1;
    const model = resolveModel({ modelId: row.modelId });
    if (model === null) {
      skippedModel += 1;
      continue;
    }
    const fate = classifyUsage(row.usage);
    if (fate === 'unusable') {
      usageSkipped += 1;
      continue;
    }
    let input = 0;
    let output = 0;
    let missing = true;
    if (fate === 'ok') {
      const tokens = resolveUsageTokens(parseUsageObject(row.usage), row.label);
      ({ input, output, missing } = tokens);
    }
    if (missing) {
      tokenMissing += 1;
    }
    const prompt = resolvePromptCount({ role: row.role }, row.label);
    const natural =
      typeof row.idValue === 'string' && row.idValue.trim() !== '' ? row.idValue : undefined;
    const key =
      natural ?? deriveSourceId(row.chatId, model, { role: row.role, instantIso: parts.iso });
    const day = toDayLocal(parts.iso, DEFAULT_TIMEZONE);
    const held = events.get(key);
    if (held === undefined) {
      events.set(key, {
        inputTokens: input,
        outputTokens: output,
        promptCount: prompt.promptCount,
        model,
        dayLocal: day,
        occurredAtUtc: parts.iso,
        occurredMs: Date.parse(parts.iso),
        instantTruncated: parts.truncated,
        instantRescaled: parts.rescaled,
        promptCountDefaulted: prompt.defaulted,
      });
    } else {
      // The foldMapped semantics mirrored: tokens and prompts SUMMED, later
      // instant wins (its day with it), drift flags OR-ed.
      held.inputTokens += input;
      held.outputTokens += output;
      held.promptCount += prompt.promptCount;
      folded += 1;
      if (Date.parse(parts.iso) > held.occurredMs) {
        held.occurredMs = Date.parse(parts.iso);
        held.occurredAtUtc = parts.iso;
        held.dayLocal = day;
      }
      held.instantTruncated = held.instantTruncated || parts.truncated;
      held.instantRescaled = held.instantRescaled || parts.rescaled;
      held.promptCountDefaulted = held.promptCountDefaulted || prompt.defaulted;
    }
  }
  return { inWindowRows, skippedModel, usageSkipped, tokenMissing, folded, unresolved, events };
}

/** Counts every canonical-build plan yields (derived at module load, pinned by tests). */
function canonicalCounts() {
  const plan = planRows(canonicalRows(CHAT_FIXTURE_MARKER));
  const yielded = [...plan.events.values()];
  return {
    messageRows: canonicalRows(CHAT_FIXTURE_MARKER).length,
    inWindowRows: plan.inWindowRows,
    expectedSkipped: plan.skippedModel,
    expectedUsageSkipped: plan.usageSkipped,
    expectedTokenMissing: plan.tokenMissing,
    expectedFolded: plan.folded,
    expectedModelFallbacks: yielded.filter((e) => e.model === MODEL_FALLBACK).length,
    expectedPromptCountDefaults: yielded.filter((e) => e.promptCountDefaulted).length,
    expectedUnresolved: plan.unresolved,
    expectedTruncated: yielded.filter((e) => e.instantTruncated).length,
    expectedRescaled: yielded.filter((e) => e.instantRescaled).length,
    expectedEvents: plan.events.size,
    days: [...new Set(yielded.map((e) => e.dayLocal))].sort(),
  };
}

/**
 * The canonical facts of the design's contract, as a frozen record tests can
 * name (the builder returns the same numbers re-derived per build).
 */
export const CANONICAL_CHAT_FACTS = Object.freeze(canonicalCounts());

/** One AC-1/AC-4 named fact: a source row with its expected stored shape. */
export interface ChatRowFact {
  /** Test-visible label; NOT stored unless the id column carries it. */
  label: string;
  chatId: string;
  role: unknown;
  /** The stored model the row resolves to (MODEL_FALLBACK for the brace bait). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  dayLocal: string;
  occurredAtUtc: string;
  /** The classifier's own ADR-4 fallback — the adapter supplies no task value. */
  taskType: 'Uncategorised';
  /** Natural id verbatim, else the D-I1 derived id — the single source of truth. */
  sourceId: string;
  idKind: 'natural' | 'derived';
  /** Whether the row lands in the token-missing tally. */
  tokenMissing: boolean;
  instantTruncated: boolean;
  instantRescaled: boolean;
  promptCountDefaulted: boolean;
}

function rowFact(row: ChatMsgSpec): ChatRowFact | null {
  let parts;
  try {
    parts = toInstantParts(row.created, 'created_at');
  } catch {
    return null; // excluded row (unresolvable instant)
  }
  const at = Date.parse(parts.iso);
  if (at < SINCE_MS || at >= UNTIL_MS) {
    return null; // excluded by the window
  }
  const model = resolveModel({ modelId: row.modelId });
  if (model === null) {
    return null; // skipped for want of a model
  }
  const fate = classifyUsage(row.usage);
  if (fate === 'unusable') {
    return null; // skipped for want of a usable usage value
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let tokenMissing = true;
  if (fate === 'ok') {
    const tokens = resolveUsageTokens(parseUsageObject(row.usage), row.label);
    inputTokens = tokens.input;
    outputTokens = tokens.output;
    tokenMissing = tokens.missing;
  }
  const prompt = resolvePromptCount({ role: row.role }, row.label);
  const natural = typeof row.idValue === 'string' && row.idValue.trim() !== '' ? row.idValue : undefined;
  return {
    label: row.label,
    chatId: row.chatId,
    role: row.role,
    model,
    inputTokens,
    outputTokens,
    promptCount: prompt.promptCount,
    dayLocal: toDayLocal(parts.iso, DEFAULT_TIMEZONE),
    occurredAtUtc: parts.iso,
    taskType: 'Uncategorised',
    sourceId:
      natural ?? deriveSourceId(row.chatId, model, { role: row.role, instantIso: parts.iso }),
    idKind: natural === undefined ? 'derived' : 'natural',
    tokenMissing,
    instantTruncated: parts.truncated,
    instantRescaled: parts.rescaled,
    promptCountDefaulted: prompt.defaulted,
  };
}

/**
 * The named-row facts of the canonical build (single rows only — the folded
 * pair is covered through EXPECTED_DUP_EVENT, whose figures are the SUM of
 * its two rows as the merged fold produces them).
 */
export const CHAT_FACTS: Readonly<Record<string, ChatRowFact>> = (() => {
  const facts: Record<string, ChatRowFact> = {};
  for (const row of canonicalRows(CHAT_FIXTURE_MARKER)) {
    if (row.label === 'msg_dup_a' || row.label === 'msg_dup_b') {
      continue; // folded into one event; the pair fact is pinned separately
    }
    const fact = rowFact(row);
    if (fact !== null) {
      facts[row.label] = fact;
    }
  }
  return facts;
})();

/**
 * The single event msg_dup_a + msg_dup_b fold into: the shared basis
 * `chat-tool|cht_dup|llm-omega|r=assistant|i=2026-11-26T06:00:00.000Z`,
 * tokens AND prompts summed, the later instant kept.
 */
export const EXPECTED_DUP_EVENT = (() => {
  const dupA = canonicalRows(CHAT_FIXTURE_MARKER).find((r) => r.label === 'msg_dup_a')!;
  const parts = toInstantParts(dupA.created, 'created_at');
  return {
    sourceId: deriveSourceId(dupA.chatId, 'llm-omega', { role: 'assistant', instantIso: parts.iso }),
    inputTokens: 15, // 10 + 5
    outputTokens: 35, // 20 + 15
    promptCount: 0,
    model: 'llm-omega',
    dayLocal: '2026-11-26',
    taskType: 'Uncategorised' as const,
  };
})();

/**
 * The msg_grow fact: the derived id is pinned from the row's own (immutable)
 * instant, so it survives the AC-5 usage UPDATE unchanged — the volatile
 * usage values are excluded from the basis.
 */
export const GROW_FACT = (() => {
  const grow = canonicalRows(CHAT_FIXTURE_MARKER).find((r) => r.label === 'msg_grow')!;
  const parts = toInstantParts(grow.created, 'created_at');
  return {
    label: 'msg_grow',
    sourceId: deriveSourceId(grow.chatId, 'llm-kappa', { role: 'assistant', instantIso: parts.iso }),
    chatId: grow.chatId,
    model: 'llm-kappa',
  };
})();

/** Rows the canonical window excludes or the adapter skips (never stored). */
export const CHAT_EXCLUDED_IDS = [
  'msg_edge_out',
  'msg_old',
  'msg_bad_inst',
  'msg_bad_usage',
  'msg_norole',
] as const;

/* ------------------------------------------------------------------ *
 * Builder
 * ------------------------------------------------------------------ */

export interface ChatFixtureOptions {
  /** Directory the fixture file is written into. */
  dir: string;
  /** File name inside `dir`; default 'chat-tool.db'. */
  fileName?: string;
  /** Unique bait written into every content-bearing column and the named bait rows. */
  marker?: string;
  /** Bulk generated message rows appended (own chats; sanity check). */
  usageCount?: number;
  /** D-U3 fail-closed variant: EVERY row's usage rewritten to unusable TEXT. */
  allUsageUnusable?: boolean;
  /** D-U3 asymmetry variant: EVERY row's usage rewritten to NULL. */
  allUsageNull?: boolean;
}

export interface ChatFixtureInfo {
  dbPath: string;
  /** The marker actually written (defaults to CHAT_FIXTURE_MARKER). */
  marker: string;
  /** Rows physically written to chat_message (named + bulk). */
  messageRows: number;
  /** Rows whose instant resolves inside the canonical window (pre-skip). */
  inWindowRows: number;
  /** In-window rows skipped for want of a usable model. */
  expectedSkipped: number;
  /** In-window rows skipped for a present-but-unusable usage value. */
  expectedUsageSkipped: number;
  /** Rows yielded with no usable token figure on either side (pre-fold). */
  expectedTokenMissing: number;
  /** Rows folded into an already-held derived id by the settled grain. */
  expectedFolded: number;
  /** Yielded events whose model is the fixed brace/fallback name. */
  expectedModelFallbacks: number;
  /** Yielded events whose prompt_count came from the role default. */
  expectedPromptCountDefaults: number;
  /** Rows READ whose instant was unresolvable (window-independent). */
  expectedUnresolved: number;
  /** Yielded events whose stored instant lost a sub-millisecond fraction. */
  expectedTruncated: number;
  /** Yielded events whose instant came through the epoch-seconds band. */
  expectedRescaled: number;
  /** usage_event rows expected after the derived-id fold. */
  expectedEvents: number;
  /** Distinct day_local values the canonical window yields, ascending. */
  days: string[];
  /**
   * Close the held writer connection. Throws while the -wal sidecar that AC-1
   * depends on has vanished underneath a still-open connection. Idempotent.
   */
  close(): void;
}

function contentText(marker: string, what: string): string {
  return `[${marker}] generated ${what} — never leaves the source`;
}

/**
 * Build the generated Chat-tool fixture: the full-inventory chat_message
 * table in WAL mode with a live -wal sidecar until info.close(). Returns what
 * was physically written plus the counts the canonical run must produce, all
 * of it derived through the adapter's own imported rule functions.
 */
export function writeChatToolFixture(options: ChatFixtureOptions): ChatFixtureInfo {
  const marker = options.marker ?? CHAT_FIXTURE_MARKER;
  if (options.allUsageUnusable === true && options.allUsageNull === true) {
    throw new Error('the two whole-column usage variants contradict each other');
  }
  const rows = canonicalRows(marker);
  rows.push(...bulkRows(options.usageCount ?? 0));
  if (options.allUsageUnusable === true) {
    for (const row of rows) {
      row.usage = badUsageText(marker);
    }
  }
  if (options.allUsageNull === true) {
    for (const row of rows) {
      row.usage = null;
    }
  }

  const plan = planRows(rows);
  const yielded = [...plan.events.values()];

  fs.mkdirSync(options.dir, { recursive: true });
  const dbPath = path.join(options.dir, options.fileName ?? 'chat-tool.db');
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });

  const db = new Database(dbPath);
  let closed = false;
  try {
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE chat_message (
        id TEXT,
        chat_id TEXT NOT NULL,
        user_id TEXT,
        role TEXT,
        parent_id TEXT,
        content,
        output,
        model_id TEXT,
        files,
        sources,
        embeds,
        done BOOLEAN,
        status_history,
        error,
        usage,
        created_at,
        updated_at,
        context_summary TEXT,
        meta
      );
    `);

    const insert = db.prepare(
      `INSERT INTO chat_message (
         id, chat_id, user_id, role, parent_id, content, output, model_id,
         files, sources, embeds, done, status_history, error, usage,
         created_at, updated_at, context_summary, meta
       ) VALUES (
         @id, @chatId, @userId, @role, @parentId, @content, @output, @modelId,
         @files, @sources, @embeds, @done, @statusHistory, @error, @usage,
         @created, @updated, @contextSummary, @meta
       )`,
    );

    const writeAll = db.transaction(() => {
      for (const row of rows) {
        insert.run({
          id: row.idValue,
          chatId: row.chatId,
          userId: 'usr_fixture_generated',
          role: (row.role as never) ?? null,
          parentId: null,
          content: contentText(marker, `message content for ${row.label}`),
          output: contentText(marker, `message output for ${row.label}`),
          modelId: (row.modelId as never) ?? null,
          files: null,
          sources: null,
          embeds: null,
          done: 1,
          statusHistory: contentText(marker, `status history for ${row.label}`),
          error: contentText(marker, `error field for ${row.label}`),
          usage: (row.usage as never) ?? null,
          created: bindInstant(row.created),
          updated: row.updated === null ? null : bindInstant(row.updated),
          contextSummary: contentText(marker, `context summary for ${row.label}`),
          meta: JSON.stringify({ note: contentText(marker, `meta for ${row.label}`) }),
        });
      }
    });
    writeAll();

    // Builder self-check: the WAL sidecar the AC-1 precondition relies on
    // must physically exist while the writer connection is held open.
    if (!fs.existsSync(`${dbPath}-wal`)) {
      throw new Error(`fixture: expected a live -wal sidecar beside ${path.basename(dbPath)}`);
    }

    return {
      dbPath,
      marker,
      messageRows: rows.length,
      inWindowRows: plan.inWindowRows,
      expectedSkipped: plan.skippedModel,
      expectedUsageSkipped: plan.usageSkipped,
      expectedTokenMissing: plan.tokenMissing,
      expectedFolded: plan.folded,
      expectedModelFallbacks: yielded.filter((e) => e.model === MODEL_FALLBACK).length,
      expectedPromptCountDefaults: yielded.filter((e) => e.promptCountDefaulted).length,
      expectedUnresolved: plan.unresolved,
      expectedTruncated: yielded.filter((e) => e.instantTruncated).length,
      expectedRescaled: yielded.filter((e) => e.instantRescaled).length,
      expectedEvents: plan.events.size,
      days: [...new Set(yielded.map((e) => e.dayLocal))].sort(),
      close(): void {
        if (closed) {
          return;
        }
        // The self-check the spec pins: never close over a vanished sidecar.
        if (!fs.existsSync(`${dbPath}-wal`)) {
          throw new Error(`fixture: -wal sidecar vanished before close() for ${path.basename(dbPath)}`);
        }
        closed = true;
        db.close();
      },
    };
  } catch (err) {
    closed = true;
    db.close();
    throw err;
  }
}
