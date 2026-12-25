/**
 * US-6 deterministic 12-month activity payload (jest + Playwright single
 * payload source — design §Modules). Every value below is generated from a
 * seeded LCG: no Math.random, no wall clock, no real names, hostnames,
 * accounts or prompt/response text anywhere (NFR-5 posture mirrors
 * backend/tests/fixtures/activitySeed.ts).
 *
 * Vocabulary is the approved US-4 fixture set only:
 *   tools  — fixture-tool-a | fixture-tool-b
 *   models — example-provider/example-model-a | fixture-model-a | unknown
 *   tasks  — Coding/implementation | Debugging/fixing | Uncategorised
 * Marker bait uses the approved `MK-activity-*` shapes.
 */
import type { ActivityGroupRow, ActivityPayload } from '../activityTypes';

/** Default-range `to` (= metadata.asOfDate) the fixture is anchored at. */
export const FIXTURE_TO_DAY = '2026-11-27';
/** addMonths(FIXTURE_TO_DAY, -12): the US-4 default-range `from`. */
export const FIXTURE_FROM_DAY = '2025-11-27';
/** metadata.timeZone per the US-4 contract (BR-4 authority). */
export const FIXTURE_TIME_ZONE = 'Asia/Singapore';
/** import_run finished_at instant mirroring the US-4 seed (late UTC day). */
export const FIXTURE_LAST_UPDATED = '2026-11-27T15:30:00.000Z';

export const FIXTURE_TOOLS = ['fixture-tool-a', 'fixture-tool-b'] as const;
export const FIXTURE_MODELS = [
  'example-provider/example-model-a',
  'fixture-model-a',
  'unknown',
] as const;
export const FIXTURE_TASK_TYPES = [
  'Coding/implementation',
  'Debugging/fixing',
  'Uncategorised',
] as const;

/** Inclusive served-range length: 2025-11-27 → 2026-11-27. */
export const FIXTURE_RANGE_DAYS = 366;
/** Recent days that carry rows; the remaining 106 older days stay empty. */
export const FIXTURE_ACTIVE_DAYS = 260;

const DAY_MS = 24 * 60 * 60 * 1000;
const TO_DAY_UTC_MS = Date.parse(`${FIXTURE_TO_DAY}T00:00:00Z`);

/** Day index 0 = FIXTURE_TO_DAY, one calendar day back per step (UTC maths). */
function dayForIndex(i: number): string {
  return new Date(TO_DAY_UTC_MS - i * DAY_MS).toISOString().slice(0, 10);
}

/** Seeded LCG (numerical recipes constants): deterministic, re-seeded per build. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1103515245 * state + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/**
 * Day totals form an arithmetic ladder (100 + 7k for ladder step k, oldest
 * active day first) with deliberate duplicate totals: ladder steps 40/41 and
 * 200/201 share a value, so the AC-4 "same bucket ⇒ same colour" tests have
 * real ties to compare.
 */
function ladderTotal(k: number): number {
  if (k === 41) {
    return 100 + 7 * 40;
  }
  if (k === 201) {
    return 100 + 7 * 200;
  }
  return 100 + 7 * k;
}

