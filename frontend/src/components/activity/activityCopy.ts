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
