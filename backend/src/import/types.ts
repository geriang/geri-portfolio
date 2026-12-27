/**
 * Shared data shapes for the usage ingestion core (US-2).
 * Contract between adapters, the classifier, the importer and storage.
 */

export interface RawUsageRecord {
  /** Stable per-tool record id; UNIQUE(tool, source_id) key. */
  sourceId: string;
  /** ISO 8601 with explicit UTC designator, e.g. "2026-11-26T15:59:59Z". */
  occurredAtUtc: string;
  /** integer >= 0 */
  inputTokens: number;
  /** integer >= 0 */
  outputTokens: number;
  /** integer >= 0 (0 for assistant-side records, e.g.) */
  promptCount: number;
  /** model name, stored and shown (BR-5). */
  model: string;
  /**
   * Classifier input only (agent, command, directory, title keywords);
   * MUST NOT contain prompt or response text (BR-1); never stored.
   */
  metadata: Record<string, string>;
  /**
   * US-17: optional adapter-precomputed task type, for a tool whose own task
   * column names one of the configured task types. `toUsageEvent` honours it
   * only when the value is a member of `config.taskTypes` and otherwise
   * classifies as before, so this field can never bypass the ADR-4 rules or
   * store a task type outside the owner's fixed list (BR-6, FR-14). Adapters
   * that precompute it must run the rules first and use the config's own
   * spelling of the value, never the source string.
   */
  taskType?: string;
}

export interface UsageEvent {
  tool: string;
  sourceId: string;
  occurredAtUtc: string;
  /** YYYY-MM-DD, Asia/Singapore (BR-4). */
  dayLocal: string;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  model: string;
  /** One of config.taskTypes. */
  taskType: string;
}
