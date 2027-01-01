import crypto from 'crypto';
import { MODEL_FALLBACK, normaliseModel } from '../modelNormalise';
import {
  InstantParts,
  MappedRow,
  deriveGrainSegment,
  readNonNegativeInt,
  toInstantParts,
} from './agentToolMap';

/**
 * Pure row mapping for the Chat-tool adapter (US-18): one per-message row of
 * the source's `chat_message` table in, one MappedRow (or a skip) out. This
 * module imports no fs and no SQLite, so the whole contract is unit-testable
 * without a database; the adapter keeps only the source-access concern.
 *
 * The instant contract, the non-negative-integer discipline and the fold
 * machinery are IMPORTED from agentToolMap.ts (US-24/25/26) — never copied
 * here, so the two adapters cannot fork the band rules.
 *
 * Content columns (content, output, files, sources, embeds, status_history,
 * error, context_summary, meta) belong to no role the adapter resolves, so
 * none can reach a record (BR-1, AC-6). The usage column IS the token source
 * the story names: its parsed object is read ONLY through the frozen key
 * allow-list below (design D-T1); every other key — combined totals,
 * approximations, detail objects — is ignored, never summed.
 *
 * Every error message carries a row label, a column role, a key name and a
 * VALUE TYPE (or a string length) — never a source value (NFR-5), because a
 * message can end up stored in import_run.error.
 */

/** The --tool name and usage_event.tool value (aliased per the backlog header). */
export const CHAT_TOOL = 'chat-tool';

/** The logical source table named in error text (the design's source column contract). */
const CHAT_MESSAGE_TABLE = 'chat_message';

/** Thrown by the mapping module; names table/column/key/value-TYPE only. */
export class ChatToolMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatToolMapError';
  }
}

/**
 * One row of the adapter's column-list SELECT, keyed by role (raw SQLite
 * values). `updated_at` is deliberately absent: it is volatile and belongs to
 * no role, so the adapter never selects it.
 */
export interface ChatRow {
  id?: unknown;          // chat_message.id  — natural-id bypass when a usable string
  chatId?: unknown;      // chat_message.chat_id
  role?: unknown;        // chat_message.role
  modelId?: unknown;     // chat_message.model_id
  usage?: unknown;       // chat_message.usage — raw stored value, parsed in-process
  createdAt?: unknown;   // chat_message.created_at — the row's own instant (epoch contract)
}

/**
 * The usage column's three fates (D-U3's vocabulary; the adapter drives its
 * census and its per-row skip from this):
 *  absent   — NULL/undefined: the tolerated shape (AC-2), never corruption evidence;
 *  ok       — parses to a plain (non-array) JSON object;
 *  unusable — present but not a plain JSON object (bad text, BLOB, JSON scalar/array).
 */
export type UsageFate = 'absent' | 'ok' | 'unusable';

/**
 * D-T1 — the frozen JSON-usage key-variant chains (pinned from the git-ignored
 * US-1 §3.2 inventory, key NAMES only; no live value is copied into any repo
 * file). First present, usable key wins; a NULL candidate is skipped and the
 * chain continues; a present-but-malformed value is drift and throws.
 * The OpenAI-style family comes first, the Ollama-style (prompt_eval_count /
 * eval_count) is the second recorded variant, and the bare singular/plural
 * spellings cover the mixed shapes (design OQ-2).
 */
export const INPUT_USAGE_KEYS: readonly string[] = Object.freeze([
  'prompt_tokens',
  'input_tokens',
  'prompt_eval_count',
  'prompt_token',
]);

export const OUTPUT_USAGE_KEYS: readonly string[] = Object.freeze([
  'completion_tokens',
  'output_tokens',
  'eval_count',
  'response_tokens',
  'response_token',
]);

/**
 * The OpenAI-style input breakdown: the two keys are SUMMED into the input
 * figure ONLY when the input chain found nothing at all (input = hit + miss),
 * and are type-checked then dropped when a chain key won — never additive
 * (the US-17 cached/reasoning never-additive rule).
 */
export const INPUT_CACHE_KEYS: readonly string[] = Object.freeze([
  'prompt_cache_hit_tokens',
  'prompt_cache_miss_tokens',
]);

/*
 * Ignored inventory keys, recorded for the review check and read by NO line
 * of code: total_tokens (a combined total, decomposable into neither stored
 * side), approximate_total, prompt_tokens_details and
 * completion_tokens_details (detail objects — the parser never descends).
 */

/** Describe a value by type (and string length) only — never echo source text (NFR-5). */
export function describeValue(value: unknown): string {
  if (typeof value === 'string') {
    return `string(len ${value.length})`;
  }
  if (value === null) {
    return 'null';
  }
  return typeof value;
}

/** A natural row id is a key, not prose — nameable only in this conservative shape. */
const SAFE_ROW_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** A safe row label for error text: a conservative natural id, else value TYPES. */
export function describeRow(row: ChatRow): string {
  const id = nonEmpty(row.id);
  if (id !== undefined && SAFE_ROW_ID.test(id)) {
    return id;
  }
  return `row(chat ${describeValue(nonEmpty(row.chatId))} model ${describeValue(nonEmpty(row.modelId))})`;
}

