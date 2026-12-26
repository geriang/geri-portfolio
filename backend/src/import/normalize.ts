import { classify } from './classifier';
import { toDayLocal } from './dayLocal';
import { TaskRulesConfig } from './taskRules';
import { RawUsageRecord, UsageEvent } from './types';

/**
 * Compose a RawUsageRecord + tool + rules config into the usage_event row
 * shape: fills tool, dayLocal (via the config timezone unless overridden)
 * and taskType (first-match-wins classifier).
 *
 * US-17: a record may carry a precomputed `taskType` (see types.ts). It is
 * accepted only after re-checking it against THIS run's configured list, so the
 * single decision point below stays the only gate on stored task types; an
 * off-list preset falls through to the classifier unchanged.
 */
export function toUsageEvent(
  record: RawUsageRecord,
  tool: string,
  config: TaskRulesConfig,
  timeZone?: string,
): UsageEvent {
  const preset = record.taskType;
  return {
    tool,
    sourceId: record.sourceId,
    occurredAtUtc: record.occurredAtUtc,
    dayLocal: toDayLocal(record.occurredAtUtc, timeZone ?? config.timezone),
    inputTokens: record.inputTokens,
    outputTokens: record.outputTokens,
    promptCount: record.promptCount,
    model: record.model,
    taskType:
      typeof preset === 'string' && config.taskTypes.includes(preset)
        ? preset
        : classify(record.metadata, config),
  };
}
