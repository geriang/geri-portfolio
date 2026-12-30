import crypto from 'crypto';
import { RawUsageRecord } from '../types';
import { UNCATEGORISED, classify } from '../classifier';
import { toDayLocal } from '../dayLocal';
import { MODEL_FALLBACK, normaliseModel } from '../modelNormalise';
import { TaskRulesConfig } from '../taskRules';

/**
 * Pure row mapping for the Agent-tool adapter (US-17): one per-session-per-model
 * usage row plus its session metadata in, one RawUsageRecord (or a skip) out.
 * This module imports no fs and no SQLite, so the whole contract is unit-testable
 * without a database, and the adapter keeps only the source-access concern.
 *
 * Column roles and their candidate names live in the adapter; this module sees
 * them already resolved onto `UsageRow` / `SessionRow`. Content columns
 * (title, prompt, response, content, summary, note) are never resolved onto
 * these shapes at all, so prompt text cannot reach a record (BR-1, AC-2).
 *
 * Instant contract (US-24, widened by US-25): a value is resolvable when it
 * is a string with a UTC designator, or a finite number/bigint on one of two
 * magnitude paths — truncated toward zero it is >= MIN_EPOCH_MILLIS (the
 * millisecond path; `InstantParts.truncated` reports when the stored value
 * differs from the value used), or its truncated value lies in the
 * epoch-seconds band MIN_EPOCH_SECONDS … MIN_EPOCH_MILLIS (US-25: the value
 * is read as epoch seconds and the stored instant is trunc(value × 1000)
 * whole milliseconds; `InstantParts.rescaled` marks that path, and
 * `truncated` — independently — reports a sub-millisecond fraction the scale
 * lost). A value this parser cannot resolve is NOT a run failure: the adapter
 * skips the row and tallies it in a numeric signal (skip-with-signal), while
 * a wholly unusable instant column still fails closed in the adapter. Every
 * error message carries a row label, a column role and a VALUE TYPE (or a
 * string length) — never a source value (NFR-5).
 */

/** The --tool name and usage_event.tool value (aliased per the backlog header). */
export const AGENT_TOOL = 'agent-tool';

/**
 * Below this an integer instant cannot be epoch milliseconds in any realistic
 * dataset (1e11 ms is 1973), so it is almost certainly epoch seconds. Failing
 * loudly beats importing 1970 rows and reporting events_seen=0.
 */
export const MIN_EPOCH_MILLIS = 100_000_000_000;

/**
 * US-25: lower bound of the epoch-seconds band (1e9 s is 2001-09-09). A value
 * whose truncated value is >= this and < MIN_EPOCH_MILLIS is read as epoch
 * SECONDS. Below it a number is treated as garbage, which is what keeps the
 * merged anti-1970 guard alive.
 */
export const MIN_EPOCH_SECONDS = 1_000_000_000;

/** Thrown by the mapping module; names rows, column roles and value types only. */
export class AgentToolMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentToolMapError';
  }
}

/** Roles resolved from the per-session-per-model usage table. */
export type UsageField =
  | 'id'
  | 'sessionId'
  | 'model'
  | 'provider'
  | 'task'
  | 'inputTokens'
  | 'cachedInput'
  | 'reasoningInput'
  | 'outputTokens'
  | 'requestCount'
  | 'timeCreated'
  | 'timeUpdated';

/** One row of the adapter's column-list SELECT, keyed by role. */
export interface UsageRow {
  id?: unknown;
  sessionId?: unknown;
  model?: unknown;
  provider?: unknown;
  task?: unknown;
  inputTokens?: unknown;
  cachedInput?: unknown;
  reasoningInput?: unknown;
  outputTokens?: unknown;
  requestCount?: unknown;
  timeCreated?: unknown;
  timeUpdated?: unknown;
}

/** The LEFT-JOINed session row: ADR-4 classifier input only, never an event source. */
export interface SessionRow {
  directory?: unknown;
  repository?: unknown;
  source?: unknown;
  profile?: unknown;
  agent?: unknown;
  tools?: unknown;
}

export interface MappedRow {
  record: RawUsageRecord;
  /** Row's first and last activity fall on different Asia/Singapore days. */
  straddlesMidnight: boolean;
  /** prompt_count came from the default, not from a count column. */
  usedPromptCountDefault: boolean;
  /** US-24: the stored instant was truncated toward zero from a sub-millisecond fraction. */
  instantTruncated: boolean;
  /** US-25: the stored instant was scaled from the epoch-seconds band (`parts.rescaled`). */
  instantRescaled: boolean;
}

