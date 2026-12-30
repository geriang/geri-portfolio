import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import {
  MIN_EPOCH_MILLIS,
  MIN_EPOCH_SECONDS,
  deriveGrainSegment,
  deriveSourceId,
} from '../../src/import/adapters/agentToolMap';

/**
 * Generated Agent-tool fixture builder (US-17) — invented constants only, no
 * real prompts, paths or personal data (NFR-5). It implements the per-column
 * contract fixed by docs/design/US-17-agent-tool-adapter.md
 * §"Source column contract":
 *
 *   session_model_usage(id NULL, session_id, model, provider, task,
 *                       input_tokens, cached_input_tokens, reasoning_input_tokens,
 *                       output_tokens, request_count,
 *                       time_created TEXT|INTEGER|REAL, time_updated TEXT|INTEGER|REAL,
 *                       prompt, response, content, summary, note)
 *   sessions(id, working_directory, repository, source, profile, agent, tool_names,
 *            title, note)
 *
 * `session_model_usage` is the event grain (one aggregate row per session and
 * model); `sessions` is LEFT-JOINed for ADR-4 classifier metadata only and is
 * never an event source, so session totals can never be double counted.
 *
 * US-24 widens the instant contract to non-integer REAL values: the two
 * canonical `ses_real` pins (`u_real_integral`, `u_real_fractional`) pin the
 * REAL storage class explicitly (`CAST(? AS REAL)` / a non-integer binding),
 * and the opt-in variants below carry unresolvable instants — including as the
 * physically first row and as the whole column — for the skip-with-signal and
 * fail-closed contracts.
 *
 * US-25 adds the epoch-seconds magnitude rule: the two canonical `ses_epoch`
 * pins (`u_epoch_integral`, `u_epoch_fractional`) are always-written
 * epoch-seconds REAL values (a ~10-digit number, with and without a fraction),
 * `withBadInstants` grows the below-10⁹ skip pin `u_bad_i_subfloor`, and
 * `allEpochSeconds` rewrites every instant to the epoch-seconds band as the
 * mirror of `allInstantsUnusable` (a wholly rescaled column must never trip
 * the fail-closed rule).
 *
 * US-27 adds the `countColumns` option: the canonical build still creates
 * exactly `request_count INTEGER` (byte-identical DDL and bindings); a
 * variant gains exactly the listed count columns instead — the request-count
 * candidate, none at all, a two-candidate chain-order shape, or a
 * chain-unknown decoy name for the rename replay (see AGENT_COUNT_VARIANTS).
 *
 * Marker rule (AC-2): the bait string goes ONLY into the columns that would
 * carry free-text content — title, prompt, response, content, summary, note —
 * none of which belongs to a role the adapter resolves, so none of them is
 * ever selected. The metadata columns (working directory, repository, source,
 * profile, agent, tool names) and the task column hold fixed generated values,
 * because ADR-4 and the architecture's security section allow project and
 * workspace names as rule inputs; they have no column in activity.db.
 */

/** Default marker when the caller does not supply one. */
export const AGENT_FIXTURE_MARKER = 'MK-agent-content-6c1b83e0';

/** Canonical import window: inclusive since, exclusive until (both edges are pinned). */
export const CANONICAL_AGENT_WINDOW = {
  sinceUtc: '2026-11-24T00:00:00Z',
  untilUtc: '2026-11-28T00:00:00Z',
};

/** Generated project paths handed to the classifier (never stored). */
export const AGENT_FIXTURE_DIRS = {
  alpha: '/fixture/projects/alpha',
  alphaSrc: '/fixture/projects/alpha/src',
  beta: '/fixture/projects/beta',
  gamma: '/fixture/projects/gamma',
  delta: '/fixture/projects/delta',
};

/** The session `agent` value that makes rule 6 of config/task-rules.json match. */
export const AGENT_FIXTURE_RULE_AGENT = 'build';

export interface AgentToolFixtureOptions {
  /** Directory the fixture files are written into. */
  dir: string;
  /** File name inside `dir`; default 'agent-tool.db'. */
  fileName?: string;
  /** Unique bait written into every content column. */
  marker?: string;
  /** Bulk generated usage rows appended to session `ses_bulk` (sanity check). */
  usageCount?: number;
  /** Append the three drift rows (epoch seconds, REAL token, designator-less text). */
  withBadRows?: boolean;
  /** US-24: append the three in-window rows with unresolvable preferred instants. */
  withBadInstants?: boolean;
  /** US-24: prepend one physically-first row (lowest rowid) with an unresolvable instant. */
  withFirstBadInstant?: boolean;
  /** US-24: write every usage row with an unresolvable instant (fail-closed variant). */
  allInstantsUnusable?: boolean;
  /**
   * US-25: rewrite every usage row's time_updated to its resolved millisecond
   * value / 1000 (mirror of allInstantsUnusable: a wholly RESCALED column must
   * never trip the fail-closed rule).
   */
  allEpochSeconds?: boolean;
  /** Also create opencode's two tables in the same file (one-file coexistence test). */
  withOpencodeTables?: boolean;
  /**
   * US-27: the EXACT physical count columns the usage-table DDL gains, in
   * table order (default `['request_count']` — the canonical build, byte-
   * identical to the merged contract). Each row's `requestCount` value lands
   * in the FIRST listed column; a second listed column receives
   * `requestCount + 100` (a distinct, deterministic value so the chain winner
   * is observable); `[]` creates none — the AC-2 whole-table fallback shape.
   * A chain-unknown decoy name creates the AC-5 replay pre-state. Every name
   * must be a plain SQL identifier.
   */
  countColumns?: readonly string[];
}

/**
 * US-27 count-column variants: the shapes the request-count story pins.
 * `name` is a test-visible label only; `countColumns` are the exact physical
 * count columns the usage-table DDL gains, in table order (see
 * `AgentToolFixtureOptions.countColumns`). All names are plain SQL
 * identifiers the builder accepts; which of them resolves to the count role
 * is the adapter's once-per-run `resolveSourceSchema` decision.
 */
export const AGENT_COUNT_VARIANTS = {
  /** The deployments' request-count column, resolved through the extended chain. */
  apiCallCount: { name: 'api_call_count', countColumns: ['api_call_count'] },
  /** No count column at all: the documented whole-table fallback shape. */
  none: { name: 'none', countColumns: [] },
  /** The new candidate beside a merged chain member (chain-order shape). */
  apiCallPlusTurn: { name: 'api_call_count+turn_count', countColumns: ['api_call_count', 'turn_count'] },
  /** Chain-unknown decoy name: the pre-fix state before the rename replay. */
  decoy: { name: 'decoy', countColumns: ['call_count_v1'] },
} as const;

/** Plain SQL identifier guard for builder-supplied count column names. */
const COUNT_COLUMN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface AgentToolFixtureInfo {
  dbPath: string;
  /** Path of the decoy database written next to the fixture (never opened by the adapter). */
  decoyPath: string;
  /** Rows physically written to session_model_usage (handcrafted + bulk + bad rows). */
  usageRows: number;
  /** Rows physically written to sessions. */
  sessions: number;
  /** In-window usage rows whose model is usable (pre-merge). */
  inWindowRows: number;
  /** In-window usage rows skipped for want of a usable model. */
  expectedSkipped: number;
  /** usage_event rows expected after the derived-id merge. */
  expectedEvents: number;
  /**
   * US-24: yielded rows whose instant was stored truncated toward zero.
   * US-25: derived from the written rows (the parser-equivalent check), not
   * hard-coded — 2 on every canonical build (u_real_fractional +
   * u_epoch_fractional), 1 under allEpochSeconds, 0 under allInstantsUnusable.
   */
  expectedTruncated: number;
  /**
   * US-25: yielded rows whose instant was scaled from the epoch-seconds band
   * (the same merge-aware basis as expectedTruncated): 2 on a canonical build
   * (the two ses_epoch pins), the yielded-row count under allEpochSeconds.
   */
  expectedRescaled: number;
  /** US-24: rows whose preferred instant is unresolvable, counted at any window. */
  expectedUnresolved: number;
  /**
   * US-26: in-window usable rows the settled grain folds into an already-seen
   * derived id (canonical build: 1 — the `ses_dup` pair). Derived from the rows
   * physically written, never hand-copied.
   */
  expectedFolded: number;
  /** Rows physically written to the opencode tables when `withOpencodeTables` is on. */
  opencodeMessages: number;
}