/**
 * The fate of one usage column value, straight from its stored shape. Text
 * that parses to a plain object is 'ok'; everything else that is present
 * (bad text, BLOB, JSON scalar or array, non-text value) is 'unusable'; only
 * NULL/undefined is 'absent' — the shape AC-2 promises to tolerate.
 */
export function classifyUsage(value: unknown): UsageFate {
  if (value === undefined || value === null) {
    return 'absent';
  }
  if (typeof value === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return 'unusable';
    }
    return isPlainObject(parsed) ? 'ok' : 'unusable';
  }
  return 'unusable';
}

function isPlainObject(parsed: unknown): parsed is Record<string, unknown> {
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
}

/**
 * Return the parsed usage object; throw naming table, column and value TYPE
 * only when the value is not 'ok'. The caller classifies first, so a throw
 * here is a contract violation, not drift.
 */
export function parseUsageObject(value: unknown): Record<string, unknown> {
  // classifyUsage 'ok' means exactly: a string that JSON.parses to a plain
  // (non-array) object — so re-parsing here cannot throw.
  if (classifyUsage(value) !== 'ok') {
    throw new ChatToolMapError(
      `${CHAT_MESSAGE_TABLE}.usage: expected a plain JSON object, got ${describeValue(value)}`,
    );
  }
  return JSON.parse(value as string) as Record<string, unknown>;
}

/**
 * One chain step, merged readNonNegativeInt discipline: NULL/absent candidate
 * continues the chain (null); an integer >= 0 wins; anything else is drift —
 * throw naming table, column `usage`, the key name and the value TYPE only.
 * A malformed value never reaches the prompt-only default (the merged rule).
 */
function readChainValue(
  usage: Record<string, unknown>,
  key: string,
  rowLabel: string,
): number | null {
  const value = usage[key];
  if (value === undefined || value === null) {
    return null;
  }
  try {
    return readNonNegativeInt(value, `usage.${key}`, rowLabel);
  } catch {
    throw new ChatToolMapError(
      `${rowLabel}: ${CHAT_MESSAGE_TABLE} column usage key '${key}' must be an integer >= 0, got ${describeValue(value)}`,
    );
  }
}

/**
 * Token figures for one usage object from the D-T1 chains. Each side: first
 * usable chain key wins; the input side additionally falls back to
 * prompt_cache_hit_tokens + prompt_cache_miss_tokens SUMMED, but ONLY when
 * its chain found nothing (never added to a chain value). `missing` is true
 * when neither side had any usable figure — the caller yields the row 0/0 and
 * tallies tokenMissingCount (AC-2's never-a-silent-signal case). The cache
 * pair is type-checked on every row (a malformed cache value fails loudly
 * even when a chain key won), matching the merged breakdown discipline.
 */
export function resolveUsageTokens(
  usage: Record<string, unknown>,
  rowLabel: string,
): { input: number; output: number; missing: boolean } {
  let input: number | null = null;
  for (const key of INPUT_USAGE_KEYS) {
    const value = readChainValue(usage, key, rowLabel);
    if (value !== null) {
      input = value;
      break;
    }
  }
  let cacheSum = 0;
  let cachePresent = false;
  for (const key of INPUT_CACHE_KEYS) {
    const value = readChainValue(usage, key, rowLabel);
    if (value !== null) {
      cacheSum += value;
      cachePresent = true;
    }
  }
  if (input === null && cachePresent) {
    input = cacheSum;
  }
  let output: number | null = null;
  for (const key of OUTPUT_USAGE_KEYS) {
    const value = readChainValue(usage, key, rowLabel);
    if (value !== null) {
      output = value;
      break;
    }
  }
  const missing = input === null && output === null;
  return { input: input ?? 0, output: output ?? 0, missing };
}

/**
 * D-P1: prompt_count for a message row — the opencode user-message baseline
 * (US-1 findings §5) in the merged resolvePromptCount pattern shape.
 * 'user' (trim + ASCII-lowercase) is the prompt-bearing role; any other
 * usable role counts 0; a NULL / non-string / blank role is the merged
 * default-with-signal fallback: 1 + defaulted (an anomaly that should
 * inflate FR-4's measure visibly, with its number on the line, rather than
 * silently under-count it).
 */
export function resolvePromptCount(
  row: ChatRow,
  rowLabel: string,
): { promptCount: number; defaulted: boolean } {
  void rowLabel; // kept for the merged signature; the role rule names no column value
  const role = row.role;
  if (typeof role === 'string') {
    const folded = role.trim().toLowerCase();
    if (folded !== '') {
      return folded === 'user'
        ? { promptCount: 1, defaulted: false }
        : { promptCount: 0, defaulted: false };
    }
  }
  return { promptCount: 1, defaulted: true };
}