/**
 * US-24: the parse result of one instant value. `truncated` is true only when
 * the value stored differs from the value the source carried — computed as
 * `Number(raw) !== trunc`, so an accepted integral bigint reports false.
 * US-25 adds `rescaled`: true only for the epoch-seconds band, i.e. the
 * stored instant is `Math.trunc(Number(raw) * 1000)` of a value below the
 * millisecond floor. Independent of `truncated`: a band value that loses a
 * sub-millisecond fraction on the scale reports BOTH flags (D-1).
 */
export interface InstantParts {
  /** ISO-8601 UTC string, whole milliseconds. */
  iso: string;
  truncated: boolean;
  rescaled: boolean;
}

/** An ISO-8601 instant with an explicit UTC designator (Z or ±HH:MM) after a time. */
const UTC_DESIGNATOR = /\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Metadata keys the adapter may hand the classifier — a fixed allow-list. */
const METADATA_KEYS = {
  task: 'task',
  agent: 'agent',
  profile: 'profile',
  directory: 'directory',
  repository: 'repository',
  source: 'source',
  tools: 'tools',
} as const;

/** Describe a value by type (and string length) only — never echo source text (NFR-5). */
function describeValue(value: unknown): string {
  if (typeof value === 'string') {
    return `string(len ${value.length})`;
  }
  if (value === null) {
    return 'null';
  }
  return typeof value;
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * Resolve one instant value to ISO-8601 UTC parts (US-24 widened accept-set,
 * US-25 second magnitude rule — the guard chain runs in fixed order, first
 * match wins: finiteness → Math.trunc → seconds band → millisecond floor →
 * Date range).
 *   string with Z / ±HH:MM  -> { iso: value, truncated: false, rescaled: false }
 *   finite number | bigint whose Math.trunc value is an integer
 *     >= MIN_EPOCH_MILLIS and inside the Date range
 *                           -> { iso, truncated: Number(raw) !== trunc,
 *                                rescaled: false }
 *   US-25: a finite number | bigint (converted numerically first, as merged)
 *     whose truncated value satisfies MIN_EPOCH_SECONDS <= trunc <
 *     MIN_EPOCH_MILLIS (signed, so a negative value stays outside the band)
 *                           -> epoch seconds: OPERATIONS ORDER IS NORMATIVE
 *   (D-2): truncate to take the magnitude decision, then scale by 1000, then
 *   truncate the product again (scale-then-trunc). Trunc-then-scale is NOT
 *   the contract. { iso of ms, truncated: ms !== raw * 1000 (D-1: only a
 *   lost fraction counts), rescaled: true }
 *   everything else (NaN, ±Infinity, non-designator text, values below MIN
 *   after truncation, BLOB/Buffer, boolean, null/undefined, objects)
 *                           -> AgentToolMapError naming the column and TYPE
 * Truncation is Math.trunc (toward zero), applied before the magnitude and
 * Date-range checks: it never invents a later instant than the stored value.
 * The Date-range catch wraps both numeric paths; a band value's scaled
 * product stays far inside the Date range, so that guard is defensive only.
 */
export function toInstantParts(value: unknown, column: string): InstantParts {
  const raw = typeof value === 'bigint' ? Number(value) : value;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw new AgentToolMapError(
        `${column}: expected finite epoch millis, got ${describeValue(raw)}`,
      );
    }
    const trunc = Math.trunc(raw);
    if (trunc >= MIN_EPOCH_SECONDS && trunc < MIN_EPOCH_MILLIS) {
      // US-25 (D-2): epoch seconds — scale, then truncate the product again.
      const scaled = raw * 1000;
      const ms = Math.trunc(scaled);
      let iso: string;
      try {
        iso = new Date(ms).toISOString();
      } catch {
        throw new AgentToolMapError(
          `${column}: epoch millis out of range (${describeValue(raw)})`,
        );
      }
      // D-1: `truncated` keeps its one meaning across both paths — the stored
      // instant is not the value the source carried (a lost sub-millisecond
      // fraction on the scale), nothing more.
      return { iso, truncated: ms !== scaled, rescaled: true };
    }
    if (trunc < MIN_EPOCH_MILLIS) {
      throw new AgentToolMapError(
        `${column}: epoch value looks like seconds, not milliseconds (got ${describeValue(raw)}, before 1973)`,
      );
    }
    let iso: string;
    try {
      iso = new Date(trunc).toISOString();
    } catch {
      throw new AgentToolMapError(
        `${column}: epoch millis out of range (${describeValue(raw)})`,
      );
    }
    return { iso, truncated: trunc !== raw, rescaled: false };
  }
  if (typeof raw === 'string') {
    if (!UTC_DESIGNATOR.test(raw) || Number.isNaN(Date.parse(raw))) {
      throw new AgentToolMapError(
        `${column}: expected an ISO-8601 instant with a UTC designator (Z or ±HH:MM), got ${describeValue(raw)}`,
      );
    }
    return { iso: raw, truncated: false, rescaled: false };
  }
  throw new AgentToolMapError(
    `${column}: expected an ISO-8601 string or numeric epoch millis, got ${describeValue(raw)}`,
  );
}

