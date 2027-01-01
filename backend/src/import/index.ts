/**
 * Public contract for the US-2 ingestion core. US-3/US-4/US-17/US-18 import
 * everything from this single entry point.
 */
export type { RawUsageRecord, UsageEvent } from './types';
export { DEFAULT_TIMEZONE, DayConversionError, toDayLocal } from './dayLocal';
export {
  TaskRulesConfigError,
  defaultTaskRulesConfigPath,
  loadTaskRulesConfig,
  validateTaskRulesConfig,
} from './taskRules';
export type { TaskRule, TaskRulesConfig } from './taskRules';
export { UNCATEGORISED, classify, ruleMatches } from './classifier';
export {
  AdapterRegistryError,
  clearToolAdapters,
  getToolAdapter,
  listToolNames,
  registerToolAdapter,
} from './adapter';
export type { ToolAdapter } from './adapter';
export { toUsageEvent } from './normalize';
export {
  initActivitySchema,
  openActivityDb,
  upsertUsageEvents,
} from './activityDb';
export type { ActivityDbOptions, UpsertResult } from './activityDb';
export {
  DEFAULT_WINDOW_DAYS,
  computeWindow,
  runImport,
  sanitizeRunError,
} from './runImport';
export type { ImportRunOptions, ImportRunSummary, ImportWindow } from './runImport';
export { copySourceDatabase } from './sourceCopy';
export type { SourceCopy } from './sourceCopy';
export {
  OPENCODE_TOOL,
  OpenCodeAdapter,
  OpenCodeAdapterError,
} from './adapters/opencodeAdapter';
export {
  AGENT_TOOL,
  deriveSourceId,
  mapRow,
  resolveTaskType,
  toInstantIso,
} from './adapters/agentToolMap';
export type { MappedRow, SessionRow, UsageField, UsageRow } from './adapters/agentToolMap';
export {
  AgentToolAdapter,
  AgentToolAdapterError,
  buildSourceQuery,
  resolveSourceSchema,
} from './adapters/agentToolAdapter';
export type {
  AgentToolAdapterOptions,
  ResolvedSchema,
  SessionField,
} from './adapters/agentToolAdapter';
export {
  CHAT_TOOL,
  ChatToolMapError,
  INPUT_CACHE_KEYS,
  INPUT_USAGE_KEYS,
  OUTPUT_USAGE_KEYS,
  classifyUsage,
  deriveSourceId as deriveChatSourceId,
  describeRow,
  describeValue,
  mapRow as mapChatRow,
  parseUsageObject,
  resolveModel,
  resolvePromptCount,
  resolveUsageTokens,
} from './adapters/chatToolMap';
export type { ChatGrainExtra, ChatRow, UsageFate } from './adapters/chatToolMap';
export {
  ChatToolAdapter,
  ChatToolAdapterError,
  buildSourceQuery as buildChatSourceQuery,
  resolveSourceSchema as resolveChatSourceSchema,
} from './adapters/chatToolAdapter';
export type { ChatToolAdapterOptions } from './adapters/chatToolAdapter';
