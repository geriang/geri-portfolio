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

/* ------------------------------------------------------------------ *
 * US-9 seams (design §Fixtures): the 9-model × 3-task-type splits
 * payload. All deterministic — a greedy two-way fill over fixed orders,
 * the shared LCG never touched here, no wall clock, no Math.random.
 * ------------------------------------------------------------------ */

/**
 * The nine model names (BR-5/US-23 `provider/id` forms). Case and
 * punctuation vary deliberately: a lowercase `model-g` and a name that
 * itself contains `{`/`}` (the design OQ-D1 render-as-text case — React
 * escapes it, no `dangerouslySetInnerHTML`). No `MK-` text anywhere:
 * marker bait lives only in the never-displayed tool fields below.
 */
export const SPLITS_MODELS = [
  'example/Model-A',
  'example/Model-B',
  'example/Model-C',
  'example/Model-D',
  'example/Model-E',
  'example/Model-F',
  'example/model-g',
  'example/Model-H',
  'example/Model-{I}',
] as const;

/** The three BR-6 task types from the approved fixture vocabulary. */
export const SPLITS_TASK_TYPES = [
  'Coding/implementation',
  'Debugging/fixing',
  'Uncategorised',
] as const;

/** Metadata-side decoy: present in metadata.models, in NO row (UI-3). */
export const SPLITS_METADATA_DECOY = 'example/Model-Z';

/**
 * AC-4 grouping-authority instant: 18:30 UTC on 26 Nov is 02:30 on 27 Nov
 * in Asia/Singapore (UTC date ≠ SGT calendar date). Any code deriving days
 * from this instant (a `new Date(string)` misread) would misdate figures
 * keyed off the `day_local` strings (US-8 assumption pattern).
 */
export const SPLITS_LAST_UPDATED = '2026-11-26T18:30:00.000Z';

/** UX screen fixture tables (all largest-remainder-consistent to 100). */
const SPLITS_MODEL_TOKENS = [12410, 8600, 4000, 2300, 1400, 1100, 900, 700, 500];
const SPLITS_MODEL_PROMPTS = [620, 420, 260, 230, 200, 120, 90, 70, 40];
const SPLITS_TASK_TOKENS = [17200, 8000, 6710];
const SPLITS_TASK_PROMPTS = [900, 640, 510];

/** Greedy two-way fill row: consume each row marginal against the columns. */
function greedyMatrix(rowMarginals: readonly number[], columnMarginals: readonly number[]): number[][] {
  const remaining = [...columnMarginals];
  return rowMarginals.map(marginal => {
    const cells = remaining.map(() => 0);
    let left = marginal;
    for (let j = 0; j < remaining.length && left > 0; j += 1) {
      const part = Math.min(left, remaining[j]);
      cells[j] = part;
      remaining[j] -= part;
      left -= part;
    }
    if (left !== 0) {
      throw new Error(`splits fixture fill lost ${left}`);
    }
    return cells;
  });
}

/** Split `total` into `parts` integers (leading part carries the remainder). */
function splitIntoParts(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, k) => (k === 0 ? total - base * (parts - 1) : base));
}

