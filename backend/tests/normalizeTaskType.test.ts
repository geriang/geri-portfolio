import { toUsageEvent } from '../src/import/normalize';
import { classify } from '../src/import/classifier';
import { loadTaskRulesConfig, TaskRulesConfig } from '../src/import/taskRules';
import { RawUsageRecord } from '../src/import/types';
import { AGENT_TOOL } from '../src/import/adapters/agentToolMap';

/**
 * US-17 contract tests for the one additive change to the shared US-2 shape:
 * RawUsageRecord.taskType. It is honoured only when it is a member of the
 * importing run's configured task type list, so it cannot bypass the ADR-4
 * rules or store a value outside the owner's fixed list (AC-6, BR-6, FR-14).
 * Records without the field — every US-2/US-3/US-23 adapter — must behave
 * exactly as before.
 */

const config = loadTaskRulesConfig();

function record(overrides: Partial<RawUsageRecord> = {}): RawUsageRecord {
  return {
    sourceId: 'src-1',
    occurredAtUtc: '2026-11-26T02:00:00Z',
    inputTokens: 10,
    outputTokens: 20,
    promptCount: 1,
    model: 'llm-x',
    metadata: {},
    ...overrides,
  };
}

const event = (overrides: Partial<RawUsageRecord> = {}, cfg: TaskRulesConfig = config) =>
  toUsageEvent(record(overrides), AGENT_TOOL, cfg);

describe('toUsageEvent honours a preset task type only for configured members', () => {
  test('a member preset is stored', () => {
    const usageEvent = event({ taskType: 'Review/testing' });
    expect(usageEvent.taskType).toBe('Review/testing');
    expect(config.taskTypes).toContain(usageEvent.taskType);
  });

  test('"Uncategorised" may be stated explicitly and matches the classifier result', () => {
    expect(event({ taskType: 'Uncategorised' }).taskType).toBe('Uncategorised');
    expect(event({ taskType: 'Uncategorised' }).taskType).toBe(classify({}, config));
  });

  test('an off-list preset falls through to the classifier', () => {
    const usageEvent = event({ taskType: 'internal-mode-7' });
    expect(usageEvent.taskType).toBe(classify({}, config));
    expect(usageEvent.taskType).not.toBe('internal-mode-7');
  });

  test('a non-string preset is ignored', () => {
    for (const preset of [42, true, null, [], {}]) {
      expect(event({ taskType: preset as unknown as string }).taskType).toBe(
        classify({}, config),
      );
    }
  });

  test('the stored value is the config string, not the source string', () => {
    // The adapter takes its preset from config.taskTypes; a lookalike with other
    // casing or padding is not a member and is therefore rejected.
    expect(event({ taskType: ' coding/implementation ' }).taskType).toBe('Uncategorised');
    expect(event({ taskType: 'Coding/Implementation' }).taskType).toBe('Uncategorised');
    const honoured = event({ taskType: config.taskTypes[0] });
    expect(honoured.taskType).toBe(config.taskTypes[0]);
    expect(honoured.taskType).toBe('Coding/implementation');
  });

  test('a preset is validated against THIS run\'s config, not the adapter\'s', () => {
    const narrowed: TaskRulesConfig = {
      ...config,
      taskTypes: ['Research/questions', 'Uncategorised'],
      rules: [],
    };
    // Not a member of the importing run's list any more, so it cannot be stored.
    expect(event({ taskType: 'Review/testing' }, narrowed).taskType).toBe('Uncategorised');
    expect(event({ taskType: 'Research/questions' }, narrowed).taskType).toBe(
      'Research/questions',
    );
  });
});

describe('toUsageEvent is unchanged for records without a preset', () => {
  test('rules still decide the task type', () => {
    const metadata = { agent: 'build', directory: '/fixture/projects/alpha/src' };
    const usageEvent = event({ metadata });
    expect(usageEvent.taskType).toBe('Coding/implementation');
    expect(usageEvent.taskType).toBe(classify(metadata, config));
  });

  test('an undeterminable record still lands in Uncategorised (FR-14)', () => {
    expect(event({ metadata: { task: 'internal-mode-7' } }).taskType).toBe('Uncategorised');
  });

  test('the other fields are copied through untouched', () => {
    const usageEvent = event({
      sourceId: 'derived:0123456789abcdef0123456789abcdef',
      occurredAtUtc: '2026-11-26T16:00:05Z',
      inputTokens: 100,
      outputTokens: 300,
      promptCount: 3,
      model: 'acme/llm-beta',
    });
    expect(usageEvent).toEqual({
      tool: AGENT_TOOL,
      sourceId: 'derived:0123456789abcdef0123456789abcdef',
      occurredAtUtc: '2026-11-26T16:00:05Z',
      dayLocal: '2026-11-27',
      inputTokens: 100,
      outputTokens: 300,
      promptCount: 3,
      model: 'acme/llm-beta',
      taskType: 'Uncategorised',
    });
  });

  test('the timeZone argument still overrides the config timezone', () => {
    expect(event({ occurredAtUtc: '2026-11-26T16:00:05Z' }, config).dayLocal).toBe('2026-11-27');
    expect(
      toUsageEvent(record({ occurredAtUtc: '2026-11-26T16:00:05Z' }), AGENT_TOOL, config, 'UTC')
        .dayLocal,
    ).toBe('2026-11-26');
  });
});