/**
 * Facade over toInstantParts (US-17 signature kept for its other assertions and
 * for straddles()): returns the resolved ISO string.
 */
export function toInstantIso(value: unknown, column: string): string {
  return toInstantParts(value, column).iso;
}

/**
 * A natural row id is a key, not prose, so it is nameable in an error — but only
 * in its conservative key shape. Anything else is reduced to a value TYPE, the
 * way describeValue does for every other field: an error line can end up in
 * `import_run.error`, which is a stored value, so no source text of unknown
 * shape may be echoed (NFR-5).
 */
const SAFE_ROW_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** A safe row label for error text: a conservative natural id, else value types. */
export function describeRow(row: UsageRow): string {
  const id = nonEmpty(row.id);
  if (id !== undefined && SAFE_ROW_ID.test(id)) {
    return id;
  }
  return `row(session ${describeValue(nonEmpty(row.sessionId))} model ${describeValue(nonEmpty(row.model))})`;
}

/**
 * The instant the row is attributed to (US-24 parts API): its last activity
 * (`timeUpdated`), else its first activity (`timeCreated`) — PRESENCE-based,
 * with no silent fallback to the sibling when the preferred one is present but
 * unresolvable (that row's drift is the skip signal). One aggregate row belongs
 * to one instant, so it lands on exactly one Asia/Singapore day.
 */
export function resolveInstantParts(row: UsageRow): InstantParts {
  if (row.timeUpdated !== undefined && row.timeUpdated !== null) {
    return toInstantParts(row.timeUpdated, 'time_updated');
  }
  if (row.timeCreated !== undefined && row.timeCreated !== null) {
    return toInstantParts(row.timeCreated, 'time_created');
  }
  throw new AgentToolMapError(
    `${describeRow(row)}: no instant — both time_updated and time_created are absent`,
  );
}

/** Facade over resolveInstantParts, unchanged contract for resolvable rows. */
export function resolveInstant(row: UsageRow): string {
  return resolveInstantParts(row).iso;
}

/**
 * The VALUE TYPE of the row's preferred instant, for the adapter's fail-closed
 * whole-column error: names the same preferred column resolveInstantParts
 * would try, and never a source value (NFR-5).
 */
export function describeInstantValue(row: UsageRow): string {
  if (row.timeUpdated !== undefined && row.timeUpdated !== null) {
    return describeValue(row.timeUpdated);
  }
  if (row.timeCreated !== undefined && row.timeCreated !== null) {
    return describeValue(row.timeCreated);
  }
  return 'absent';
}

/**
 * One non-negative integer counter: NULL/absent -> null (the caller decides the
 * default); number or bigint >= 0 -> the value; anything else -> throw naming
 * the column and the value type.
 */
export function readNonNegativeInt(
  value: unknown,
  column: string,
  rowLabel: string,
): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  const raw = typeof value === 'bigint' ? Number(value) : value;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new AgentToolMapError(
      `${rowLabel}: ${column} must be an integer >= 0, got ${describeValue(raw)}`,
    );
  }
  return raw;
}

/**
 * Token figures for a row, straight from the two total columns: a value is used
 * as-is and NULL is 0. The cache and reasoning breakdowns are subsets of the
 * total and are NEVER added to it, so they are not consulted here at all.
 *
 * The design also describes a breakdown sum for a table with no total column,
 * but that case cannot be reached: the total column is a required role, so
 * `resolveSourceSchema` fails the run before any row is read when it is missing
 * (see the spec's Deviations note).
 */