function sortedDistinct(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function buildFixture(): { payload: ActivityPayload; dayTotals: Map<string, number> } {
  const rand = createRandom(0x2cf65079);
  const rows: ActivityGroupRow[] = [];
  const dayTotals = new Map<string, number>();

  // k counts the ladder from the OLDEST active day (k = 0) to the newest.
  for (let k = 0; k < FIXTURE_ACTIVE_DAYS; k += 1) {
    const age = FIXTURE_ACTIVE_DAYS - 1 - k;
    const dayLocal = dayForIndex(age);
    const total = ladderTotal(k);
    const rowCount = (age % 2) + 1; // 1–2 grouped rows per active day
    let assigned = 0;
    for (let j = 0; j < rowCount; j += 1) {
      const part = j === rowCount - 1 ? total - assigned : Math.floor(total / rowCount);
      assigned += part;
      const inputTokens = Math.floor(part * 0.6);
      rows.push({
        day_local: dayLocal,
        tool: FIXTURE_TOOLS[j % 2],
        model: FIXTURE_MODELS[(k + j) % 3],
        task_type: FIXTURE_TASK_TYPES[(2 * k + j) % 3],
        input_tokens: inputTokens,
        output_tokens: part - inputTokens,
        prompt_count: 1 + Math.floor(rand() * 4),
      });
    }
    dayTotals.set(dayLocal, total);
  }

  const payload: ActivityPayload = {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: FIXTURE_TO_DAY,
      lastUpdated: FIXTURE_LAST_UPDATED,
      from: FIXTURE_FROM_DAY,
      to: FIXTURE_TO_DAY,
      taskTypes: sortedDistinct(rows.map(r => r.task_type)),
      models: sortedDistinct(rows.map(r => r.model)),
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
  return { payload, dayTotals };
}

const BUILT = buildFixture();

/** The frozen-shape 12-month payload (metadata + grouped rows). */
export function fixturePayload(): ActivityPayload {
  return JSON.parse(JSON.stringify(BUILT.payload)) as ActivityPayload;
}

/** day_local → summed (input+output) tokens, for the active days only. */
export function fixtureDayTotals(): Map<string, number> {
  return new Map(BUILT.dayTotals);
}

/**
 * Known days for each non-zero heat bucket, used by the AC-4 unit test to
 * map a fixture total through the quartile contract and onto the exact
 * `color.heat.level*` token value.
 */
export const FIXTURE_BUCKET_DAYS: {
  level1: string;
  level2: string;
  level3: string;
  level4: string;
} = computeBucketDays(BUILT.dayTotals);

function computeBucketDays(dayTotals: Map<string, number>): typeof FIXTURE_BUCKET_DAYS {
  const sorted = [...dayTotals.values()].sort((a, b) => a - b);
  const at = (fraction: number) => sorted[Math.floor((sorted.length - 1) * fraction)];
  const dayWithTotal = (total: number): string => {
    for (const [day, value] of dayTotals) {
      if (value === total) {
        return day;
      }
    }
    throw new Error(`fixture ladder lost total ${total}`);
  };
  return {
    level1: dayWithTotal(sorted[0]),
    level2: dayWithTotal(at(0.5)),
    level3: dayWithTotal(at(0.75)),
    level4: dayWithTotal(sorted[sorted.length - 1]),
  };
}

/** Approved bait marker shape (mirrors SEED_MARKER from the US-4 seed). */
export const FIXTURE_MARKER = 'MK-activity-content-7c41d9e3';

/**
 * Payload carrying `MK-…` bait in every free-text field, an unknown top-level
 * key, an unknown metadata key, an unknown row key and one malformed
 * `day_local`. The allow-list parser must reject it outright (unknown keys),
 * so nothing it contains may ever reach the DOM (AC-6).
 */
export function markerFixture(): ActivityPayload {
  const base = buildFixture().payload;
  const rows = base.rows.map((row, i) => ({
    ...row,
    tool: `${row.tool}-${FIXTURE_MARKER}-${i}`,
    model: `${row.model}-${FIXTURE_MARKER}-${i}`,
    task_type: `${row.task_type}-${FIXTURE_MARKER}-${i}`,
    unexpected_row_key: `${FIXTURE_MARKER}-row-${i}`,
    ...(i === 0 ? { day_local: `${FIXTURE_MARKER}-not-a-date` } : {}),
  }));
  return {
    ...base,
    rows,
    metadata: {
      ...base.metadata,
      timeZone: `${base.metadata.timeZone} ${FIXTURE_MARKER}-tz`,
      unexpected_metadata_key: `${FIXTURE_MARKER}-meta`,
    },
    unexpected_top_level_key: `${FIXTURE_MARKER}-top`,
  } as unknown as ActivityPayload;
}

/* ------------------------------------------------------------------ *
 * US-7 seams (design §Modules): derived detail/gap days and a
 * PARSEABLE marker payload. All deterministic — derived at module
 * init from the seeded rows, no Math.random, no wall clock.
 * ------------------------------------------------------------------ */

/** Window (in days back from FIXTURE_TO_DAY) the detail day is picked in. */
const DETAIL_WINDOW_DAYS = 45;

/** day_local → its rows, in payload order (the seeded build order). */
function rowsByDay(): Map<string, ActivityGroupRow[]> {
  const index = new Map<string, ActivityGroupRow[]>();
  for (const row of BUILT.payload.rows) {
    const bucket = index.get(row.day_local);
    if (bucket === undefined) {
      index.set(row.day_local, [row]);
    } else {
      bucket.push(row);
    }
  }
  return index;
}

/**
 * A recent day rich enough to exercise every displayed field (task 4
 * contract: ≥ 2 rows, ≥ 2 and ≤ 4 distinct models, ≥ 1 and ≤ 4 distinct
 * task types) inside the last 45 active days. Derived at module init from
 * the generated rows — the first match in payload build order (oldest
 * first) — so hover/pin/panel tests have real multi-row sums to check.
 * Throws if the seed ever stops producing such a day (loud, not silent).
 */
export const FIXTURE_DETAIL_DAY: string = (() => {
  const index = rowsByDay();
  const newestAllowed = dayForIndex(DETAIL_WINDOW_DAYS - 1);
  for (const [day, dayRows] of index) {
    if (day < newestAllowed) {
      continue; // older than the recent-45 window
    }
    const models = new Set(dayRows.map(r => r.model));
    const taskTypes = new Set(dayRows.map(r => r.task_type));
    if (dayRows.length >= 2 && models.size >= 2 && models.size <= 4 && taskTypes.size >= 1 && taskTypes.size <= 4) {
      return day;
    }
  }
  throw new Error(`fixture lost its detail day: no day in the last ${DETAIL_WINDOW_DAYS} days matches the US-7 shape`);
})();

/**
 * A day inside the served range with zero payload rows (AC-4 gap day),
 * derived by walking back from the inactive tail. Throws if the seed ever
 * fills it.
 */
export const FIXTURE_GAP_DAY: string = (() => {
  const index = rowsByDay();
  for (let age = FIXTURE_ACTIVE_DAYS; age < FIXTURE_RANGE_DAYS; age += 1) {
    const day = dayForIndex(age);
    if (!index.has(day)) {
      return day;
    }
  }
  throw new Error('fixture lost its gap day: every day in range carries rows');
})();

/**
 * A fully PARSEABLE payload (all allow-listed keys, valid dates, echoed
 * metadata) carrying `MK-…` bait only in fields US-7 never displays:
 * row `tool` values and `metadata.tools` entries — never in
 * `model`/`task_type`/`day_local`/totals (design OQ-D7.3: those are
 * AC-1's displayed values, so baiting them would pit AC-1 against AC-6).
 * The marker scan asserts none of it reaches the tooltip/panel DOM.
 */
export function markerDayFixture(): ActivityPayload {
  const base = fixturePayload();
  return {
    metadata: {
      ...base.metadata,
      tools: base.metadata.tools.map((tool, i) => `${tool}-${FIXTURE_MARKER}-meta-${i}`),
    },
    rows: base.rows.map((row, i) => ({
      ...row,
      tool: `${row.tool}-${FIXTURE_MARKER}-${i}`,
    })),
  };
}

/* ------------------------------------------------------------------ *
 * US-8 seams: hand-designed streak-pattern payloads and the empty-rows
 * payload (AC-2/AC-4). Same rules as above — deterministic seeded LCG,
 * approved vocabulary only, fully parseable by parseActivityPayload.
 * ------------------------------------------------------------------ */

/** Explicit bounds for a streak-pattern payload (never wall clock). */
export interface StreakFixtureBounds {
  readonly from: string;
  readonly to: string;
  /** Served metadata.asOfDate (null allowed, like the US-4 contract). */
  readonly asOfDate: string | null;
}

/**
 * A minimal payload whose rows mark EXACTLY `usedDays` as used: every used
 * day gets 1–2 rows with positive prompt_count, every other day carries no
 * rows (the grid fills them empty). Values come from a fixed-seed LCG over
 * the approved vocabulary — same (name, usedDays, bounds) always serialize
 * byte-identically, so the tests can pin the pattern across loads.
 * `name` only labels the pattern (it seeds nothing); bounds land verbatim
 * in metadata so the payload names its own served period and asOfDate.
 */
export function streakPatternFixture(
  name: string,
  usedDays: readonly string[],
  bounds: StreakFixtureBounds,
): ActivityPayload {
  const rand = createRandom(0x5b1e11 + usedDays.length);
  const rows: ActivityGroupRow[] = [];
  usedDays.forEach((day, i) => {
    const rowCount = (i % 2) + 1;
    for (let j = 0; j < rowCount; j += 1) {
      rows.push({
        day_local: day,
        tool: FIXTURE_TOOLS[j % 2],
        model: FIXTURE_MODELS[(i + j) % 3],
        task_type: FIXTURE_TASK_TYPES[(2 * i + j) % 3],
        input_tokens: 60 + ((i * 13 + j * 7) % 90),
        output_tokens: 40 + ((i * 11 + j * 5) % 60),
        prompt_count: 1 + Math.floor(rand() * 4),
      });
    }
  });
  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: bounds.asOfDate,
      lastUpdated: FIXTURE_LAST_UPDATED,
      from: bounds.from,
      to: bounds.to,
      taskTypes: sortedDistinct(rows.map(r => r.task_type)),
      models: sortedDistinct(rows.map(r => r.model)),
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
}

/** The `streakPatternFixture` patterns the US-8 suites share (AC-2 table). */
export const STREAK_PATTERNS: ReadonlyArray<{
  readonly name: string;
  readonly usedDays: readonly string[];
  readonly bounds: StreakFixtureBounds;
  readonly current: number;
  readonly longest: number;
}> = (() => {
  const march = { from: '2026-03-01', to: '2026-03-31' };
  const days = (from: string, to: string): string[] => {
    const out: string[] = [];
    for (
      let t = Date.parse(`${from}T00:00:00Z`);
      t <= Date.parse(`${to}T00:00:00Z`);
      t += DAY_MS
    ) {
      out.push(new Date(t).toISOString().slice(0, 10));
    }
    return out;
  };
  return [
    {
      name: 'all-populated',
      usedDays: days(march.from, march.to),
      bounds: { ...march, asOfDate: march.to },
      current: 31,
      longest: 31,
    },
    {
      name: 'gap-terminated',
      usedDays: days(march.from, '2026-03-25'),
      bounds: { ...march, asOfDate: march.to },
      current: 25,
      longest: 25,
    },
    {
      name: 'mid-range-gap',
      usedDays: [...days(march.from, '2026-03-10'), ...days('2026-03-13', '2026-03-20')],
      bounds: { ...march, asOfDate: march.to },
      current: 8,
      longest: 10,
    },
    {
      name: 'no-usage',
      usedDays: [],
      bounds: { ...march, asOfDate: march.to },
      current: 0,
      longest: 0,
    },
  ];
})();

/**
 * A valid payload with `rows: []` over the standard 12-month fixture range
 * (AC-4): metadata echo stays valid, the derived filter lists are empty
 * because no rows carry values. The totals block must answer with full
 * zeros, never blank/NaN/hidden.
 */
export function emptyRowsFixture(): ActivityPayload {
  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: FIXTURE_TO_DAY,
      lastUpdated: FIXTURE_LAST_UPDATED,
      from: FIXTURE_FROM_DAY,
      to: FIXTURE_TO_DAY,
      taskTypes: [],
      models: [],
      tools: [],
    },
    rows: [],
  };
}
