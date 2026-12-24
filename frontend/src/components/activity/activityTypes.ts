/**
 * US-6 frozen US-4 response shape + allow-list parser (design §Modules).
 * The only payload entry point: anything outside the US-4 key allow-lists or
 * value types parses to `null`, so the section keeps its placeholder instead
 * of ever rendering untrusted content (NFR-4 posture, AC-6).
 *
 * Mirrors `ACTIVITY_*_KEYS` in backend/src/activity/activityService.ts
 * (values duplicated deliberately: the frontend never imports backend code).
 */

export interface ActivityGroupRow {
  day_local: string;
  tool: string;
  model: string;
  task_type: string;
  input_tokens: number;
  output_tokens: number;
  prompt_count: number;
}

export interface ActivityMetadata {
  timeZone: string;
  asOfDate: string | null;
  lastUpdated: string | null;
  from: string | null;
  to: string | null;
  taskTypes: string[];
  models: string[];
  tools: string[];
}

export interface ActivityPayload {
  metadata: ActivityMetadata;
  rows: ActivityGroupRow[];
}

/** AC-6 allow-list: nothing outside these keys is ever accepted. */
export const ACTIVITY_TOP_LEVEL_KEYS: readonly string[] = Object.freeze(['metadata', 'rows']);
export const ACTIVITY_METADATA_KEYS: readonly string[] = Object.freeze([
  'timeZone',
  'asOfDate',
  'lastUpdated',
  'from',
  'to',
  'taskTypes',
  'models',
  'tools',
]);
export const ACTIVITY_ROW_KEYS: readonly string[] = Object.freeze([
  'day_local',
  'tool',
  'model',
  'task_type',
  'input_tokens',
  'output_tokens',
  'prompt_count',
]);

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Local strict YYYY-MM-DD check (Date.UTC round-trip) so this module stays
 * import-free like its backend mirror; grid code re-validates via dayGrid.
 */
function isYmdShape(value: unknown): value is string {
  if (typeof value !== 'string' || !YMD_PATTERN.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const instant = new Date(Date.UTC(year, month - 1, day));
  return (
    instant.getUTCFullYear() === year &&
    instant.getUTCMonth() === month - 1 &&
    instant.getUTCDate() === day
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Own enumerable keys are exactly the allow-list (extra or missing → false). */
function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isTokenCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function parseRow(value: unknown): ActivityGroupRow | null {
  if (!isPlainObject(value) || !hasExactKeys(value, ACTIVITY_ROW_KEYS)) {
    return null;
  }
  const { day_local: dayLocal, tool, model, task_type: taskType, input_tokens: inputTokens, output_tokens: outputTokens, prompt_count: promptCount } = value;
  if (
    typeof dayLocal !== 'string' ||
    typeof tool !== 'string' ||
    typeof model !== 'string' ||
    typeof taskType !== 'string' ||
    !isTokenCount(inputTokens) ||
    !isTokenCount(outputTokens) ||
    !isTokenCount(promptCount)
  ) {
    return null;
  }
  // day_local format is NOT enforced here: buildDayCells drops rows whose
  // day_local fails isValidYmd, so one malformed row never rejects the whole
  // payload (design Error-handling table: "row dropped… other rows render").
  return {
    day_local: dayLocal,
    tool,
    model,
    task_type: taskType,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    prompt_count: promptCount,
  };
}

/**
 * Null-Object validation: returns a freshly built, fully trusted payload or
 * `null`. Unknown keys at ANY level, wrong types, a half-null `from`/`to`
 * pair or an inverted range reject the whole payload (the section then keeps
 * its placeholder silently — US-11 owns the failure notice).
 */
export function parseActivityPayload(input: unknown): ActivityPayload | null {
  if (!isPlainObject(input) || !hasExactKeys(input, ACTIVITY_TOP_LEVEL_KEYS)) {
    return null;
  }
  const { metadata, rows } = input;
  if (!isPlainObject(metadata) || !hasExactKeys(metadata, ACTIVITY_METADATA_KEYS)) {
    return null;
  }
  const {
    timeZone,
    asOfDate,
    lastUpdated,
    from,
    to,
    taskTypes,
    models,
    tools,
  } = metadata;
  if (typeof timeZone !== 'string' || !isNullableString(asOfDate) || !isNullableString(lastUpdated)) {
    return null;
  }
  if ((from === null) !== (to === null)) {
    return null;
  }
  if (from !== null) {
    if (!isYmdShape(from) || !isYmdShape(to)) {
      return null;
    }
    if ((from as string) > (to as string)) {
      return null;
    }
  }
  if (!isStringArray(taskTypes) || !isStringArray(models) || !isStringArray(tools)) {
    return null;
  }
  if (!Array.isArray(rows)) {
    return null;
  }
  const parsedRows: ActivityGroupRow[] = [];
  for (const row of rows) {
    const parsed = parseRow(row);
    if (parsed === null) {
      return null;
    }
    parsedRows.push(parsed);
  }
  return {
    metadata: {
      timeZone,
      asOfDate,
      lastUpdated,
      from: from === null ? null : (from as string),
      to: to === null ? null : (to as string),
      taskTypes,
      models,
      tools,
    },
    rows: parsedRows,
  };
}