export function resolveTokens(
  row: UsageRow,
  rowLabel: string,
): { input: number; output: number } {
  const input = readNonNegativeInt(row.inputTokens, 'input_tokens', rowLabel) ?? 0;
  const output = readNonNegativeInt(row.outputTokens, 'output_tokens', rowLabel) ?? 0;
  // The two breakdowns are type-checked so drift in them still fails loudly,
  // then deliberately dropped: they are subsets of the total, so no figure of
  // theirs may ever reach a stored token count.
  readNonNegativeInt(row.cachedInput, 'cached_input_tokens', rowLabel);
  readNonNegativeInt(row.reasoningInput, 'reasoning_input_tokens', rowLabel);
  return { input, output };
}

/**
 * prompt_count for a row: the resolved count column's value, else 1 with
 * `defaulted` set (the adapter keeps the numeric signal; see the design's
 * prompt_count decision — user-message-derived events were rejected). The
 * count column resolves through the adapter's extended candidate chain
 * (US-27), so the 1 is reserved for a table with no candidate count column
 * at all and for NULL values in the resolved one; a malformed value never
 * reaches this default — `readNonNegativeInt` fails the run on it.
 */
export function resolvePromptCount(
  row: UsageRow,
  rowLabel: string,
): { promptCount: number; defaulted: boolean } {
  const count = readNonNegativeInt(row.requestCount, 'request_count', rowLabel);
  return count === null ? { promptCount: 1, defaulted: true } : { promptCount: count, defaulted: false };
}

/**
 * The stored model name: US-23 normalisation, then a provider join for a plain
 * name that carries no '/', then the brace guard.
 *
 * Returns null when the row has no model at all — such a row is either drift or
 * a per-session roll-up and cannot be attributed to FR-8's model split, so the
 * caller skips it instead of storing a silent 'unknown'.
 */
export function resolveModel(row: UsageRow): string | null {
  if (row.model === undefined || row.model === null) {
    return null;
  }
  if (typeof row.model === 'string' && row.model.trim() === '') {
    return null;
  }
  const normalised = normaliseModel(row.model);
  let model = normalised.model;
  const provider = nonEmpty(row.provider);
  if (normalised.source === 'plain' && !model.includes('/') && provider !== undefined) {
    model = `${provider.trim()}/${model}`;
  }
  // Brace guard: AC-6 requires 0 stored values containing '{' or '}', so any
  // residue becomes the fixed fallback rather than being stored verbatim.
  if (model.includes('{') || model.includes('}')) {
    return MODEL_FALLBACK;
  }
  return model;
}

/**
 * Classifier metadata: exactly the allow-list keys whose source value is a
 * non-empty string, trimmed. `command` and `title` are never invented, and no
 * content column can appear here because the adapter never resolves one.
 */
export function toMetadata(row: UsageRow, session: SessionRow): Record<string, string> {
  const sources: Record<string, unknown> = {
    [METADATA_KEYS.task]: row.task,
    [METADATA_KEYS.agent]: session.agent,
    [METADATA_KEYS.profile]: session.profile,
    [METADATA_KEYS.directory]: session.directory,
    [METADATA_KEYS.repository]: session.repository,
    [METADATA_KEYS.source]: session.source,
    [METADATA_KEYS.tools]: session.tools,
  };
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(sources)) {
    const text = nonEmpty(value);
    if (text !== undefined) {
      metadata[key] = text.trim();
    }
  }
  return metadata;
}

/**
 * Task type for a row, ADR-4 first: the ordered rules decide. Only when no rule
 * matched may the raw task column contribute, and then only when it names a
 * configured list member — the stored string is taken from `config.taskTypes`,
 * never from the source (AC-6). Anything undeterminable stays unassigned and
 * becomes `Uncategorised` (FR-14).
 */
export function resolveTaskType(
  metadata: Record<string, string>,
  taskValue: unknown,
  config: TaskRulesConfig,
): { taskType?: string } {
  if (classify(metadata, config) !== UNCATEGORISED) {
    return {};
  }
  const raw = nonEmpty(taskValue);
  if (raw === undefined) {
    return {};
  }
  const needle = raw.trim().toLowerCase();
  const member = config.taskTypes.find((type) => type.trim().toLowerCase() === needle);
  return member === undefined ? {} : { taskType: member };
}

