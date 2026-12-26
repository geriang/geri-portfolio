/**
 * US-9 task 2 smoke case (jest-axe devDependency proof, AC-6 support): the
 * ready section renders with zero axe violations. jest-axe is test-only —
 * it never enters the production bundle (the size-report gate re-checks the
 * claim at the build step). The matcher is registered LOCALLY in this suite,
 * never globally (design Risk: jest-axe in jsdom — run axe with no preview
 * mounted; RTL never hovers in the axe case).
 */
import { render, waitFor } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import ActivitySection from '../ActivitySection';
import { fixturePayload } from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';

expect.extend(toHaveNoViolations); // jest-axe exports the matcher map (its README/extend-expect.js)

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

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
