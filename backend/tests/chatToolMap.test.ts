import crypto from 'crypto';
import {
  CHAT_TOOL,
  ChatRow,
  ChatToolMapError,
  INPUT_CACHE_KEYS,
  INPUT_USAGE_KEYS,
  OUTPUT_USAGE_KEYS,
  classifyUsage,
  deriveSourceId,
  mapRow,
  parseUsageObject,
  resolveModel,
  resolvePromptCount,
  resolveUsageTokens,
} from '../src/import/adapters/chatToolMap';
import { deriveSourceId as agentDeriveSourceId } from '../src/import/adapters/agentToolMap';
import { MODEL_FALLBACK } from '../src/import/modelNormalise';

/**
 * US-18 pure mapping-module tests (docs/design/US-18-chat-tool-adapter.md):
 * the D-T1 JSON-usage key-variant chains, the D-P1 prompt-count role rule,
 * the D-I1 per-message derived-id basis and the usage-column fate vocabulary
 * that drives D-U3. Nothing is mocked; every error line is checked for
 * TYPE-only content (NFR-5).
 */

const MARKER = 'MK-chat-content-9e2f7c14';
const LABEL = 'msg_test_row';

/** 2026-11-26T02:00:00Z as epoch seconds (the live BIGINT shape). */
const SECONDS = 1_795_658_400;
const SECONDS_ISO = '2026-11-26T02:00:00.000Z';