/**
 * The two extra basis columns of a usage row, by ROLE, carrying raw SQLite
 * values (US-26). `billing` is the resolved billing-like column (the `provider`
 * role), `task` the resolved task-like column (the `task` role). Physical name
 * resolution stays in the adapter's resolveSourceSchema, so an unresolved role
 * simply arrives as undefined.
 */
export interface GrainExtra {
  billing?: unknown;
  task?: unknown;
}

/**
 * Canonical form of one derived-id basis value, or null when the value cannot
 * participate (US-26 decision D-G2/D-G3 — AC-1's fate rule for a NULL or
 * otherwise unusable basis value: the column is EXCLUDED from this row's basis
 * and the row is still imported, never skipped).
 *
 * Usable means a string whose trimmed content is non-empty; the returned
 * segment is trimmed and lower-cased, so whitespace and case drift keep the
 * same id. NON-strings (number, bigint, BLOB/Buffer, boolean, object, null,
 * undefined) are deliberately NOT coerced with String(): hash input must not
 * depend on a value's accidental formatting (a bigint 7, a number 7 and the
 * text '7' would otherwise all hash to '7'), and BLOB bytes may never reach a
 * hash input at all.
 */
export function deriveGrainSegment(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  return trimmed.toLowerCase();
}

/**
 * Derive a source id for a row without a natural one: "derived:" plus the first
 * 32 hex chars of sha256 over the widened basis (US-26 decision D-G2/D-G3), in
 * FIXED ORDER:
 *   parts = ['agent-tool', sessionId, model]
 *   b = deriveGrainSegment(extra?.billing); b !== null -> parts.push('b=' + b)
 *   t = deriveGrainSegment(extra?.task);    t !== null -> parts.push('t=' + t)
 *
 * The fixed 'b='/'t=' labels keep a billing value and a task value that LOOK
 * alike apart, and a row with no usable segment hashes the exact 3-part string
 * `agent-tool|sessionId|model` — byte-identical to the ids the US-17/24/25
 * contract produces (the AC-6 compatibility pin).
 *
 * The basis deliberately excludes tokens, counters and instants so a session
 * whose aggregate grows between daily runs keeps the SAME id and updates in
 * place (FR-17, NFR-7) instead of adding a second row.
 *
 * REMAINING-COLLISION RULE (US-26, superseding the ADR-3 last-read-wins merge
 * limit): two rows that still share the FULL basis are combined by `foldMapped`
 * — tokens summed, no row's tokens lost — and tallied in the adapter's
 * `foldedRowCount`. The fixture pins this with session `ses_dup`.
 */