function buildSplitsFixture(): ActivityPayload {
  const tokenMatrix = greedyMatrix(SPLITS_MODEL_TOKENS, SPLITS_TASK_TOKENS);
  const promptMatrix = greedyMatrix(SPLITS_MODEL_PROMPTS, SPLITS_TASK_PROMPTS);
  const rows: ActivityGroupRow[] = [];
  let cell = 0;
  for (let i = 0; i < SPLITS_MODELS.length; i += 1) {
    for (let j = 0; j < SPLITS_TASK_TYPES.length; j += 1) {
      const tokens = tokenMatrix[i][j];
      const prompts = promptMatrix[i][j];
      if (tokens === 0 && prompts === 0) {
        continue;
      }
      const parts = 1 + (cell % 3);
      cell += 1;
      const tokenParts = splitIntoParts(tokens, parts);
      const promptParts = splitIntoParts(prompts, parts);
      for (let k = 0; k < parts; k += 1) {
        // Fixed spread across the last ~45 days of the served range
        // (ages 1..44): cell- and part-dependent so day totals under
        // BOTH measures spread over the quartile levels (asserted
        // test-side by recomputing quartiles from these rows).
        const age = 1 + ((cell * 5 + k * 13 + i * 3 + j * 7) % 44);
        const day = dayForIndex(age);
        const part = tokenParts[k];
        const inputTokens = Math.floor(part * 0.6);
        rows.push({
          day_local: day,
          // Approved marker bait shape, planted only in the field neither
          // split ever displays (the tool row is US-20): the AC-6/UI-6 DOM
          // scan must find none of it in both measures.
          tool: `${FIXTURE_TOOLS[(cell + k) % 2]}-${FIXTURE_MARKER}-${cell}-${k}`,
          model: SPLITS_MODELS[i],
          task_type: SPLITS_TASK_TYPES[j],
          input_tokens: inputTokens,
          output_tokens: part - inputTokens,
          prompt_count: promptParts[k],
        });
      }
    }
  }

  // Loud self-check (FIXTURE_DETAIL_DAY precedent): the fill must honour
  // all four UX-table marginals exactly, in both directions.
  const sum = (pick: (row: ActivityGroupRow) => number, key: 'model' | 'task_type', want: readonly number[]): void => {
    const totals = new Map<string, number>();
    for (const row of rows) {
      totals.set(row[key], (totals.get(row[key]) ?? 0) + pick(row));
    }
    const names = key === 'model' ? SPLITS_MODELS : SPLITS_TASK_TYPES;
    names.forEach((name, index) => {
      if ((totals.get(name) ?? 0) !== want[index]) {
        throw new Error(`splits fixture lost the ${key} marginal for ${name}: ${String(totals.get(name))} ≠ ${want[index]}`);
      }
    });
  };
  const tokensOf = (row: ActivityGroupRow): number => row.input_tokens + row.output_tokens;
  sum(tokensOf, 'model', SPLITS_MODEL_TOKENS);
  sum(row => row.prompt_count, 'model', SPLITS_MODEL_PROMPTS);
  sum(tokensOf, 'task_type', SPLITS_TASK_TOKENS);
  sum(row => row.prompt_count, 'task_type', SPLITS_TASK_PROMPTS);

  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: FIXTURE_TO_DAY,
      lastUpdated: SPLITS_LAST_UPDATED,
      from: FIXTURE_FROM_DAY,
      to: FIXTURE_TO_DAY,
      taskTypes: [...SPLITS_TASK_TYPES],
      // metadata ∩ rows enumeration: the decoy must never appear (UI-3).
      models: [...SPLITS_MODELS, SPLITS_METADATA_DECOY],
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
}

const SPLITS_BUILT = buildSplitsFixture();

/**
 * AC-3/UI-2/UI-3/UI-7 payload: exactly the UX screen's nine-value model set
 * and three task-type sets per measure — tokens/models
 * 12,410 · 8,600 · 4,000 · 2,300 · 1,400 · 1,100 · 900 · 700 · 500
 * (Σ 31,910; shares 39/27/13/7/4/3/3/2/2); prompts/models
 * 620 · 420 · 260 · 230 · 200 · 120 · 90 · 70 · 40
 * (Σ 2,050; shares 30/21/13/11/10/6/4/3/2); tokens/tasks
 * 17,200 · 8,000 · 6,710 (54/25/21); prompts/tasks 900 · 640 · 510
 * (44/31/25). Same values serialize byte-identically across loads.
 */
export function splitsFixture(): ActivityPayload {
  return JSON.parse(JSON.stringify(SPLITS_BUILT)) as ActivityPayload;
}

/* ------------------------------------------------------------------ *
 * US-11 seams (design §Data model / spec task 13): the stale cached copy
 * for the AC-6 offline-date case and the young-installation payload for
 * the UI-8 early-data threshold pair. Same rules as everything above —
 * deterministic, synthetic approved vocabulary only, fully parseable.
 * ------------------------------------------------------------------ */

/**
 * The 12-month fixture with `asOfDate` and `lastUpdated` moved to the
 * fixture range's end minus one DAY (owner's AC-6 case: a cached payload
 * "from a previous day"). The notice must quote THAT date, never today.
 * The served from/to stay the fixture's (a copy fetched yesterday covers
 * yesterday's rolling window).
 */
export function stalePayloadFixture(): ActivityPayload {
  const payload = fixturePayload();
  const staleDay = dayForIndex(1); // FIXTURE_TO_DAY − 1 day
  return {
    ...payload,
    metadata: {
      ...payload.metadata,
      asOfDate: staleDay,
      lastUpdated: `${staleDay}T15:30:00.000Z`,
    },
  };
}

/**
 * A payload whose FIRST active day sits exactly `daysSinceFirstActive`
 * days before the as-of date (UI-8: 40 → the §9 early-data note shows,
 * 200 → only the last-updated line). Rows: one on the first active day
 * and one on the as-of day, so the grid has a real first day to find;
 * the ladder values seed nothing — the helper is pure arithmetic.
 */