/**
 * The stored model name: US-23 normalisation, then the brace guard — AC-6
 * requires 0 stored values containing '{' or '}', so any residue becomes the
 * fixed fallback rather than being stored verbatim. There is no provider
 * join: this table records the model reference per message.
 *
 * Returns null when the row has no model at all (absent/blank) — such a row
 * is drift or a roll-up and cannot be attributed to FR-8's model split, so
 * the caller skips it instead of storing a silent 'unknown'.
 */
export function resolveModel(row: ChatRow): string | null {
  if (row.modelId === undefined || row.modelId === null) {
    return null;
  }
  if (typeof row.modelId === 'string' && row.modelId.trim() === '') {
    return null;
  }
  const model = normaliseModel(row.modelId).model;
  if (model.includes('{') || model.includes('}')) {
    return MODEL_FALLBACK;
  }
  return model;
}

/** The two extra basis values of D-I1, by role, raw SQLite values. */
export interface ChatGrainExtra {
  role?: unknown;
  instantIso?: string;
}

/**
 * D-I1 (US-26 settled route (b) applied to this per-message table):
 * 'derived:' plus the first 32 hex of sha256 over the FIXED-ORDER basis
 *   parts = ['chat-tool', chatId, resolvedModel]
 *   (+ 'r=' + deriveGrainSegment(role) when the role is usable)
 *   (+ 'i=' + instantIso — always present: a row without a resolvable
 *      instant never reaches this call)
 *
 * The r=/i= labels keep a role value and an instant that LOOK alike apart,
 * and an unusable role hashes the exact narrower string, so role-column drift
 * behaves like US-26's omitted segment (D-G3's fate rule).
 *
 * The basis deliberately EXCLUDES the volatile columns — the usage JSON
 * values (an in-flight assistant row gains its token keys when generation
 * completes) and updated_at — and INCLUDES the birth instant, because for an
 * appended message row created_at never changes between re-reads (exactly
 * opencode's merged derived id, which includes time_created). A still-growing
 * message row therefore keeps its id and updates in place (FR-17, NFR-7).
 * The residual same-instant collision is US-26's fold case: foldMapped sums
 * tokens AND prompts, keeps the later instant and ORs the flags.
 */
export function deriveSourceId(
  chatId: string,
  model: string,
  extra: ChatGrainExtra,
): string {
  const parts = [CHAT_TOOL, chatId, model];
  const role = deriveGrainSegment(extra.role);
  if (role !== null) {
    parts.push(`r=${role}`);
  }
  if (extra.instantIso !== undefined && extra.instantIso !== '') {
    parts.push(`i=${extra.instantIso}`);
  }
  const hex = crypto
    .createHash('sha256')
    .update(parts.join('|'), 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `derived:${hex}`;
}

/**
 * Map one message row to a MappedRow (shape reused from agentToolMap), or
 * return null when the row carries no usable model reference (skip). The
 * metadata is always {} — the tool records no classifier inputs (US-1 §3.2
 * 3b), so toUsageEvent's classify({}) yields the ADR-4 'Uncategorised'
 * fallback: the adapter supplies no task value and hardcodes nothing (AC-3).
 * straddlesMidnight stays false: a message row belongs to one instant by
 * construction.
 *
 * Throws ChatToolMapError (naming table/column/key/TYPE only) on a missing
 * chat_id or a malformed usage chain value; the caller has already resolved
 * the instant, so toInstantParts cannot throw for a row the loop maps.
 */
export function mapRow(row: ChatRow): MappedRow | null {
  const parts: InstantParts = toInstantParts(row.createdAt, 'created_at');
  const model = resolveModel(row);
  if (model === null) {
    return null;
  }
  const chatId = nonEmpty(row.chatId);
  if (chatId === undefined) {
    throw new ChatToolMapError(
      `${describeRow(row)}: ${CHAT_MESSAGE_TABLE} column chat_id must be a non-empty string, got ${describeValue(row.chatId)}`,
    );
  }
  const rowLabel = describeRow(row);
  let input = 0;
  let output = 0;
  if (row.usage !== undefined && row.usage !== null) {
    const usage = parseUsageObject(row.usage);
    const tokens = resolveUsageTokens(usage, rowLabel);
    input = tokens.input;
    output = tokens.output;
  }
  // absent usage is the prompt-only 0/0 case; tokenMissingCount is the
  // adapter's row-level tally, so nothing is thrown or skipped here (AC-2).
  const prompt = resolvePromptCount(row, rowLabel);

  const record: MappedRow['record'] = {
    sourceId:
      nonEmpty(row.id) ?? deriveSourceId(chatId, model, { role: row.role, instantIso: parts.iso }),
    occurredAtUtc: parts.iso,
    inputTokens: input,
    outputTokens: output,
    promptCount: prompt.promptCount,
    model,
    metadata: {},
  };

  return {
    record,
    straddlesMidnight: false,
    usedPromptCountDefault: prompt.defaulted,
    instantTruncated: parts.truncated,
    instantRescaled: parts.rescaled,
  };
}