export function deriveSourceId(
  sessionId: string,
  model: string,
  extra?: GrainExtra,
): string {
  const parts = [AGENT_TOOL, sessionId, model];
  const billing = deriveGrainSegment(extra?.billing);
  if (billing !== null) {
    parts.push(`b=${billing}`);
  }
  const task = deriveGrainSegment(extra?.task);
  if (task !== null) {
    parts.push(`t=${task}`);
  }
  const hex = crypto
    .createHash('sha256')
    .update(parts.join('|'), 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `derived:${hex}`;
}

/**
 * The aggregation fold (US-26 decision D-G4): combine a row into another row
 * that shares its FULL derived basis, so no row's tokens are ever lost again —
 * this supersedes the merged "last row read wins" merge limit.
 *
 * Returns a NEW MappedRow built from a NEW record; neither input (nor either
 * input's record) is mutated.
 *   record.sourceId     identical — throws AgentToolMapError, whose message
 *                                 names NO values, when they differ (defensive:
 *                                 the adapter's collision branch is the single
 *                                 call site, so a future second one cannot
 *                                 silently cross-fold two distinct events)
 *   record.model        identical; the target's is kept
 *   record.inputTokens  the two input figures SUMMED
 *   record.outputTokens the two output figures SUMMED
 *   record.occurredAtUtc the LATER instant, compared through Date.parse so the
 *                                 result is order-independent and safe on
 *                                 mixed-offset ISO text
 *   record.promptCount  the two prompt figures SUMMED, like the tokens
 *                                 (US-27's prompt counting: a NULL-count row
 *                                 contributes its documented 1, so the prompts
 *                                 measure requests, not yielded rows)
 *   record.metadata     the incoming row's (last row read)
 *   record.taskType     the incoming row's preset when set, else the target's
 *   straddlesMidnight, instantTruncated, instantRescaled,
 *   usedPromptCountDefault            logical OR across the two rows
 *
 * `target` is the row already stored and `incoming` the row just read, so
 * "incoming wins" is exactly "last row read wins" (the SELECT is
 * `ORDER BY u.rowid ASC`, which makes the fold deterministic).
 */
export function foldMapped(target: MappedRow, incoming: MappedRow): MappedRow {
  if (target.record.sourceId !== incoming.record.sourceId) {
    // The message names no values (NFR-5): it can reach a stored error line.
    throw new AgentToolMapError(
      'foldMapped: the two rows do not share a derived source id',
    );
  }
  const record: RawUsageRecord = {
    sourceId: target.record.sourceId,
    occurredAtUtc:
      Date.parse(incoming.record.occurredAtUtc) > Date.parse(target.record.occurredAtUtc)
        ? incoming.record.occurredAtUtc
        : target.record.occurredAtUtc,
    inputTokens: target.record.inputTokens + incoming.record.inputTokens,
    outputTokens: target.record.outputTokens + incoming.record.outputTokens,
    // US-27: prompt counting rides the same fold as the tokens — the settled
    // grain folds several source rows into one event, so its prompt_count is
    // the SUM of their count-column values (a NULL-count row contributes its
    // documented 1), not the last row read's.
    promptCount: target.record.promptCount + incoming.record.promptCount,
    model: target.record.model,
    metadata: incoming.record.metadata,
  };
  // Honoured by toUsageEvent only after it re-checks membership in
  // config.taskTypes, so nothing outside the configured list can be stored.
  const taskType = incoming.record.taskType ?? target.record.taskType;
  if (taskType !== undefined) {
    record.taskType = taskType;
  }

  return {
    record,
    straddlesMidnight: target.straddlesMidnight || incoming.straddlesMidnight,
    usedPromptCountDefault: target.usedPromptCountDefault || incoming.usedPromptCountDefault,
    instantTruncated: target.instantTruncated || incoming.instantTruncated,
    instantRescaled: target.instantRescaled || incoming.instantRescaled,
  };
}

/** Whether first and last activity fall on different local days (informational). */
function straddles(row: UsageRow, timeZone: string): boolean {
  if (row.timeUpdated === undefined || row.timeUpdated === null) {
    return false;
  }
  if (row.timeCreated === undefined || row.timeCreated === null) {
    return false;
  }
  try {
    const first = toDayLocal(toInstantIso(row.timeCreated, 'time_created'), timeZone);
    const last = toDayLocal(toInstantIso(row.timeUpdated, 'time_updated'), timeZone);
    return first !== last;
  } catch {
    // An unused-but-malformed sibling timestamp is not this row's instant; the
    // signal stays false rather than failing a run over an informational count.
    return false;
  }
}

/**
 * Map one usage row (plus its session metadata) to a RawUsageRecord, or return
 * null when the row carries no usable model and must be skipped.
 */
export function mapRow(
  row: UsageRow,
  session: SessionRow,
  config: TaskRulesConfig,
): MappedRow | null {
  const parts = resolveInstantParts(row);
  const occurredAtUtc = parts.iso;
  const model = resolveModel(row);
  if (model === null) {
    return null;
  }
  const sessionId = nonEmpty(row.sessionId);
  if (sessionId === undefined) {
    throw new AgentToolMapError(
      `${describeRow(row)}: session_id must be a non-empty string, got ${describeValue(row.sessionId)}`,
    );
  }
  const rowLabel = describeRow(row);
  const tokens = resolveTokens(row, rowLabel);
  const prompt = resolvePromptCount(row, rowLabel);
  const metadata = toMetadata(row, session);
  const preset = resolveTaskType(metadata, row.task, config);

  const record: RawUsageRecord = {
    sourceId: nonEmpty(row.id) ?? deriveSourceId(sessionId, model, { billing: row.provider, task: row.task }),
    occurredAtUtc,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    promptCount: prompt.promptCount,
    model,
    metadata,
  };
  // Honoured by toUsageEvent only after it re-checks membership in
  // config.taskTypes, so nothing outside the configured list can be stored.
  if (preset.taskType !== undefined) {
    record.taskType = preset.taskType;
  }

  return {
    record,
    straddlesMidnight: straddles(row, config.timezone),
    usedPromptCountDefault: prompt.defaulted,
    instantTruncated: parts.truncated,
    instantRescaled: parts.rescaled,
  };
}
