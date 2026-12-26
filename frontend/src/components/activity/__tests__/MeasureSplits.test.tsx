/**
 * US-9 task 2 smoke case (jest-axe devDependency proof, AC-6 support): the
 * ready section renders with zero axe violations. jest-axe is test-only —
 * it never enters the production bundle (the size-report gate re-checks the
 * claim at the build step). The matcher is registered LOCALLY in this suite,
 * never globally (design Risk: jest-axe in jsdom — run axe with no preview
 * mounted; RTL never hovers in the axe case).
 */
import { render, waitFor } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import { axe, toHaveNoViolations } from 'jest-axe';
import ActivitySection from '../ActivitySection';
import { fixturePayload } from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';
import {
  ALL_MODELS,
  ALL_TASK_TYPES,
  MEASURE_LABEL,
  MEASURE_PROMPTS,
  MEASURE_TOKENS,
  SHOWING_PROMPTS,
  SHOWING_TOKENS,
  SPLIT_MODELS,
  SPLIT_TASK_TYPES,
  TOKEN_UNIT,
  showAllModels,
  showAllTaskTypes,
  showFirstModels,
  showFirstTaskTypes,
} from '../activityCopy';
import { TOP_N } from '../splits';

expect.extend(toHaveNoViolations); // jest-axe exports the matcher map (its README/extend-expect.js)

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

describe('US-9 approved copy (design-system §9 / screen microcopy pins)', () => {
  const designSystem = fs.readFileSync(
    path.join(__dirname, '../../../../../docs/ux/design-system.md'),
    'utf8',
  );

  test('split headings are byte-identical to the §9 "Split headings" row', () => {
    const row = designSystem.split('\n').find(line => line.startsWith('| Split headings |'));
    expect(row).toBeDefined();
    for (const heading of [SPLIT_MODELS, SPLIT_TASK_TYPES]) {
      expect((row as string).includes(`${heading},`) || (row as string).endsWith(`${heading} |`)).toBe(true);
    }
  });

  test('§8.7 names the measure announcement verbatim (Showing prompts)', () => {
    expect(designSystem).toContain(`("${SHOWING_PROMPTS}")`);
  });

  test('the screen’s composed toolbar/scroll strings are byte-exact', () => {
    expect(MEASURE_LABEL).toBe('Measure');
    expect(MEASURE_TOKENS).toBe('Tokens');
    expect(MEASURE_PROMPTS).toBe('Prompts');
    expect(SHOWING_TOKENS).toBe('Showing tokens');
    expect(ALL_MODELS).toBe('All models');
    expect(ALL_TASK_TYPES).toBe('All task types');
    expect(TOKEN_UNIT).toBe('tokens');
  });

  test('disclosure labels follow the screen composition rules', () => {
    expect(showAllModels(9)).toBe('Show all 9 models');
    expect(showFirstModels(TOP_N)).toBe('Show first 5 models');
    expect(showAllTaskTypes(6)).toBe('Show all 6 task types');
    expect(showFirstTaskTypes(TOP_N)).toBe('Show first 5 task types');
  });
});

type FetchMock = jest.Mock;

let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = jest.fn();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});

afterEach(() => {
  delete (global as unknown as { fetch?: unknown }).fetch;
});

function servePayload(payload: ActivityPayload): void {
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

describe('jest-axe smoke (task 2)', () => {
  test('ready section reports zero axe violations', async () => {
    servePayload(fixturePayload());
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(container.querySelectorAll<HTMLElement>('[data-day]')).toHaveLength(366),
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
