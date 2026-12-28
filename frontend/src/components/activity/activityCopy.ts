/**
 * US-6 approved static copy (OQ-6 set). Components import these constants
 * and never inline strings; the AC-6 textContent whitelist compares
 * against them. (US-12: the unapproved OQ-U6-4 container label GRID_LABEL
 * left with the scroll container's tab stop — the label retired per the
 * approved US-12 screen.)
 */
export const ACTIVITY_HEADING = 'AI usage activity';

export const ACTIVITY_INTRO =
  'A daily record of how much I work with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time.';

export const LOADING_TEXT = 'Loading activity…';

/*
 * US-7 approved strings (design-system §9 OQ-6 set + the owner-approved
 * OQ-U7-1 screen-reader labels). Same rule as above: components import
 * these and never inline copy.
 */

/** Panel prompt state (design-system §9: "Pinned panel, none selected"). */
export const PANEL_PROMPT = 'Select a day to see its details.';

/** Gap-day statement (design-system §9: "No activity day"). */
export const NO_ACTIVITY = 'No recorded activity on this day.';

/** Panel region label (screen spec OQ-U7-1). */
export const DAY_DETAILS_LABEL = 'Day details';

/** Close control accessible name (screen spec OQ-U7-1). */
export const CLOSE_DAY = 'Close day details';

/** Stat/list row labels (design-system §9 "Panel rows"; the Tools row is US-20). */
export const ROW_INPUT = 'Input tokens';

export const ROW_OUTPUT = 'Output tokens';

export const ROW_PROMPTS = 'Prompts';

export const ROW_MODELS = 'Models';

export const ROW_TASK_TYPES = 'Task types';

/*
 * US-8 approved strings (design-system §9 "Summary labels" set + the
 * owner-approved US-8 screen composition words). Same rule as above:
 * components import these and never inline copy. The §9 "Active days"
 * label stays unused until a story claims it (owner decision).
 */

/** Totals tile label (design-system §9 "Summary labels"). */
export const TILE_INPUT = 'Input tokens';

/** Totals tile label (design-system §9 "Summary labels"). */
export const TILE_OUTPUT = 'Output tokens';

/** Totals tile label (design-system §9 "Summary labels"). */
export const TILE_PROMPTS = 'Prompts';

/** Streak tile label (design-system §9 "Summary labels"). */
export const TILE_CURRENT_STREAK = 'Current streak';

/** Streak tile label (design-system §9 "Summary labels"). */
export const TILE_LONGEST_STREAK = 'Longest streak';

/** Heading unit after the full prompt figure; singular is 1 prompt. */
export const PROMPT_UNIT_PLURAL = 'prompts';

/** Heading unit for exactly one prompt (US-8 screen Content table). */
export const PROMPT_UNIT_SINGULAR = 'prompt';

/** Streak tile unit; singular is 1 day (US-8 screen Content table). */
export const STREAK_UNIT_PLURAL = 'days';

/** Streak tile unit for exactly one day (US-8 screen Content table). */
export const STREAK_UNIT_SINGULAR = 'day';

/*
 * US-9 approved strings (design-system §9 "Split headings" where they exist
 * + the US-9 screen's composed microcopy). Same rule as above: components
 * import these and never inline copy.
 */

/** Visible toolbar label, sm muted; labels the radiogroup (§8.6). */
export const MEASURE_LABEL = 'Measure';

/** Radio label — selected at first paint (owner answer, flows OQ-7). */
export const MEASURE_TOKENS = 'Tokens';

/** Radio label. */
export const MEASURE_PROMPTS = 'Prompts';

/** Measure announcement (screen §8.7 composition, tokens leg). */
export const SHOWING_TOKENS = 'Showing tokens';

/** Measure announcement (design-system §8.7 example string, verbatim). */
export const SHOWING_PROMPTS = 'Showing prompts';

/** Split heading (design-system §9 "Split headings", verbatim). */
export const SPLIT_MODELS = 'Models';

/** Split heading (design-system §9 "Split headings", verbatim). */
export const SPLIT_TASK_TYPES = 'Task types';

/** Accessible name of the expanded rows-viewport wrapper. */
export const ALL_MODELS = 'All models';

/** Accessible name of the expanded rows-viewport wrapper. */
export const ALL_TASK_TYPES = 'All task types';

/** AT figure unit word for the tokens measure (US-8 full-figure pattern). */
export const TOKEN_UNIT = 'tokens';

/** Disclosure label: `Show all 9 models` (count = total values present). */
export function showAllModels(count: number): string {
  return `Show all ${count} models`;
}

/** Disclosure label: `Show first 5 models`. */
export function showFirstModels(top: number): string {
  return `Show first ${top} models`;
}

/** Disclosure label: `Show all 6 task types`. */
export function showAllTaskTypes(count: number): string {
  return `Show all ${count} task types`;
}

/** Disclosure label: `Show first 5 task types`. */
export function showFirstTaskTypes(top: number): string {
  return `Show first ${top} task types`;
}

/**
 * Visible meter name — `example/Model-A: ` (US-8 panel-label precedent:
 * the name carries its AT separator, so the row's accessible text composes
 * to `example/Model-A: 12,410 tokens, 39 percent`).
 */
export function meterName(name: string): string {
  return `${name}: `;
}