/* ------------------------------------------------------------------ *
 * Handcrafted data (all values invented — NFR-5).
 * ------------------------------------------------------------------ */

interface SessionSpec {
  id: string;
  workingDirectory: string | null;
  repository: string | null;
  source: string | null;
  profile: string | null;
  /** The ADR-4 `agent` metadata value; null keeps every rule keyword out. */
  agent: string | null;
  toolNames: string | null;
}

interface UsageSpec {
  /** Value physically written to the id column; null forces a derived source id. */
  id: string | null;
  sessionId: string;
  /** null = the row has no model at all (the adapter skips it). */
  model: string | null;
  provider?: string | number | null;
  task?: string | number | null;
  /** Token values are `unknown` on purpose: the drift rows carry bad ones. */
  input?: unknown;
  cached?: unknown;
  reasoning?: unknown;
  output?: unknown;
  requestCount?: unknown;
  /**
   * Value physically written to time_created / time_updated: TEXT ISO, integer
   * epoch millis (bound as INTEGER), a non-integer number (REAL), a Buffer
   * (BLOB) or null. US-24 uses the non-number shapes for the bad-instant rows.
   */
  created: unknown;
  updated: unknown;
  /** True binds time_updated through CAST(? AS REAL): REAL storage for any number. */
  updatedReal?: boolean;
}

/**
 * US-26: the two canonical pairs of the settled event grain
 * (docs/design/US-26-agent-tool-event-grain.md §The two canonical pairs).
 *
 * `ses_grain` is ONE (session, model) pair whose five rows differ on the
 * billing-like and task-like columns of the source table's own key — the shape
 * the 2026-12-29 host probe found (29 rows in 9 pairs, 31 in 13). The `model`
 * column carries the provider-bearing name `acme/llm-omega`, which already
 * holds a '/', so resolveModel's provider join never fires and the billing
 * column is PURE BASIS: two rows with different billing values keep the same
 * stored model, and only the `b=` segment separates their derived ids.
 *
 * `ses_straddle` is ONE pair whose three rows sit one second either side of
 * the Asia/Singapore midnight boundary, on two different UTC dates: the rows
 * differ on the task-like column, so no aggregation may cross the boundary.
 *
 * All values are generated constants (NFR-5); the marker bait stays in the
 * content columns only, and no basis value is ever stored — it feeds only the
 * hash and the classifier.
 */
export const GRAIN_SESSION_ID = 'ses_grain';
export const STRADDLE_SESSION_ID = 'ses_straddle';

/** Already provider-bearing, so the provider join never fires on these rows. */
const GRAIN_MODEL = 'acme/llm-omega';
/** A plain name with no provider column value, so it is stored as given. */
const STRADDLE_MODEL = 'llm-psi';

/**
 * The `ses_dup` task-column bait: the SAME value on both rows, so they share the
 * full basis and fold into one event. It carries the marker inside a folded
 * row's non-token value (AC-5's byte scan target) and is an ADR-4 rule input
 * and hash input only, so it is never stored.
 */
const DUP_TASK_BAIT = `internal-${AGENT_FIXTURE_MARKER}-mode`;

/** One row of a canonical pair, with the values physically written and expected. */
interface GrainSpec {
  /** Test-visible label; the id column stays NULL, so it is never stored. */
  label: string;
  billing: string | null;
  task: string | null;
  input: number;
  output: number;
  requestCount: number;
  created: string;
  updated: string;
  dayLocal: string;
}

const GRAIN_SPECS: readonly GrainSpec[] = [
  {
    label: 'u_grain_aa',
    billing: 'prov-a',
    task: 'mode-a',
    input: 110,
    output: 210,
    requestCount: 1,
    created: '2026-11-26T09:30:00Z',
    updated: '2026-11-26T10:00:00Z',
    dayLocal: '2026-11-26',
  },
  {
    label: 'u_grain_ab',
    billing: 'prov-a',
    task: 'mode-b',
    input: 120,
    output: 220,
    requestCount: 2,
    created: '2026-11-26T10:00:00Z',
    updated: '2026-11-26T10:30:00Z',
    dayLocal: '2026-11-26',
  },
  {
    label: 'u_grain_ba',
    billing: 'prov-b',
    task: 'mode-a',
    input: 130,
    output: 230,
    requestCount: 3,
    created: '2026-11-26T10:30:00Z',
    updated: '2026-11-26T11:00:00Z',
    dayLocal: '2026-11-26',
  },
  {
    label: 'u_grain_bb',
    billing: 'prov-b',
    task: 'mode-b',
    input: 140,
    output: 240,
    requestCount: 1,
    created: '2026-11-26T11:00:00Z',
    updated: '2026-11-26T11:30:00Z',
    dayLocal: '2026-11-26',
  },
  {
    // The unusable-basis-value row: both basis columns NULL, so BOTH segments
    // are omitted and the row keeps the merged 3-part hash — imported, never
    // skipped (decision D-G3). The growing-pair row of AC-3.
    label: 'u_grain_nn',
    billing: null,
    task: null,
    input: 150,
    output: 250,
    requestCount: 2,
    created: '2026-11-26T11:30:00Z',
    updated: '2026-11-26T12:00:00Z',
    dayLocal: '2026-11-26',
  },
];

const STRADDLE_SPECS: readonly GrainSpec[] = [
  {
    label: 'u_strad_start',
    billing: null,
    task: 'mode-a',
    input: 7,
    output: 14,
    requestCount: 1,
    created: '2026-11-25T15:30:00Z',
    // Exactly local midnight in Asia/Singapore (2026-11-26 00:00:00 +08).
    updated: '2026-11-25T16:00:00Z',
    dayLocal: '2026-11-26',
  },
  {
    label: 'u_strad_eve',
    billing: null,
    task: 'mode-b',
    input: 8,
    output: 16,
    requestCount: 1,
    created: '2026-11-26T15:29:59Z',
    // One second BEFORE local midnight, on the earlier UTC date.
    updated: '2026-11-26T15:59:59Z',
    dayLocal: '2026-11-26',
  },
  {
    label: 'u_strad_morn',
    billing: null,
    task: 'mode-c',
    input: 9,
    output: 18,
    requestCount: 1,
    created: '2026-11-26T15:30:00Z',
    // Exactly the next local midnight.
    updated: '2026-11-26T16:00:00Z',
    dayLocal: '2026-11-27',
  },
];

/** The usage row physically written for one canonical-pair spec. */
function grainUsageRow(spec: GrainSpec, sessionId: string, model: string): UsageSpec {
  return {
    id: null,
    sessionId,
    model,
    provider: spec.billing,
    task: spec.task,
    input: spec.input,
    cached: null,
    reasoning: null,
    output: spec.output,
    requestCount: spec.requestCount,
    created: spec.created,
    updated: spec.updated,
  };
}

/** One AC-1 fact: a source row with its basis values and expected stored shape. */
export interface GrainRowFact {
  /** Test-visible name; NOT stored (the id column is NULL). */
  label: string;
  sessionId: string;
  /** The stored model the row resolves to. */
  model: string;
  /** Value written to the billing-like column. */
  billing: string | null;
  /** Value written to the task-like column. */
  task: string | null;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  dayLocal: string;
  taskType: string;
  /** Derived through the widened deriveSourceId — the single source of truth. */
  sourceId: string;
}