function chatRow(overrides: Partial<ChatRow> = {}): ChatRow {
  return {
    id: 'msg_test_row',
    chatId: 'cht_alpha',
    role: 'assistant',
    modelId: 'acme/llm-alpha',
    usage: '{"prompt_tokens":10,"completion_tokens":3}',
    createdAt: SECONDS,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ *
 * classifyUsage / parseUsageObject — the three fates
 * ------------------------------------------------------------------ */

describe('classifyUsage: the three fates of the usage column', () => {
  test('NULL/undefined is absent — the tolerated shape, never corruption evidence', () => {
    expect(classifyUsage(null)).toBe('absent');
    expect(classifyUsage(undefined)).toBe('absent');
  });

  test('plain-JSON-object text is ok', () => {
    expect(classifyUsage('{"prompt_tokens":1}')).toBe('ok');
    expect(classifyUsage('{}')).toBe('ok');
    expect(classifyUsage(' { "note" : "anything" } ')).toBe('ok');
  });

  test('bad text, BLOB, JSON scalar and JSON array are all unusable', () => {
    expect(classifyUsage(`not json: ${MARKER}`)).toBe('unusable');
    expect(classifyUsage('')).toBe('unusable');
    expect(classifyUsage('{"unterminated":')).toBe('unusable');
    expect(classifyUsage(Buffer.from('{"a":1}'))).toBe('unusable');
    expect(classifyUsage('42')).toBe('unusable');
    expect(classifyUsage('"a string"')).toBe('unusable');
    expect(classifyUsage('true')).toBe('unusable');
    expect(classifyUsage('null')).toBe('unusable');
    expect(classifyUsage('[1,2]')).toBe('unusable');
    expect(classifyUsage('[]')).toBe('unusable');
    expect(classifyUsage(42)).toBe('unusable');
    expect(classifyUsage(1.5)).toBe('unusable');
    expect(classifyUsage(true)).toBe('unusable');
    expect(classifyUsage({ already: 'parsed' })).toBe('unusable');
    expect(classifyUsage(['a'])).toBe('unusable');
  });
});

describe('parseUsageObject: returns the object, throws naming no values', () => {
  test('an ok value returns the parsed plain object', () => {
    expect(parseUsageObject('{"prompt_tokens":7,"x":{"y":1}}')).toEqual({
      prompt_tokens: 7,
      x: { y: 1 },
    });
  });

  test('a non-ok value throws naming the column and the TYPE only', () => {
    const boom = () => parseUsageObject(`not json: ${MARKER}`);
    expect(boom).toThrow(ChatToolMapError);
    try {
      parseUsageObject(`not json: ${MARKER}`);
      fail('expected a throw');
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain('usage');
      expect(message).toContain('string(len');
      expect(message).not.toContain(MARKER);
    }
  });
});

/* ------------------------------------------------------------------ *
 * resolveUsageTokens — D-T1 chains
 * ------------------------------------------------------------------ */

describe('the frozen D-T1 chains are pinned exactly', () => {
  test('the recorded key order', () => {
    expect(INPUT_USAGE_KEYS).toEqual(['prompt_tokens', 'input_tokens', 'prompt_eval_count', 'prompt_token']);
    expect(OUTPUT_USAGE_KEYS).toEqual([
      'completion_tokens',
      'output_tokens',
      'eval_count',
      'response_tokens',
      'response_token',
    ]);
    expect(INPUT_CACHE_KEYS).toEqual(['prompt_cache_hit_tokens', 'prompt_cache_miss_tokens']);
  });

  test('the ignored inventory keys appear in no chain', () => {
    const ignored = ['total_tokens', 'approximate_total', 'prompt_tokens_details', 'completion_tokens_details'];
    const chains = [...INPUT_USAGE_KEYS, ...OUTPUT_USAGE_KEYS, ...INPUT_CACHE_KEYS];
    for (const key of ignored) {
      expect(chains).not.toContain(key);
    }
  });
});

describe('resolveUsageTokens: both recorded key-set variants', () => {
  test('OpenAI-style row: chain keys win, the combined total and detail objects are ignored', () => {
    const usage = JSON.parse(
      '{"prompt_tokens":100,"completion_tokens":30,"total_tokens":130,' +
        '"prompt_tokens_details":{"cached_tokens":10},"completion_tokens_details":{"reasoning_tokens":5}}',
    );
    expect(resolveUsageTokens(usage, LABEL)).toEqual({ input: 100, output: 30, missing: false });
  });

  test('Ollama-style row: the eval keys win, the approximation flag is ignored', () => {
    const usage = JSON.parse('{"prompt_eval_count":200,"eval_count":50,"total_tokens":250,"approximate_total":1}');
    expect(resolveUsageTokens(usage, LABEL)).toEqual({ input: 200, output: 50, missing: false });
  });

  test('bare chain members resolve too (input_tokens / output_tokens)', () => {
    expect(resolveUsageTokens({ input_tokens: 12, output_tokens: 3 }, LABEL)).toEqual({
      input: 12,
      output: 3,
      missing: false,
    });
  });

  test('mixed shapes walk each chain in order — first usable key wins', () => {
    expect(resolveUsageTokens({ input_tokens: 5, prompt_eval_count: 900 }, LABEL)).toEqual({
      input: 5,
      output: 0,
      missing: false,
    });
    expect(resolveUsageTokens({ output_tokens: 6, response_tokens: 900 }, LABEL)).toEqual({
      input: 0,
      output: 6,
      missing: false,
    });
    expect(resolveUsageTokens({ response_tokens: 900, eval_count: 1 }, LABEL)).toEqual({
      input: 0,
      output: 1,
      missing: false,
    });
  });

  test('a chain candidate present with a NULL value is skipped, the chain continues', () => {
    expect(resolveUsageTokens({ prompt_tokens: null, prompt_eval_count: 7, completion_tokens: null, output_tokens: 2 }, LABEL)).toEqual(
      { input: 7, output: 2, missing: false },
    );
  });

  test('one-sided rows: the other side is 0 and the row is not token-missing', () => {
    expect(resolveUsageTokens({ prompt_tokens: 40 }, LABEL)).toEqual({ input: 40, output: 0, missing: false });
    expect(resolveUsageTokens({ eval_count: 9 }, LABEL)).toEqual({ input: 0, output: 9, missing: false });
  });

  test('an object with no chain key at all is the tolerated token-missing case', () => {
    expect(resolveUsageTokens({}, LABEL)).toEqual({ input: 0, output: 0, missing: true });
    expect(resolveUsageTokens({ note: `${MARKER} filler` }, LABEL)).toEqual({ input: 0, output: 0, missing: true });
    // Only ignored inventory keys present: still missing — they are read by no line of code.
    expect(resolveUsageTokens({ total_tokens: 130, approximate_total: 1 }, LABEL)).toEqual({
      input: 0,
      output: 0,
      missing: true,
    });
    expect(resolveUsageTokens({ prompt_tokens_details: { cached_tokens: 10 } }, LABEL)).toEqual({
      input: 0,
      output: 0,
      missing: true,
    });
  });
});

describe('resolveUsageTokens: the cache breakdown pair (D-T1, US-17 never-additive rule)', () => {
  test('hit + miss are SUMMED only when the input chain is empty', () => {
    expect(resolveUsageTokens({ prompt_cache_hit_tokens: 40, prompt_cache_miss_tokens: 60 }, LABEL)).toEqual({
      input: 100,
      output: 0,
      missing: false,
    });
  });

  test('with a chain key present the pair is ignored, never added', () => {
    expect(
      resolveUsageTokens(
        { prompt_tokens: 100, prompt_cache_hit_tokens: 40, prompt_cache_miss_tokens: 60, completion_tokens: 25 },
        LABEL,
      ),
    ).toEqual({ input: 100, output: 25, missing: false });
  });

  test('one present cache member alone counts', () => {
    expect(resolveUsageTokens({ prompt_cache_miss_tokens: 60 }, LABEL)).toEqual({
      input: 60,
      output: 0,
      missing: false,
    });
  });

  test('a malformed cache value is drift too — type-checked then dropped, never defaulted', () => {
    expect(() => resolveUsageTokens({ prompt_cache_hit_tokens: true }, LABEL)).toThrow(ChatToolMapError);
    expect(() =>
      resolveUsageTokens({ prompt_tokens: 1, prompt_cache_miss_tokens: 'x' }, LABEL),
    ).toThrow(ChatToolMapError);
  });
});

describe('resolveUsageTokens: a malformed chain value throws — drift is loud, never a default', () => {
  const bad: Array<[string, unknown]> = [
    ['string', MARKER],
    ['boolean', true],
    ['negative', -1],
    ['non-integer', 1.5],
    ['object', { nested: 1 }],
    ['array', [1]],
  ];

  for (const [name, value] of bad) {
    test(`a ${name} input-chain value names column, key and TYPE only`, () => {
      let message = '';
      try {
        resolveUsageTokens({ prompt_tokens: value }, LABEL);
        fail('expected a throw');
      } catch (err) {
        expect(err).toBeInstanceOf(ChatToolMapError);
        message = (err as Error).message;
      }
      expect(message).toContain('usage');
      expect(message).toContain('prompt_tokens');
      expect(message).not.toContain(MARKER);
    });
  }

  test('the output chain fails the same way', () => {
    let message = '';
    try {
      resolveUsageTokens({ completion_tokens: `${MARKER} text` }, LABEL);
      fail('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolMapError);
      message = (err as Error).message;
    }
    expect(message).toContain('completion_tokens');
    expect(message).toContain('string(len');
    expect(message).not.toContain(MARKER);
  });

  test('bigint chain values are accepted (an INTEGER-backed JSON column stays readable)', () => {
    expect(resolveUsageTokens({ prompt_tokens: BigInt(300), output_tokens: 4n }, LABEL)).toEqual({
      input: 300,
      output: 4,
      missing: false,
    });
  });
});

/* ------------------------------------------------------------------ *
 * resolvePromptCount — D-P1
 * ------------------------------------------------------------------ */

describe('resolvePromptCount: the D-P1 role rule (the opencode user-message baseline)', () => {
  test('user role (trim + ASCII-lowercase) is the prompt-bearing role', () => {
    expect(resolvePromptCount({ role: 'user' }, LABEL)).toEqual({ promptCount: 1, defaulted: false });
    expect(resolvePromptCount({ role: ' User ' }, LABEL)).toEqual({ promptCount: 1, defaulted: false });
    expect(resolvePromptCount({ role: 'USER' }, LABEL)).toEqual({ promptCount: 1, defaulted: false });
    expect(resolvePromptCount({ role: '\tuser\n' }, LABEL)).toEqual({ promptCount: 1, defaulted: false });
  });

  test('any other usable role counts zero', () => {
    for (const role of ['assistant', ' Assistant ', 'system', 'tool']) {
      expect(resolvePromptCount({ role }, LABEL)).toEqual({ promptCount: 0, defaulted: false });
    }
  });

  test('an unusable role defaults to 1 WITH the signal (the merged default-with-signal)', () => {
    for (const role of [null, undefined, '', '   ', 7, BigInt(1), true, Buffer.from('user'), {}, ['user']]) {
      expect(resolvePromptCount({ role }, LABEL)).toEqual({ promptCount: 1, defaulted: true });
    }
  });

  test('a missing role column (every row arrives without the field) defaults every row', () => {
    expect(resolvePromptCount({}, LABEL)).toEqual({ promptCount: 1, defaulted: true });
  });
});

/* ------------------------------------------------------------------ *
 * resolveModel
 * ------------------------------------------------------------------ */

describe('resolveModel: US-23 normalisation + the brace guard', () => {
  test('absent or blank values are null — the caller skips, no guessed model', () => {
    expect(resolveModel({})).toBeNull();
    expect(resolveModel({ modelId: null })).toBeNull();
    expect(resolveModel({ modelId: '' })).toBeNull();
    expect(resolveModel({ modelId: '   ' })).toBeNull();
  });

  test('plain and provider-bearing names are stored as they come', () => {
    expect(resolveModel({ modelId: 'llm-epsilon' })).toBe('llm-epsilon');
    expect(resolveModel({ modelId: 'acme/llm-gamma:latest' })).toBe('acme/llm-gamma:latest');
  });

  test('a JSON descriptor normalises through US-23', () => {
    expect(resolveModel({ modelId: '{"id":"llm-y","providerID":"vend"}' })).toBe('vend/llm-y');
  });

  test('brace-bearing residue becomes MODEL_FALLBACK and cannot carry the marker out', () => {
    expect(resolveModel({ modelId: `{"id":"${MARKER}` })).toBe(MODEL_FALLBACK);
    expect(resolveModel({ modelId: `odd{name}model` })).toBe(MODEL_FALLBACK);
  });

  test('present-but-unusable values take the US-23 fallback, not a skip', () => {
    expect(resolveModel({ modelId: 42 })).toBe(MODEL_FALLBACK);
    expect(resolveModel({ modelId: ['a'] })).toBe(MODEL_FALLBACK);
  });
});

/* ------------------------------------------------------------------ *
 * deriveSourceId — D-I1
 * ------------------------------------------------------------------ */

describe('deriveSourceId: the D-I1 per-message basis', () => {
  const extra = { role: 'assistant', instantIso: SECONDS_ISO };

  function hashOf(basis: string): string {
    return `derived:${crypto.createHash('sha256').update(basis, 'utf8').digest('hex').slice(0, 32)}`;
  }

  test('the shape is derived: plus 32 hex over the fixed-order basis', () => {
    const id = deriveSourceId('cht_dup', 'llm-omega', extra);
    expect(id).toMatch(/^derived:[0-9a-f]{32}$/);
    expect(id).toBe(hashOf(`chat-tool|cht_dup|llm-omega|r=assistant|i=${SECONDS_ISO}`));
  });

  test('it is the chat-tool basis, never the agent-tool one, for the same values', () => {
    expect(deriveSourceId('cht_x', 'llm-x', extra)).not.toBe(agentDeriveSourceId('cht_x', 'llm-x'));
  });

  test('an unusable role omits the r= segment entirely — the narrower string hashes exactly', () => {
    for (const role of [null, undefined, '', '  ', 7, Buffer.from('user')]) {
      expect(deriveSourceId('cht_x', 'llm-x', { role, instantIso: SECONDS_ISO })).toBe(
        hashOf(`chat-tool|cht_x|llm-x|i=${SECONDS_ISO}`),
      );
    }
  });

  test('the r= segment canonicalizes (trim + case-fold) like the merged deriveGrainSegment', () => {
    expect(deriveSourceId('cht_x', 'llm-x', { role: ' User ', instantIso: SECONDS_ISO })).toBe(
      deriveSourceId('cht_x', 'llm-x', { role: 'user', instantIso: SECONDS_ISO }),
    );
  });

  test('the labels keep a role and an instant that look alike apart (fixed segment order)', () => {
    const a = deriveSourceId('cht_x', 'llm-x', { role: 'alpha', instantIso: 'beta' });
    const b = deriveSourceId('cht_x', 'llm-x', { role: 'beta', instantIso: 'alpha' });
    expect(a).not.toBe(b);
  });

  test('the instant segment separates genuinely distinct events (the never-fold pin)', () => {
    const at = '2026-11-26T06:00:00.000Z';
    const later = '2026-11-26T06:00:01.000Z';
    expect(deriveSourceId('cht_dup', 'llm-omega', { role: 'assistant', instantIso: at })).not.toBe(
      deriveSourceId('cht_dup', 'llm-omega', { role: 'assistant', instantIso: later }),
    );
  });

  test('chat id and model differences propagate', () => {
    expect(deriveSourceId('cht_a', 'm', extra)).not.toBe(deriveSourceId('cht_b', 'm', extra));
    expect(deriveSourceId('cht_a', 'm1', extra)).not.toBe(deriveSourceId('cht_a', 'm2', extra));
  });

  test('the volatile usage values are not in the basis: same basis re-derived stays identical', () => {
    const first = deriveSourceId('cht_grow', 'llm-kappa', { role: 'assistant', instantIso: '2026-11-26T07:00:00.000Z' });
    const second = deriveSourceId('cht_grow', 'llm-kappa', { role: 'assistant', instantIso: '2026-11-26T07:00:00.000Z' });
    expect(first).toBe(second);
  });
});

/* ------------------------------------------------------------------ *
 * mapRow
 * ------------------------------------------------------------------ */

describe('mapRow: one message row in, one MappedRow (or a skip) out', () => {
  test('a full OpenAI-style assistant row maps to the honest record shape', () => {
    const mapped = mapRow(
      chatRow({ usage: '{"prompt_tokens":100,"completion_tokens":30,"total_tokens":130}' }),
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.record).toEqual({
      sourceId: 'msg_test_row',
      occurredAtUtc: SECONDS_ISO,
      inputTokens: 100,
      outputTokens: 30,
      promptCount: 0,
      model: 'acme/llm-alpha',
      metadata: {},
    });
    expect(mapped!.straddlesMidnight).toBe(false);
    expect(mapped!.usedPromptCountDefault).toBe(false);
    expect(mapped!.instantTruncated).toBe(false);
    expect(mapped!.instantRescaled).toBe(true); // epoch seconds go through the band
  });

  test('the adapter supplies no task value: metadata is {} and no taskType is set (AC-3)', () => {
    const mapped = mapRow(chatRow())!;
    expect(mapped.record.metadata).toEqual({});
    expect('taskType' in mapped.record).toBe(false);
  });

  test('a user-role row without usage yields the prompt-only 0/0 record', () => {
    const mapped = mapRow(chatRow({ id: 'msg_oa_user', role: 'user', usage: null }))!;
    expect(mapped.record.inputTokens).toBe(0);
    expect(mapped.record.outputTokens).toBe(0);
    expect(mapped.record.promptCount).toBe(1);
    expect(mapped.usedPromptCountDefault).toBe(false);
  });

  test('an unusable role takes the default 1 with the signal', () => {
    const mapped = mapRow(chatRow({ id: 'msg_defrole', role: null, usage: '{"input_tokens":12,"output_tokens":3}' }))!;
    expect(mapped.record.promptCount).toBe(1);
    expect(mapped.usedPromptCountDefault).toBe(true);
  });

  test('a row with no usable model is a skip, not a guessed event', () => {
    expect(mapRow(chatRow({ modelId: null }))).toBeNull();
    expect(mapRow(chatRow({ modelId: '  ' }))).toBeNull();
  });

  test('a natural id bypasses the derived path; a blank one does not', () => {
    expect(mapRow(chatRow({ id: ' msg_keep_me ' }))!.record.sourceId).toBe(' msg_keep_me ');
    expect(mapRow(chatRow({ id: '' }))!.record.sourceId).toMatch(/^derived:/);
    expect(mapRow(chatRow({ id: null }))!.record.sourceId).toMatch(/^derived:/);
  });

  test('the derived id uses role + resolved instant (volatile usage excluded)', () => {
    const mapped = mapRow(chatRow({ id: null, usage: '{"prompt_tokens":1}' }))!;
    expect(mapped.record.sourceId).toBe(
      deriveSourceId('cht_alpha', 'acme/llm-alpha', { role: 'assistant', instantIso: SECONDS_ISO }),
    );
    // Same row with different usage values (a growing assistant row) keeps the id.
    const grown = mapRow(chatRow({ id: null, usage: '{"prompt_tokens":999,"completion_tokens":99}' }))!;
    expect(grown.record.sourceId).toBe(mapped.record.sourceId);
  });

  test('the resolved instant is millisecond-normalised from the epoch-seconds band', () => {
    const mapped = mapRow(chatRow({ createdAt: 1_795_708_799.4007 }))!;
    expect(mapped.record.occurredAtUtc).toBe('2026-11-26T15:59:59.400Z');
    expect(mapped.instantRescaled).toBe(true);
    expect(mapped.instantTruncated).toBe(true);
  });

  test('a TEXT instant with a UTC designator is carried verbatim', () => {
    const mapped = mapRow(chatRow({ createdAt: '2026-11-25T15:59:59Z' }))!;
    expect(mapped.record.occurredAtUtc).toBe('2026-11-25T15:59:59Z');
    expect(mapped.instantRescaled).toBe(false);
  });

  test('a missing chat_id throws naming the column and the TYPE — never a value', () => {
    for (const chatId of [null, undefined, '', '   ', Buffer.from('cht'), 7]) {
      let message = '';
      try {
        mapRow(chatRow({ chatId, id: null }));
        fail('expected a throw');
      } catch (err) {
        expect(err).toBeInstanceOf(ChatToolMapError);
        message = (err as Error).message;
      }
      expect(message).toContain('chat_id');
      expect(message).not.toContain(MARKER);
    }
  });

  test('a malformed usage chain value throws through mapRow too (never a default)', () => {
    let message = '';
    try {
      mapRow(chatRow({ usage: `{"prompt_tokens":"${MARKER}"}` }));
      fail('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolMapError);
      message = (err as Error).message;
    }
    expect(message).toContain('prompt_tokens');
    expect(message).toContain('string(len');
    expect(message).not.toContain(MARKER);
  });

  test('the tool name is the aliased one', () => {
    expect(CHAT_TOOL).toBe('chat-tool');
  });
});