/**
 * Visible short meter figure (US-8 abbreviation rules upstream):
 * `12.4k · 39%` — punctuation composed here so components stay literal-free.
 */
export function meterFigureShort(shortValue: string, sharePercent: number): string {
  return `${shortValue} \u00B7 ${sharePercent}%`;
}

/**
 * AT figure (visually hidden span, US-8 full-figure pattern):
 * `12,410 tokens, 39 percent` / `620 prompts, 30 percent`.
 */
export function meterFigureAt(fullValue: string, unitWord: string, sharePercent: number): string {
  return `${fullValue} ${unitWord}, ${sharePercent} percent`;
}

/** Bar fill width declaration value from a whole-percent share. */
export function barWidth(sharePercent: number): string {
  return `${sharePercent}%`;
}

/*
 * US-11 approved strings (design-system §9 "Proposed copy": Offline notice,
 * Unavailable, No data yet, Early data note, Last updated + the §5 Button
 * Retry/Retrying… pair). The constants are FRAGMENTS of the §9 sentences so
 * bandModel.ts can compose the offline notice byte-exactly — no
 * punctuation or spacing literal ever appears in JSX. The copy-purity suite
 * (__tests__/activityCopy.test.ts) asserts each constant exists verbatim in
 * the §9 approved set and introduces no sentence §9 does not carry.
 */

/** Offline notice, lead sentences (the date sentence is composed at runtime). */
export const OFFLINE_NOTICE_LEAD =
  'Showing the last saved data. The latest figures could not be loaded right now.';

/** Unavailable notice (info style, in place of the grid). */
export const UNAVAILABLE_NOTICE = 'Activity data is not available right now. Please try again later.';

/** Zero-data message (success with rows: [] — distinct from the offline notice). */
export const NO_DATA_YET = 'No activity recorded yet. Tracking started recently, so this graph fills in day by day.';

/** Early-data note (§9 condition: first active day under 60 days before as-of). */
export const EARLY_DATA_NOTE = 'Tracking started recently, so earlier months are empty.';

/** Last-updated line prefix. */
export const LAST_UPDATED_PREFIX = 'Last updated ';

/** Last-updated line zone suffix (§9: the zone is stated in the line). */
export const SINGAPORE_TIME_SUFFIX = ' (Singapore time)';

/** Closes §9's offline notice; composition lives in bandModel.ts. */
export const NOTICE_SENTENCE_END = '.';

/** §5 Button (secondary) label. */
export const RETRY = 'Retry';

/** §5 Button loading form (aria-busy, ignores clicks). */
export const RETRYING = 'Retrying…';

/*
 * US-12 approved strings (design-system §9 "Legend"/"Table toggle"/"Panel
 * rows" rows + §6 cell-name pattern + the three owner-approved
 * screen-sourced strings of docs/ux/screens/US-12-keyboard-table-
 * alternative.md — grid name OQ-U12-1, table caption OQ-U12-3, and the
 * §8.9 Date header). Same rule as above: components import these and
 * never inline copy; the three composers below own all punctuation.
 */

/** Accessible name of the role="grid" element (screen OQ-U12-1, approved). */
export const GRID_NAME = 'AI usage activity calendar grid';

/** Table caption (screen OQ-U12-3, approved; §8.9 mandates a caption). */
export const TABLE_CAPTION = 'AI usage activity by day, newest first';

/** §9 Table toggle row, collapsed form (the asymmetric pair ships as-is). */
export const SHOW_TABLE = 'Show data as table';

/** §9 Table toggle row, expanded form. */
export const HIDE_TABLE = 'Hide data table';

/** §9 Legend row, left end. */
export const LEGEND_LESS = 'Less';

/** §9 Legend row, right end. */
export const LEGEND_MORE = 'More';

/** §6 level-0 range line, verbatim. */
export const LEGEND_NONE = 'None';

/** Range not computable (`rows: []`): the §5 Summary-tile '–' glyph. */
export const LEGEND_NO_RANGE = '\u2013';

/** §8.9 first column header (the six siblings ship as ROW_INPUT…ROW_TASK_TYPES). */
export const COL_DATE = 'Date';

/** §9 "Panel rows" seventh entry — the table's Tools column (screen OQ-U12-5). */
export const ROW_TOOLS = 'Tools';

/**
 * §6 cell name, verbatim pattern: `Tue 12 Mar 2024: 18,240 tokens, 12
 * prompts`. Numbers arrive pre-formatted (formatCount — always full per
 * §8.13); dayLabel is dayDetails.formatDayLabel (the §9 "names" form).
 */
export function cellName(dayLabel: string, tokensText: string, promptsText: string): string {
  return `${dayLabel}: ${tokensText} ${TOKEN_UNIT}, ${promptsText} ${PROMPT_UNIT_PLURAL}`;
}

/** §6 empty name: `Tue 12 Mar 2024: no activity`. */
export function cellNameEmpty(dayLabel: string): string {
  return `${dayLabel}: no activity`;
}

/**
 * `1,901–21.3k tokens` / equal endpoints `58 tokens` (en dash, unit
 * always named — AC-5). Texts arrive pre-formatted (formatCountShort —
 * the shipped tile formatter the legend pins).
 */
export function legendRangeLine(minText: string, maxText: string, unit: string): string {
  return minText === maxText ? `${minText} ${unit}` : `${minText}\u2013${maxText} ${unit}`;
}