function grainRowFact(spec: GrainSpec, sessionId: string, model: string): GrainRowFact {
  return {
    label: spec.label,
    sessionId,
    model,
    billing: spec.billing,
    task: spec.task,
    inputTokens: spec.input,
    outputTokens: spec.output,
    promptCount: spec.requestCount,
    dayLocal: spec.dayLocal,
    // 'mode-*' is outside config.taskTypes and names no rule keyword (FR-14).
    taskType: 'Uncategorised',
    sourceId: deriveSourceId(sessionId, model, { billing: spec.billing, task: spec.task }),
  };
}

/** Five rows, one (session, model) pair, mirroring the 2026-12-29 deployment shape. */
export const GRAIN_FACTS: readonly GrainRowFact[] = GRAIN_SPECS.map((spec) =>
  grainRowFact(spec, GRAIN_SESSION_ID, GRAIN_MODEL),
);

/** Three rows, one pair, one instant per side of local midnight, ±1 s pins. */
export const STRADDLE_FACTS: readonly GrainRowFact[] = STRADDLE_SPECS.map((spec) =>
  grainRowFact(spec, STRADDLE_SESSION_ID, STRADDLE_MODEL),
);

const SESSIONS: SessionSpec[] = [
  // ses_cross: two per-model rows straddle Asia/Singapore midnight (AC-1).
  mkSession('ses_cross', { workingDirectory: AGENT_FIXTURE_DIRS.alpha, toolNames: 'edit,read' }),
  mkSession('ses_task_in', { workingDirectory: AGENT_FIXTURE_DIRS.beta }),
  mkSession('ses_task_out', { workingDirectory: AGENT_FIXTURE_DIRS.beta }),
  // ses_task_rule: rule 6 (directory src + agent build) must beat the task column.
  mkSession('ses_task_rule', {
    workingDirectory: AGENT_FIXTURE_DIRS.alphaSrc,
    agent: AGENT_FIXTURE_RULE_AGENT,
  }),
  mkSession('ses_dup', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  // ses_grain: the US-26 AC-1 five-row pair — one (session, model) pair whose
  // rows differ on the billing- and task-like key columns (the 2026-12-29 live
  // shape). A session of its own so no other row can join its derived ids.
  mkSession(GRAIN_SESSION_ID, { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  // ses_straddle: the US-26 AC-2 straddling pair — three rows of one pair with
  // instants one second either side of the Asia/Singapore midnight boundary.
  mkSession(STRADDLE_SESSION_ID, { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  mkSession('ses_rollup', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_breakdown', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_breakdown_only', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_nocount', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_count', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_provider', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_brace', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_edges', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  // ses_real: the two canonical REAL-instant pins of US-24 (AC-1/AC-2).
  mkSession('ses_real', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  // ses_epoch: the two canonical epoch-seconds pins of US-25 (AC-2). A session
  // of their own, with models used nowhere else, so the (session, model)
  // merge can never remove either pin before its row-by-row assertion.
  mkSession('ses_epoch', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  mkSession('ses_old', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  // ses_bulk and the decoy session carry the bulk rows and a real path value.
  mkSession('ses_bulk', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  mkSession('ses_decoy', { workingDirectory: '<decoy>' }),
];

function mkSession(
  id: string,
  fields: Partial<Omit<SessionSpec, 'id'>> = {},
): SessionSpec {
  return {
    id,
    workingDirectory: fields.workingDirectory ?? null,
    repository: fields.repository ?? 'fixture-repo-alpha',
    source: fields.source ?? 'cli',
    profile: fields.profile ?? 'default',
    agent: fields.agent ?? null,
    toolNames: fields.toolNames ?? 'edit',
  };
}

const ms = (...utcArgs: Parameters<typeof Date.UTC>) => Date.UTC(...utcArgs);

/** US-24: the two canonical REAL-instant pins, always written (AC-1/AC-2). */
export const REAL_INSTANT_IDS = {
  integral: 'u_real_integral',
  fractional: 'u_real_fractional',
} as const;

/** Integral REAL: whole millis bound through CAST(? AS REAL). */
const REAL_INTEGRAL_MS = Date.UTC(2026, 10, 26, 16, 0, 0);

/** Fractional REAL: a non-integer number; truncates toward zero to .400 ms. */
const REAL_FRACTIONAL_MS = Date.UTC(2026, 10, 26, 15, 59, 59) + 400.75;

/**
 * US-25: the two canonical epoch-seconds pins, always written (AC-2). Both are
 * ~10-digit values in the epoch-seconds band, bound through the same
 * CAST(? AS REAL) path as the US-24 pins, so REAL storage is pinned, not an
 * accident of binding. The integral one is rescale-only; the fractional one
 * carries the live-data shape (all 29 rows of deployment one on 2026-12-29)
 * and is rescale AND truncated (design decision D-1).
 */
export const EPOCH_SECONDS_INSTANT_IDS = {
  integral: 'u_epoch_integral',
  fractional: 'u_epoch_fractional',
} as const;

/** Integral epoch seconds: 1 795 716 000 x 1000 stores 2026-11-26T18:00:00.000Z. */
const EPOCH_INTEGRAL_S = 1_795_716_000;

/** Fractional epoch seconds: trunc(v x 1000) stores 2026-11-26T15:59:59.400Z. */
const EPOCH_FRACTIONAL_S = 1_795_708_799.4007;

const USAGE_ROWS: UsageSpec[] = [
  // --- AC-1: the midnight-crossing session, one row per model per side. -----
  {
    id: 'u_cross_alpha',
    sessionId: 'ses_cross',
    model: 'llm-alpha',
    input: 100,
    cached: 10,
    reasoning: 5,
    output: 300,
    requestCount: 3,
    created: '2026-11-26T15:30:00Z',
    updated: '2026-11-26T15:59:59Z',
  },
  {
    id: null,
    sessionId: 'ses_cross',
    model: 'llm-beta',
    provider: 'acme',
    input: 200,
    output: 400,
    requestCount: 2,
    created: ms(2026, 10, 26, 15, 59, 0),
    updated: ms(2026, 10, 26, 16, 0, 5),
  },
  // --- AC-6: task column inside and outside the configured list. -----------
  {
    id: 'u_task_in',
    sessionId: 'ses_task_in',
    model: 'llm-gamma',
    task: ' coding/implementation ',
    input: 50,
    output: 150,
    requestCount: 1,
    created: '2026-11-26T02:00:00Z',
    updated: '2026-11-26T02:00:00Z',
  },
  {
    id: 'u_task_out',
    sessionId: 'ses_task_out',
    model: 'llm-gamma',
    task: 'internal-mode-7',
    input: 60,
    output: 160,
    requestCount: 2,
    created: '2026-11-26T03:00:00Z',
    updated: '2026-11-26T03:00:00Z',
  },
  {
    // Rules keep authority: the session metadata matches rule 6, so the rule's
    // task type wins even though the task column carries a non-member value.
    id: 'u_task_rule',
    sessionId: 'ses_task_rule',
    model: 'llm-delta',
    task: 'internal-mode-7',
    input: 70,
    output: 170,
    requestCount: 4,
    created: '2026-11-26T04:00:00Z',
    updated: '2026-11-26T04:00:00Z',
  },
  // --- The US-26 fold pin (was the ADR-3 merge limit): same session, model AND
  // full basis, so the two rows are ONE fold-summed event. Both carry the same
  // task-column value, which also puts AC-5's marker bait inside a folded row's
  // non-token value; the value is a hash and classifier input only, so it is
  // never stored.
  {
    id: null,
    sessionId: 'ses_dup',
    model: 'llm-epsilon',
    task: DUP_TASK_BAIT,
    input: 10,
    output: 20,
    requestCount: 1,
    created: '2026-11-26T05:00:00Z',
    updated: '2026-11-26T05:30:00Z',
  },
  {
    id: null,
    sessionId: 'ses_dup',
    model: 'llm-epsilon',
    task: DUP_TASK_BAIT,
    input: 80,
    output: 90,
    requestCount: 5,
    created: '2026-11-26T05:00:00Z',
    updated: '2026-11-26T06:00:00Z',
  },
  // --- US-26 AC-1/AC-3/AC-5: the five-row pair (ses_grain), one derived event
  // per row because every row is a distinct full basis.
  ...GRAIN_SPECS.map((spec) => grainUsageRow(spec, GRAIN_SESSION_ID, GRAIN_MODEL)),
  // --- US-26 AC-2: the straddling pair (ses_straddle), one event per row with
  // its own instant, on two local days and two UTC dates.
  ...STRADDLE_SPECS.map((spec) => grainUsageRow(spec, STRADDLE_SESSION_ID, STRADDLE_MODEL)),
  // --- A row without a model: a per-session roll-up, skipped not guessed. --
  {
    id: 'u_rollup',
    sessionId: 'ses_rollup',
    model: null,
    input: 999,
    output: 999,
    requestCount: 9,
    created: '2026-11-26T07:00:00Z',
    updated: '2026-11-26T07:00:00Z',
  },
  // --- Never-additive token breakdowns. -----------------------------------
  {
    id: 'u_breakdown',
    sessionId: 'ses_breakdown',
    model: 'llm-zeta',
    input: 100,
    cached: 60,
    reasoning: 20,
    output: 40,
    requestCount: 2,
    created: '2026-11-26T08:00:00Z',
    updated: '2026-11-26T08:00:00Z',
  },
  {
    // A NULL total is 0, and the breakdowns that ARE present are never added to
    // it: this row stores input_tokens 0 even though both breakdown columns carry
    // figures. (A table with no total column at all fails closed instead.)
    id: 'u_breakdown_only',
    sessionId: 'ses_breakdown_only',
    model: 'llm-eta',
    input: null,
    cached: 60,
    reasoning: 20,
    output: 40,
    requestCount: 1,
    created: '2026-11-26T08:30:00Z',
    updated: '2026-11-26T08:30:00Z',
  },
  // --- prompt_count from the count column, or defaulted to 1. -------------
  {
    id: 'u_nocount',
    sessionId: 'ses_nocount',
    model: 'llm-theta',
    input: 20,
    output: 30,
    requestCount: null,
    created: '2026-11-26T09:00:00Z',
    updated: '2026-11-26T09:00:00Z',
  },
  {
    id: 'u_count',
    sessionId: 'ses_count',
    model: 'llm-iota',
    input: 25,
    output: 35,
    requestCount: 7,
    created: '2026-11-26T09:30:00Z',
    updated: '2026-11-26T09:30:00Z',
  },
  // --- model shapes: plain + provider column, and a JSON descriptor. ------
  {
    id: 'u_prov_plain',
    sessionId: 'ses_provider',
    model: 'llm-x',
    provider: 'acme',
    input: 5,
    output: 6,
    requestCount: 1,
    created: '2026-11-26T10:00:00Z',
    updated: '2026-11-26T10:00:00Z',
  },
  {
    id: 'u_prov_desc',
    sessionId: 'ses_provider',
    model: '{"id":"llm-y","providerID":"vend"}',
    provider: null,
    input: 7,
    output: 8,
    requestCount: 1,
    created: '2026-11-26T10:10:00Z',
    updated: '2026-11-26T10:10:00Z',
  },
  {
    // Unterminated descriptor with the marker inside: the brace guard must
    // store the fixed fallback and keep the marker out of every artifact.
    id: 'u_brace',
    sessionId: 'ses_brace',
    model: '<marker-in-model>',
    provider: null,
    input: 9,
    output: 9,
    requestCount: 1,
    created: '2026-11-26T10:20:00Z',
    updated: '2026-11-26T10:20:00Z',
  },
  // --- window edges: exactly `since` in, exactly `until` out. -------------
  {
    id: 'u_edge_since',
    sessionId: 'ses_edges',
    model: 'llm-kappa',
    input: 1,
    output: 2,
    requestCount: 1,
    created: '2026-11-23T23:00:00Z',
    updated: CANONICAL_AGENT_WINDOW.sinceUtc,
  },
  {
    id: 'u_edge_until',
    sessionId: 'ses_edges',
    model: 'llm-kappa',
    input: 3,
    output: 4,
    requestCount: 1,
    created: '2026-11-27T23:00:00Z',
    updated: CANONICAL_AGENT_WINDOW.untilUtc,
  },
  // --- older than any canonical window: excluded. -------------------------
  {
    id: 'u_old',
    sessionId: 'ses_old',
    model: 'llm-lambda',
    input: 5,
    output: 5,
    requestCount: 1,
    created: '2026-11-01T01:00:00Z',
    updated: '2026-11-01T01:00:00Z',
  },
  // --- a usage row whose session row does not exist (LEFT JOIN gives n/a). -
  {
    id: 'u_nosess',
    sessionId: 'ses_missing',
    model: 'llm-mu',
    input: 12,
    output: 13,
    requestCount: 1,
    created: '2026-11-26T11:00:00Z',
    updated: '2026-11-26T11:00:00Z',
  },
  // --- US-24 AC-1/AC-2: the two canonical REAL-instant pins (session ses_real).
  // The integral one is the shape Number.isInteger already accepted; the
  // fractional one is the exact shape the merged parser threw
  // "expected integer epoch millis, got number" on.
  {
    id: REAL_INSTANT_IDS.integral,
    sessionId: 'ses_real',
    model: 'llm-pi',
    input: 11,
    output: 22,
    requestCount: 2,
    created: '2026-11-26T15:00:00Z',
    // CAST(? AS REAL) of whole millis -> storage class REAL, integral value.
    updated: REAL_INTEGRAL_MS,
    updatedReal: true,
  },
  {
    id: REAL_INSTANT_IDS.fractional,
    sessionId: 'ses_real',
    model: 'llm-rho',
    input: 12,
    output: 24,
    requestCount: 1,
    created: '2026-11-26T15:10:00Z',
    // Non-integer number -> storage class REAL. Stored truncated toward zero
    // as 2026-11-26T15:59:59.400Z, 0.6 s before the Asia/Singapore midnight
    // boundary (NFR-11's +/-1 s case: rounding up would flip day_local).
    updated: REAL_FRACTIONAL_MS,
    updatedReal: true,
  },
  // --- US-25 AC-2: the two canonical epoch-seconds pins (session ses_epoch).
  // ~10-digit values inside the band MIN_EPOCH_SECONDS .. MIN_EPOCH_MILLIS,
  // bound through the same CAST path so REAL storage is pinned by the tests'
  // typeof() probe, not an accident of binding.
  {
    id: EPOCH_SECONDS_INSTANT_IDS.integral,
    sessionId: 'ses_epoch',
    model: 'llm-sigma',
    input: 13,
    output: 26,
    requestCount: 2,
    created: '2026-11-26T14:00:00Z',
    // trunc(1 795 716 000 x 1000) = 2026-11-26T18:00:00.000Z, no fraction
    // lost: rescale signal once, truncation signal never (decision D-1).
    updated: EPOCH_INTEGRAL_S,
    updatedReal: true,
  },
  {
    id: EPOCH_SECONDS_INSTANT_IDS.fractional,
    sessionId: 'ses_epoch',
    model: 'llm-tau',
    input: 14,
    output: 28,
    requestCount: 1,
    created: '2026-11-26T14:10:00Z',
    // The live-data shape (all 29 rows of deployment one, 2026-12-29):
    // trunc(1 795 708_799.4007 x 1000) = 2026-11-26T15:59:59.400Z, 0.6 s
    // before the Asia/Singapore midnight boundary — rescaled AND truncated
    // (decision D-1), recorded in expectedRescaled/expectedTruncated.
    updated: EPOCH_FRACTIONAL_S,
    updatedReal: true,
  },
];

/** Row ids of the three opt-in drift rows, in insertion order. */
export const BAD_ROW_IDS = {
  seconds: 'u_bad_seconds',
  realToken: 'u_bad_real_token',
  noDesignator: 'u_bad_no_designator',
} as const;

const BAD_ROWS: UsageSpec[] = [
  {
    id: BAD_ROW_IDS.seconds,
    sessionId: 'ses_bad_seconds',
    model: 'llm-nu',
    input: 1,
    output: 1,
    requestCount: 1,
    created: '2026-11-26T12:00:00Z',
    // Epoch seconds, not millis: unresolvable — US-24 skips the row with a
    // numeric signal rather than landing it in 1970.
    updated: 1_770_000_000,
  },
  {
    id: BAD_ROW_IDS.realToken,
    sessionId: 'ses_bad_real_token',
    model: 'llm-xi',
    input: 1.5,
    output: 2,
    requestCount: 1,
    created: '2026-11-26T12:10:00Z',
    updated: '2026-11-26T12:10:00Z',
  },
  {
    id: BAD_ROW_IDS.noDesignator,
    sessionId: 'ses_bad_no_designator',
    model: 'llm-omicron',
    input: 3,
    output: 3,
    requestCount: 1,
    created: '2026-11-26T12:20:00Z',
    updated: '2026-11-26 12:20:00',
  },
];

/** Sessions backing the drift rows (they are opt-in, so they are added on demand). */
const BAD_SESSION_IDS = ['ses_bad_seconds', 'ses_bad_real_token', 'ses_bad_no_designator'];

/**
 * US-24 AC-3/AC-4: rows whose PREFERRED instant (time_updated) is unresolvable
 * while time_created is valid. Presence-preference means these are skipped and
 * tallied, never silently imported on the sibling's value. The designator-less
 * text carries the marker bait INSIDE the instant value (AC-4 byte scan).
 */
export const BAD_INSTANT_IDS = {
  text: 'u_bad_i_text',
  seconds: 'u_bad_i_seconds',
  blob: 'u_bad_i_blob',
  first: 'u_bad_i_first',
  /**
   * US-25: the below-MIN_EPOCH_SECONDS skip pin. A plain number below the
   * epoch-seconds floor stays unresolvable (the merged "before 1973" throw),
   * which keeps this variant's skip-path pin alive once u_bad_i_seconds
   * resolves into the epoch-seconds band.
   */
  subFloor: 'u_bad_i_subfloor',
} as const;

const BAD_INSTANT_SESSION_IDS = [
  'ses_bad_inst_1',
  'ses_bad_inst_2',
  'ses_bad_inst_3',
  'ses_bad_inst_4',
];

function badInstantRows(marker: string): UsageSpec[] {
  return [
    {
      id: BAD_INSTANT_IDS.text,
      sessionId: 'ses_bad_inst_1',
      model: 'llm-nu',
      input: 1,
      output: 1,
      requestCount: 1,
      created: '2026-11-26T11:00:00Z',
      updated: `2026-11-26 11:00:00 ${marker}`,
    },
    {
      id: BAD_INSTANT_IDS.seconds,
      sessionId: 'ses_bad_inst_2',
      model: 'llm-xi',
      input: 2,
      output: 2,
      requestCount: 1,
      created: '2026-11-26T11:10:00Z',
      // US-25: this epoch-seconds-magnitude value WITH a fraction now
      // RESOLVES (scaled to 2026-02-02T02:40:00.500Z), so the canonical run
      // window-excludes it rather than skipping it — the flipped row of AC-3.
      updated: 1_770_000_000.5,
    },
    {
      id: BAD_INSTANT_IDS.blob,
      sessionId: 'ses_bad_inst_3',
      model: 'llm-omicron',
      input: 3,
      output: 3,
      requestCount: 1,
      created: '2026-11-26T11:20:00Z',
      updated: Buffer.from('not-an-instant'),
    },
    {
      id: BAD_INSTANT_IDS.subFloor,
      sessionId: 'ses_bad_inst_4',
      model: 'llm-nu',
      input: 4,
      output: 4,
      requestCount: 1,
      created: '2026-11-26T11:40:00Z',
      // US-25: a plain number below MIN_EPOCH_SECONDS stays unresolvable
      // (the merged anti-1970 guard), keeping this variant's skip-path pin.
      updated: 1.5,
    },
  ];
}

/** The defect-2 scenario: the physically FIRST row carries an unresolvable instant. */
function badFirstInstantRow(marker: string): UsageSpec {
  return {
    id: BAD_INSTANT_IDS.first,
    sessionId: 'ses_bad_inst_first',
    model: 'llm-pi',
    input: 4,
    output: 4,
    requestCount: 1,
    created: '2026-11-26T11:30:00Z',
    updated: `2026-11-26 11:30:00 ${marker}`,
  };
}

/** The whole-column fail-closed text: designator-less, marker bait inside. */
function unusableInstantText(marker: string): string {
  return `2026-11-26 09:00:00 ${marker}`;
}

const BULK_SESSION_ID = 'ses_bulk';
const BULK_BASE_MS = Date.parse('2026-11-27T00:00:00Z');
const BULK_MODELS = ['llm-bulk-a', 'llm-bulk-b', 'llm-bulk-c'];
const BULK_TOKEN_INPUT = 500;
const BULK_TOKEN_OUTPUT = 300;

/** Expected stored values per handcrafted usage row id (single source of truth for tests). */
export interface ExpectedRow {
  dayLocal: string;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  model: string;
  taskType: string;
  /** How usage_event.source_id was produced. */
  idKind: 'natural' | 'derived';
  /** Whether the row's first and last activity fall on different local days. */
  straddlesMidnight?: boolean;
  /** Exact stored instant (US-24 pins the REAL rows millisecond-for-millisecond). */
  occurredAtUtc?: string;
  /**
   * US-26: the billing-like column value of a derived-id row, so a test can
   * rebuild its widened source id. Undefined means the column is NULL.
   */
  billing?: string | null;
  /** US-26: the task-like column value of a derived-id row, same purpose. */
  task?: string | null;
}

export const EXPECTED_ROWS: Record<string, ExpectedRow> = {
  u_cross_alpha: {
    dayLocal: '2026-11-26',
    inputTokens: 100,
    outputTokens: 300,
    promptCount: 3,
    model: 'llm-alpha',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  // id-less row of ses_cross (the second model row of the midnight-crossing session)
  'ses_cross|llm-beta': {
    dayLocal: '2026-11-27',
    inputTokens: 200,
    outputTokens: 400,
    promptCount: 2,
    model: 'acme/llm-beta',
    taskType: 'Uncategorised',
    idKind: 'derived',
    straddlesMidnight: true,
    // The provider column value is now part of the widened basis (US-26).
    billing: 'acme',
    task: null,
  },
  u_task_in: {
    dayLocal: '2026-11-26',
    inputTokens: 50,
    outputTokens: 150,
    promptCount: 1,
    model: 'llm-gamma',
    taskType: 'Coding/implementation',
    idKind: 'natural',
  },
  u_task_out: {
    dayLocal: '2026-11-26',
    inputTokens: 60,
    outputTokens: 160,
    promptCount: 2,
    model: 'llm-gamma',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_task_rule: {
    dayLocal: '2026-11-26',
    inputTokens: 70,
    outputTokens: 170,
    promptCount: 4,
    model: 'llm-delta',
    taskType: 'Coding/implementation',
    idKind: 'natural',
  },
  // the folded ses_dup row: both rows share the full widened basis (the same
  // task-column value, no billing value), so the single derived: row is the
  // foldMapped combination — tokens and prompt_count SUMMED, later
  // instant kept, metadata from the last row read (US-26, superseding the
  // merged last-read-wins values 80/90; US-27 turns the prompt figure into
  // the two rows' sum).
  'ses_dup|llm-epsilon': {
    dayLocal: '2026-11-26',
    inputTokens: 90,
    outputTokens: 110,
    // US-27: the fold sums the count-column values (1 + 5); last-read was 5.
    promptCount: 6,
    model: 'llm-epsilon',
    taskType: 'Uncategorised',
    idKind: 'derived',
    occurredAtUtc: '2026-11-26T06:00:00Z',
    billing: null,
    task: DUP_TASK_BAIT,
  },
  u_breakdown: {
    dayLocal: '2026-11-26',
    inputTokens: 100,
    outputTokens: 40,
    promptCount: 2,
    model: 'llm-zeta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_breakdown_only: {
    dayLocal: '2026-11-26',
    inputTokens: 0,
    outputTokens: 40,
    promptCount: 1,
    model: 'llm-eta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_nocount: {
    dayLocal: '2026-11-26',
    inputTokens: 20,
    outputTokens: 30,
    promptCount: 1,
    model: 'llm-theta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_count: {
    dayLocal: '2026-11-26',
    inputTokens: 25,
    outputTokens: 35,
    promptCount: 7,
    model: 'llm-iota',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_prov_plain: {
    dayLocal: '2026-11-26',
    inputTokens: 5,
    outputTokens: 6,
    promptCount: 1,
    model: 'acme/llm-x',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_prov_desc: {
    dayLocal: '2026-11-26',
    inputTokens: 7,
    outputTokens: 8,
    promptCount: 1,
    model: 'vend/llm-y',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_brace: {
    dayLocal: '2026-11-26',
    inputTokens: 9,
    outputTokens: 9,
    promptCount: 1,
    model: 'unknown',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_edge_since: {
    dayLocal: '2026-11-24',
    inputTokens: 1,
    outputTokens: 2,
    promptCount: 1,
    model: 'llm-kappa',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_nosess: {
    dayLocal: '2026-11-26',
    inputTokens: 12,
    outputTokens: 13,
    promptCount: 1,
    model: 'llm-mu',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  // --- US-24 AC-1/AC-2: the two REAL pins with their exact stored instants. --
  [REAL_INSTANT_IDS.integral]: {
    dayLocal: '2026-11-27',
    inputTokens: 11,
    outputTokens: 22,
    promptCount: 2,
    model: 'llm-pi',
    taskType: 'Uncategorised',
    idKind: 'natural',
    occurredAtUtc: '2026-11-26T16:00:00.000Z',
  },
  [REAL_INSTANT_IDS.fractional]: {
    dayLocal: '2026-11-26',
    inputTokens: 12,
    outputTokens: 24,
    promptCount: 1,
    model: 'llm-rho',
    taskType: 'Uncategorised',
    idKind: 'natural',
    occurredAtUtc: '2026-11-26T15:59:59.400Z',
  },
  // --- US-25 AC-2: the two epoch-seconds pins with their rescaled instants. --
  [EPOCH_SECONDS_INSTANT_IDS.integral]: {
    dayLocal: '2026-11-27',
    inputTokens: 13,
    outputTokens: 26,
    promptCount: 2,
    model: 'llm-sigma',
    taskType: 'Uncategorised',
    idKind: 'natural',
    occurredAtUtc: '2026-11-26T18:00:00.000Z',
  },
  [EPOCH_SECONDS_INSTANT_IDS.fractional]: {
    dayLocal: '2026-11-26',
    inputTokens: 14,
    outputTokens: 28,
    promptCount: 1,
    model: 'llm-tau',
    taskType: 'Uncategorised',
    idKind: 'natural',
    occurredAtUtc: '2026-11-26T15:59:59.400Z',
  },
};

/** Rows the canonical window excludes or skips (never written). */
export const EXCLUDED_ROW_IDS = ['u_edge_until', 'u_old', 'u_rollup'] as const;

/** The opencode rows written when both tools share one fixture file. */
export const OPENCODE_TABLE_COUNTS = { sessions: 1, messages: 2, events: 2 };

function contentText(marker: string, what: string): string {
  return `[${marker}] generated ${what} — never leaves the adapter`;
}

/** Value physically bound for a usage id column. */
function idBinding(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'number' && Number.isInteger(value)) {
    return BigInt(value);
  }
  return value;
}

/**
 * Merge key of a row: its natural id, else the widened derived-id basis key
 * (US-26) — `${sessionId}|${model}` plus the labelled `b=`/`t=` segments. The
 * segments come from the imported `deriveGrainSegment`, never a re-implementation,
 * so the builder's facts and the adapter's ids cannot drift apart: two rows the
 * adapter folds share a key, and two rows it yields separately never do.
 */
function mergeKey(row: UsageSpec): string {
  if (row.id !== null) {
    return row.id;
  }
  let key = `${row.sessionId}|${row.model ?? ''}`;
  const billing = deriveGrainSegment(row.provider ?? null);
  if (billing !== null) {
    key += `|b=${billing}`;
  }
  const task = deriveGrainSegment(row.task ?? null);
  if (task !== null) {
    key += `|t=${task}`;
  }
  return key;
}

function usableModel(row: UsageSpec): boolean {
  return typeof row.model === 'string' && row.model.trim() !== '';
}

/**
 * Mirror of the parser's instant resolution (US-25 widened accept-set) so the
 * builder's facts are DERIVED from the rows it physically wrote, never
 * hand-copied: `ms` is the whole-millisecond instant the adapter stores (null
 * when the value is unresolvable — skipped, never yielded), `truncated`/
 * `rescaled` are the parser's two drift flags (same arithmetic as
 * toInstantParts, decisions D-1/D-2: truncate → band → scale → truncate).
 */
function resolveFixtureInstant(row: UsageSpec): {
  ms: number | null;
  truncated: boolean;
  rescaled: boolean;
} {
  const value = row.updated ?? row.created;
  const raw = typeof value === 'bigint' ? Number(value) : value;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ms: null, truncated: false, rescaled: false };
    }
    const trunc = Math.trunc(raw);
    if (trunc >= MIN_EPOCH_MILLIS) {
      return { ms: trunc, truncated: trunc !== raw, rescaled: false };
    }
    if (trunc >= MIN_EPOCH_SECONDS && trunc < MIN_EPOCH_MILLIS) {
      const ms = Math.trunc(raw * 1000);
      return { ms, truncated: ms !== raw * 1000, rescaled: true };
    }
    return { ms: null, truncated: false, rescaled: false };
  }
  if (typeof raw === 'string' && UTC_DESIGNATOR.test(raw) && !Number.isNaN(Date.parse(raw))) {
    return { ms: Date.parse(raw), truncated: false, rescaled: false };
  }
  return { ms: null, truncated: false, rescaled: false };
}

/** An ISO-8601 instant with an explicit UTC designator (mirror of the parser). */
const UTC_DESIGNATOR = /\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The whole-millisecond instant the adapter resolves, or NaN if unresolvable. */
function rowInstantMs(row: UsageSpec): number {
  const resolved = resolveFixtureInstant(row);
  return resolved.ms === null ? Number.NaN : resolved.ms;
}

const inWindow = (row: UsageSpec): boolean => {
  const at = rowInstantMs(row);
  return at >= Date.parse(CANONICAL_AGENT_WINDOW.sinceUtc) && at < Date.parse(CANONICAL_AGENT_WINDOW.untilUtc);
};

/** Counts of the handcrafted set the canonical window turns into events. */
function handcraftedCounts(rows: readonly UsageSpec[]): {
  inWindowRows: number;
  expectedSkipped: number;
  expectedEvents: number;
  expectedFolded: number;
} {
  const visible = rows.filter(inWindow);
  const usable = visible.filter(usableModel);
  const keys = usable.map(mergeKey);
  const distinct = new Set(keys).size;
  return {
    inWindowRows: usable.length,
    expectedSkipped: visible.length - usable.length,
    expectedEvents: distinct,
    // US-26: the rows the settled grain folds into an already-seen id — the
    // in-window usable rows minus the distinct full bases they yield.
    expectedFolded: usable.length - distinct,
  };
}

/**
 * Build the generated fixture. Returns what was physically written plus the
 * counts the canonical run must produce, so tests assert against facts.
 */
export function writeAgentToolFixture(options: AgentToolFixtureOptions): AgentToolFixtureInfo {
  const marker = options.marker ?? AGENT_FIXTURE_MARKER;
  // US-27: the exact physical count columns this build gains, in table order.
  // The canonical default keeps the merged DDL and bindings byte-identical.
  const countColumns = options.countColumns ?? ['request_count'];
  for (const name of countColumns) {
    if (!COUNT_COLUMN_NAME.test(name)) {
      throw new Error('count column is not a plain SQL name');
    }
  }
  if (new Set(countColumns.map((name) => name.toLowerCase())).size !== countColumns.length) {
    throw new Error('count columns must be distinct');
  }
  // The @count<n> bindings match the DDL exactly: the row's requestCount value
  // lands in the FIRST listed column, and a later column receives
  // requestCount + 100 x its position (a second column therefore carries
  // requestCount + 100 — a distinct, deterministic value so the chain winner
  // is observable). Non-numeric values pass through unchanged.
  const countBindings = (requestCount: unknown): Record<string, unknown> => {
    const bindings: Record<string, unknown> = {};
    countColumns.forEach((_, index) => {
      const value =
        index === 0 || typeof requestCount !== 'number' || !Number.isFinite(requestCount)
          ? requestCount
          : requestCount + 100 * index;
      bindings[`count${index}`] = idBinding(value);
    });
    return bindings;
  };
  const countColumnSql = countColumns.map((name) => `${name}, `).join('');
  const countParamSql = countColumns.map((_, index) => `@count${index}, `).join('');
  const dir = options.dir;
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, options.fileName ?? 'agent-tool.db');
  fs.rmSync(dbPath, { force: true });

  const sessions = SESSIONS.slice();
  if (options.withBadRows === true) {
    for (const id of BAD_SESSION_IDS) {
      sessions.push(mkSession(id, { workingDirectory: AGENT_FIXTURE_DIRS.delta }));
    }
  }
  if (options.withBadInstants === true) {
    for (const id of BAD_INSTANT_SESSION_IDS) {
      sessions.push(mkSession(id, { workingDirectory: AGENT_FIXTURE_DIRS.delta }));
    }
  }
  if (options.withFirstBadInstant === true) {
    sessions.push(mkSession('ses_bad_inst_first', { workingDirectory: AGENT_FIXTURE_DIRS.delta }));
  }
  const usageRows: UsageSpec[] = USAGE_ROWS.slice();
  if (options.withBadRows === true) {
    usageRows.push(...BAD_ROWS);
  }
  if (options.withBadInstants === true) {
    usageRows.push(...badInstantRows(marker));
  }
  if (options.withFirstBadInstant === true) {
    // Physically first: the lowest rowid, so the read loop meets it before any
    // good row (the US-17 defect-2 scenario, now a skip).
    usageRows.unshift(badFirstInstantRow(marker));
  }
  const bulkRowsList = bulkRows(options.usageCount ?? 0);
  usageRows.push(...bulkRowsList);

  // The rows the canonical window maps: the handcrafted set plus the bulk rows,
  // never the opt-in drift or bad-instant rows. allInstantsUnusable rewrites
  // every instant (copies — the module-level rows are shared between builds).
  const unusable = (row: UsageSpec): UsageSpec => ({
    ...row,
    created: null,
    updated: unusableInstantText(marker),
    updatedReal: undefined,
  });
  let countable = USAGE_ROWS.concat(bulkRowsList);
  if (options.allInstantsUnusable === true) {
    for (const [index, row] of usageRows.entries()) {
      usageRows[index] = unusable(row);
    }
    countable = USAGE_ROWS.map(unusable).concat(bulkRowsList.map(unusable));
  }
  // US-25: allEpochSeconds is the mirror — every resolvable row's preferred
  // instant is rewritten to <its resolved millisecond value> / 1000 and bound
  // CAST(? AS REAL), so the whole column is physically REAL epoch seconds
  // inside the window. The resolved millisecond is Date.parse(text) for the
  // ISO rows, the numeric value AS-IS for the millisecond pins (its
  // sub-millisecond fraction must survive the rewrite to be lost on the
  // scale — the design's derived expectedTruncated = 1), and the parser's own
  // stored instant for the two band pins (a band value is never re-divided:
  // that would drop it below the floor). Rows whose instant is unresolvable
  // keep their value (this variant is not exercised with the bad-row
  // opt-ins). Not combined with allInstantsUnusable: the two rewrites
  // contradict each other.
  const toEpochSeconds = (row: UsageSpec): UsageSpec => {
    const value = row.updated ?? row.created;
    const raw = typeof value === 'bigint' ? Number(value) : value;
    let ms: number;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const trunc = Math.trunc(raw);
      ms = trunc >= MIN_EPOCH_MILLIS ? raw : Math.trunc(raw * 1000);
    } else if (
      typeof raw === 'string' &&
      UTC_DESIGNATOR.test(raw) &&
      !Number.isNaN(Date.parse(raw))
    ) {
      ms = Date.parse(raw);
    } else {
      return row;
    }
    return { ...row, updated: ms / 1000, updatedReal: true };
  };
  if (options.allEpochSeconds === true) {
    for (const [index, row] of usageRows.entries()) {
      usageRows[index] = toEpochSeconds(row);
    }
    countable = countable.map(toEpochSeconds);
  }

  const db = new Database(dbPath);
  let decoyPath = '';
  try {
    db.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        working_directory TEXT,
        repository TEXT,
        source TEXT,
        profile TEXT,
        agent TEXT,
        tool_names TEXT,
        title TEXT,
        note TEXT
      );
      CREATE TABLE session_model_usage (
        id TEXT,
        session_id TEXT NOT NULL,
        model TEXT,
        provider TEXT,
        task TEXT,
        input_tokens INTEGER,
        cached_input_tokens INTEGER,
        reasoning_input_tokens INTEGER,
        output_tokens INTEGER,
        ${countColumns.map((name) => `${name} INTEGER,`).join('\n        ')}
        time_created,
        time_updated,
        prompt TEXT,
        response TEXT,
        content TEXT,
        summary TEXT,
        note TEXT
      );
    `);

    // The decoy is a real generated database whose path is stored as a session
    // working directory: the adapter must treat it as data and never open it.
    decoyPath = path.join(dir, 'decoy.db');
    fs.rmSync(decoyPath, { force: true });
    const decoy = new Database(decoyPath);
    try {
      decoy.exec('CREATE TABLE decoy_values (k TEXT, v TEXT);');
      decoy.prepare('INSERT INTO decoy_values (k, v) VALUES (?, ?)').run('marker', marker);
    } finally {
      decoy.close();
    }

    const insertSession = db.prepare(
      `INSERT INTO sessions (id, working_directory, repository, source, profile, agent, tool_names,
                             title, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertUsage = db.prepare(
      `INSERT INTO session_model_usage (id, session_id, model, provider, task, input_tokens,
                                        cached_input_tokens, reasoning_input_tokens, output_tokens,
                                        ${countColumnSql}time_created, time_updated,
                                        prompt, response, content, summary, note)
       VALUES (@id, @sessionId, @model, @provider, @task, @input, @cached, @reasoning, @output,
               ${countParamSql}@created, @updated, @prompt, @response, @content, @summary, @note)`,
    );
    // US-24: CAST pins REAL storage even for an integral value (an ordinary
    // integer binding would store INTEGER, which the widened parser would
    // accept for the wrong reason).
    const insertUsageReal = db.prepare(
      `INSERT INTO session_model_usage (id, session_id, model, provider, task, input_tokens,
                                        cached_input_tokens, reasoning_input_tokens, output_tokens,
                                        ${countColumnSql}time_created, time_updated,
                                        prompt, response, content, summary, note)
       VALUES (@id, @sessionId, @model, @provider, @task, @input, @cached, @reasoning, @output,
               ${countParamSql}@created, CAST(@updated AS REAL), @prompt, @response, @content,
               @summary, @note)`,
    );

    const writeAll = db.transaction(() => {
      for (const session of sessions) {
        const workingDirectory =
          session.workingDirectory === '<decoy>' ? decoyPath : session.workingDirectory;
        insertSession.run(
          session.id,
          workingDirectory,
          session.repository,
          session.source,
          session.profile,
          session.agent,
          session.toolNames,
          contentText(marker, `session title for ${session.id}`),
          contentText(marker, `session note for ${session.id}`),
        );
      }

      for (const row of usageRows) {
        const model = row.model === '<marker-in-model>' ? badParseModelText(marker) : row.model;
        const params = {
          id: row.id,
          sessionId: row.sessionId,
          model,
          provider: row.provider ?? null,
          task: row.task ?? null,
          input: idBinding(row.input),
          cached: idBinding(row.cached),
          reasoning: idBinding(row.reasoning),
          output: idBinding(row.output),
          ...countBindings(row.requestCount),
          created: idBinding(row.created),
          updated: idBinding(row.updated),
          prompt: contentText(marker, `prompt text for ${row.id ?? row.sessionId}`),
          response: contentText(marker, `response text for ${row.id ?? row.sessionId}`),
          content: contentText(marker, `content for ${row.id ?? row.sessionId}`),
          summary: contentText(marker, `summary for ${row.id ?? row.sessionId}`),
          note: contentText(marker, `usage note for ${row.id ?? row.sessionId}`),
        };
        if (row.updatedReal === true) {
          insertUsageReal.run({ ...params, updated: row.updated });
        } else {
          insertUsage.run(params);
        }
      }

      if (options.withOpencodeTables === true) {
        writeOpencodeTables(db, marker);
      }
    });
    writeAll();

    const counts = handcraftedCounts(countable);
    // US-25: the two drift facts are DERIVED from the rows this build yielded
    // (in-window, usable-model, last read wins per merge key — the same
    // merge-aware basis the adapter counts its instant signals from), never
    // hand-copied: expectedTruncated counts the yielded rows whose stored
    // instant differs from the value the source carried (u_real_fractional +
    // u_epoch_fractional on every build that yields rows, the fraction-losing
    // rewrites under allEpochSeconds, none under allInstantsUnusable), and
    // expectedRescaled counts the yielded rows resolved from the
    // epoch-seconds band.
    // US-26: the yielded entries are the DISTINCT FULL BASES this build yields
    // (mergeKey now carries the b=/t= segments), and each entry's two drift
    // flags are the OR of the rows folded into it — the same merge-aware basis,
    // with the same OR semantics, the adapter counts its signals from.
    const yieldedByMergeKey = new Map<string, { truncated: boolean; rescaled: boolean }>();
    for (const row of countable) {
      if (!inWindow(row) || !usableModel(row)) {
        continue;
      }
      const key = mergeKey(row);
      const resolved = resolveFixtureInstant(row);
      const held = yieldedByMergeKey.get(key);
      if (held === undefined) {
        yieldedByMergeKey.set(key, { truncated: resolved.truncated, rescaled: resolved.rescaled });
      } else {
        held.truncated = held.truncated || resolved.truncated;
        held.rescaled = held.rescaled || resolved.rescaled;
      }
    }
    const yielded = [...yieldedByMergeKey.values()];
    const expectedTruncated = yielded.filter((entry) => entry.truncated).length;
    const expectedRescaled = yielded.filter((entry) => entry.rescaled).length;
    // The unresolved tally names the unresolvable-preferred rows this build
    // physically wrote, counted at any window (the opt-in drift rows included,
    // whose withBadRows run still aborts on the REAL-token row before the
    // counters matter). US-25 shifts: u_bad_seconds and u_bad_i_seconds now
    // RESOLVE (to February 2026, outside the canonical window) and leave the
    // tally; u_bad_i_subfloor (1.5) keeps the below-floor skip pin.
    const expectedUnresolved = usageRows.filter(
      (row) => resolveFixtureInstant(row).ms === null,
    ).length;
    return {
      dbPath,
      decoyPath,
      usageRows: usageRows.length,
      sessions: sessions.length,
      inWindowRows: counts.inWindowRows,
      expectedSkipped: counts.expectedSkipped,
      expectedEvents: counts.expectedEvents,
      expectedTruncated,
      expectedRescaled,
      expectedUnresolved,
      expectedFolded: counts.expectedFolded,
      opencodeMessages: options.withOpencodeTables === true ? OPENCODE_TABLE_COUNTS.messages : 0,
    };
  } finally {
    db.close();
  }
}

/** Bulk rows, mirroring the insert loop so counts and facts cannot drift apart. */
function bulkRows(count: number): UsageSpec[] {
  const rows: UsageSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    const updated = new Date(BULK_BASE_MS - i * 1000).toISOString();
    const created = new Date(BULK_BASE_MS - i * 1000 - 30_000).toISOString();
    rows.push({
      id: `bulk-${i}`,
      sessionId: BULK_SESSION_ID,
      model: BULK_MODELS[i % BULK_MODELS.length],
      input: i % BULK_TOKEN_INPUT,
      output: i % BULK_TOKEN_OUTPUT,
      requestCount: 1 + (i % 3),
      created,
      updated,
    });
  }
  return rows;
}

/**
 * Unterminated JSON descriptor carrying the marker inside: normaliseModel must
 * fall back and the brace guard must keep the raw text out of the database.
 */
export function badParseModelText(marker: string): string {
  return `{"id":"llm-y","providerID":"vend","note":"${marker}"`;
}

/** Minimal opencode tables in the same file, for the one-file coexistence test. */
function writeOpencodeTables(db: Database.Database, marker: string): void {
  db.exec(`
    CREATE TABLE session_v2 (
      id TEXT PRIMARY KEY,
      directory TEXT,
      agent TEXT,
      model TEXT,
      time_created
    );
    CREATE TABLE session_message (
      id TEXT,
      session_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('user', 'assistant')),
      time_created,
      data TEXT NOT NULL
    );
  `);
  db.prepare(
    'INSERT INTO session_v2 (id, directory, agent, model, time_created) VALUES (?, ?, ?, ?, ?)',
  ).run('oc_ses_1', AGENT_FIXTURE_DIRS.alphaSrc, 'build', 'glm-4.6', '2026-11-26T13:00:00Z');
  const insertMessage = db.prepare(
    'INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?)',
  );
  insertMessage.run(
    'oc_msg_1',
    'oc_ses_1',
    'user',
    '2026-11-26T13:00:00Z',
    JSON.stringify({ agent: 'build', text: contentText(marker, 'opencode prompt') }),
  );
  insertMessage.run(
    'oc_msg_2',
    'oc_ses_1',
    'assistant',
    BigInt(Date.UTC(2026, 10, 26, 13, 1, 0)),
    JSON.stringify({
      model: 'glm-4.6',
      tokens: { input: 40, output: 120 },
      text: contentText(marker, 'opencode response'),
    }),
  );
}
