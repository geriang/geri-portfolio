/**
 * US-6 approved static copy (OQ-6 set + the owner-accepted OQ-U6-4 container
 * label). Components import these constants and never inline strings; the
 * AC-6 textContent whitelist compares against them.
 */
export const ACTIVITY_HEADING = 'AI usage activity';

export const ACTIVITY_INTRO =
  'A daily record of how much I work with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time.';

export const LOADING_TEXT = 'Loading activity…';

export const GRID_LABEL = 'AI usage activity calendar grid, scroll horizontally';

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