export function earlyDataFixture(daysSinceFirstActive: number): ActivityPayload {
  const firstDay = dayForIndex(daysSinceFirstActive);
  const rows: ActivityGroupRow[] = [firstDay, FIXTURE_TO_DAY].map((day, i) => ({
    day_local: day,
    tool: FIXTURE_TOOLS[i % 2],
    model: FIXTURE_MODELS[i % 3],
    task_type: FIXTURE_TASK_TYPES[i % 3],
    input_tokens: 120 + i * 30,
    output_tokens: 80 + i * 20,
    prompt_count: 2 + i,
  }));
  return {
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
}

/* ------------------------------------------------------------------ *
 * US-10 seams (design §Modules): the three filter payloads. Same rules
 * as everything above — deterministic literals/LCG-free generation,
 * synthetic approved vocabulary only, marker bait kept in the never-
 * displayed tool fields, fully parseable by parseActivityPayload.
 * ------------------------------------------------------------------ */

/** The screen's three wireframe models (US-9 example/Model-* convention). */
export const FILTER_MODELS = ['example/Model-A', 'example/Model-B', 'example/Model-C'] as const;

/** The screen's three task types (approved vocabulary, verbatim). */
export const FILTER_TASK_TYPES = [
  'Coding/implementation',
  'Debugging/fixing',
  'Uncategorised',
] as const;

/** The wireframe payload's served period + as-of day (screen fixture). */
export const FILTER_FROM_DAY = '2025-12-27';
export const FILTER_TO_DAY = '2026-12-27';
export const FILTER_AS_OF_DAY = '2026-12-27';

function filterRow(
  day_local: string,
  model: string,
  task_type: string,
  toolIndex: number,
  input_tokens: number,
  output_tokens: number,
  prompt_count: number,
): ActivityGroupRow {
  return {
    day_local,
    // Marker bait rides the tool field — the one column no FILTERED
    // presentation shows while the US-12 table stays closed (opening
    // the table is US-12's own disclosure of served tools). The
    // AC-7/UI-12 DOM scans of the filtered render run table-closed.
    tool: `${FIXTURE_TOOLS[toolIndex % 2]}-${FIXTURE_MARKER}-f${input_tokens}`,
    model,
    task_type,
    input_tokens,
    output_tokens,
    prompt_count,
  };
}

/**
 * The screen's Display-fixture payload: seven rows over 21–27 Dec 2026,
 * asOfDate 27 Dec 2026, the 12-month period echoed verbatim in
 * from/to. metadata.models / metadata.taskTypes are the screen's lists
 * verbatim (BR-5/BR-6: every filtered figure in the RTL suite is
 * recomputed from these rows in-test).
 */
export function filterFixture(): ActivityPayload {
  const rows: ActivityGroupRow[] = [
    filterRow('2026-12-21', 'example/Model-A', 'Coding/implementation', 0, 4000, 6000, 60),
    filterRow('2026-12-21', 'example/Model-B', 'Debugging/fixing', 1, 1000, 400, 20),
    filterRow('2026-12-22', 'example/Model-A', 'Coding/implementation', 0, 2000, 3000, 40),
    filterRow('2026-12-22', 'example/Model-A', 'Uncategorised', 1, 500, 500, 10),
    filterRow('2026-12-23', 'example/Model-C', 'Coding/implementation', 0, 900, 300, 8),
    filterRow('2026-12-24', 'example/Model-B', 'Uncategorised', 1, 300, 100, 5),
    filterRow('2026-12-27', 'example/Model-A', 'Coding/implementation', 0, 1500, 900, 15),
  ];
  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: FILTER_AS_OF_DAY,
      lastUpdated: '2026-12-27T15:30:00.000Z',
      from: FILTER_FROM_DAY,
      to: FILTER_TO_DAY,
      taskTypes: [...FILTER_TASK_TYPES],
      models: [...FILTER_MODELS],
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
}

/** The hostile fixture's models and task types (Model X is the AND leg). */
export const HOSTILE_MODELS = ['example/Model-X', 'example/Model-Y', 'example/Model-Z'] as const;
export const HOSTILE_TASK_TYPES = ['Coding/implementation', 'Debugging/fixing'] as const;
export const HOSTILE_FROM_DAY = '2026-12-01';
export const HOSTILE_TO_DAY = '2026-12-14';
export const HOSTILE_AS_OF_DAY = '2026-12-14';
/** The pinned-day candidate: rows under BOTH the hostile filter values. */
export const HOSTILE_DETAIL_DAY = '2026-12-12';

/**
 * AC-3/UI-4 payload: with `example/Model-X` AND `Coding/implementation`
 * active EVERY listed surface (cell levels, each total, each streak,
 * each split figure, the day-preview fields, the pinned-panel fields,
 * the table rows AND the legend range lines) differs between the
 * filtered and the unfiltered render — the RTL suite asserts the diff
 * pair for every surface, so a component that forgot to filter cannot
 * pass. Same hand-designed values every load (no LCG here).
 */
export function hostileFilterFixture(): ActivityPayload {
  const rows: ActivityGroupRow[] = [
    filterRow('2026-12-01', 'example/Model-X', 'Coding/implementation', 0, 100, 50, 3),
    filterRow('2026-12-02', 'example/Model-X', 'Coding/implementation', 1, 200, 100, 4),
    filterRow('2026-12-03', 'example/Model-Y', 'Debugging/fixing', 0, 300, 150, 5),
    filterRow('2026-12-05', 'example/Model-Y', 'Debugging/fixing', 1, 700, 300, 6),
    filterRow('2026-12-07', 'example/Model-X', 'Debugging/fixing', 0, 50, 10, 7),
    filterRow('2026-12-09', 'example/Model-Z', 'Coding/implementation', 1, 900, 900, 8),
    filterRow('2026-12-12', 'example/Model-X', 'Coding/implementation', 0, 40, 20, 9),
    filterRow('2026-12-12', 'example/Model-Y', 'Debugging/fixing', 1, 4000, 2000, 11),
    filterRow('2026-12-13', 'example/Model-Y', 'Debugging/fixing', 0, 600, 300, 4),
    filterRow('2026-12-14', 'example/Model-Y', 'Debugging/fixing', 1, 1000, 500, 6),
  ];
  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: HOSTILE_AS_OF_DAY,
      lastUpdated: '2026-12-14T15:30:00.000Z',
      from: HOSTILE_FROM_DAY,
      to: HOSTILE_TO_DAY,
      taskTypes: [...HOSTILE_TASK_TYPES],
      models: [...HOSTILE_MODELS],
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
}

/** The adjacency fixture's models and task types + served period. */
export const ADJACENCY_MODELS = ['example/Model-P', 'example/Model-Q'] as const;
export const ADJACENCY_TASK_TYPES = ['Coding/implementation', 'Debugging/fixing'] as const;
export const ADJACENCY_FROM_DAY = '2026-12-01';
export const ADJACENCY_TO_DAY = '2026-12-23';
export const ADJACENCY_AS_OF_DAY = '2026-12-23';

/**
 * AC-4/UI-5 payload: a `day_local` adjacency whose OVERALL current/
 * longest streaks (3/6) differ from both the model-filtered (Model P:
 * 1/5 — the singular `1 day` case) and the task-type-filtered
 * (Coding/implementation: 4/4) values. The as-of day 23 carries no rows
 * (the current streak anchors at the last used day 22 BELOW asOf), and
 * `lastUpdated` sits at 18:30 UTC the day before asOf — 02:30 SGT on
 * asOf itself, so any code re-deriving days from that instant (a
 * timestamp misread) misdates the anchor (the US-8 grouping-authority
 * posture: rows carry day_local strings only, ADR-5).
 */
export function adjacencyStreakFixture(): ActivityPayload {
  const rows: ActivityGroupRow[] = [
    filterRow('2026-12-01', 'example/Model-P', 'Coding/implementation', 0, 70, 40, 3),
    filterRow('2026-12-02', 'example/Model-P', 'Debugging/fixing', 1, 80, 50, 4),
    filterRow('2026-12-03', 'example/Model-P', 'Debugging/fixing', 0, 120, 70, 5),
    filterRow('2026-12-04', 'example/Model-P', 'Debugging/fixing', 1, 160, 90, 6),
    filterRow('2026-12-05', 'example/Model-P', 'Debugging/fixing', 0, 200, 110, 7),
    // Q keeps 06 used overall, so the Model-P longest stays 5.
    filterRow('2026-12-06', 'example/Model-Q', 'Debugging/fixing', 1, 240, 130, 8),
    filterRow('2026-12-09', 'example/Model-Q', 'Coding/implementation', 0, 280, 150, 3),
    filterRow('2026-12-10', 'example/Model-Q', 'Coding/implementation', 1, 320, 170, 4),
    filterRow('2026-12-11', 'example/Model-Q', 'Coding/implementation', 0, 360, 190, 5),
    filterRow('2026-12-12', 'example/Model-Q', 'Coding/implementation', 1, 400, 210, 6),
    // The Model-P anchor: 21 and 22 (their Q rows) stay P-free, so the
    // Model-P current is the isolated day 20 — the singular 1 day case.
    filterRow('2026-12-20', 'example/Model-P', 'Debugging/fixing', 0, 40, 30, 2),
    filterRow('2026-12-21', 'example/Model-Q', 'Debugging/fixing', 1, 440, 230, 7),
    filterRow('2026-12-22', 'example/Model-Q', 'Debugging/fixing', 0, 480, 260, 9),
  ];
  return {
    metadata: {
      timeZone: FIXTURE_TIME_ZONE,
      asOfDate: ADJACENCY_AS_OF_DAY,
      lastUpdated: '2026-12-22T18:30:00.000Z',
      from: ADJACENCY_FROM_DAY,
      to: ADJACENCY_TO_DAY,
      taskTypes: [...ADJACENCY_TASK_TYPES],
      models: [...ADJACENCY_MODELS],
      tools: sortedDistinct(rows.map(r => r.tool)),
    },
    rows,
  };
}
