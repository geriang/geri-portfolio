/**
 * US-11 task 11: StatusBand suite — the band renders the resolved model
 * byte-exactly (no JSX-side composition), one element per state, the
 * button only in the offline variant. Serves AC-1, AC-4, AC-6, UI-1/4/8.
 */
import { render } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { StatusBand } from '../StatusBand';
import { EARLY_DATA_THRESHOLD_DAYS, resolveBandModel } from '../bandModel';
import type { BandModel } from '../bandModel';
import type { ActivityState } from '../useActivity';
import { EARLY_DATA_NOTE, LAST_UPDATED_PREFIX, NO_DATA_YET, SINGAPORE_TIME_SUFFIX } from '../activityCopy';
import { FIXTURE_TO_DAY, earlyDataFixture, emptyRowsFixture, fixturePayload } from '../__fixtures__/activityFixture';

expect.extend(toHaveNoViolations); // matcher registered LOCALLY (US-9 posture)

const readyLive = (payload: ReturnType<typeof fixturePayload>): ActivityState => ({
  status: 'ready',
  payload,
  source: 'live',
});
const readyCache = (payload: ReturnType<typeof fixturePayload>): ActivityState => ({
  status: 'ready',
  payload,
  source: 'cache',
});

const bandEl = (container: HTMLElement): HTMLElement =>
  container.querySelector('.activity-status-band') as HTMLElement;

describe('variant 1 — offline (warning on the band element)', () => {
  test('band text is byte-equal to the §9 offline notice composed by bandModel.ts', () => {
    const payload = fixturePayload(); // lastUpdated 2026-11-27T15:30Z → 27 Nov SGT
    const model = resolveBandModel(readyCache(payload));
    const { container } = render(
      <StatusBand model={model} retrying={false} onRetry={() => undefined} />,
    );
    const band = bandEl(container);
    expect(band.className).toBe('activity-status-band activity-status-band--warning');
    expect(band).toHaveAttribute('role', 'status');
    // the notice text itself (not the button label) is byte-equal to the
    // noticeLabel produced by bandModel.ts (= §9's sentence verbatim).
    expect(band.querySelector('.activity-band-notice')?.textContent).toBe(
      'Showing the last saved data. The latest figures could not be loaded right now. Last updated 27 Nov 2026.',
    );
    expect(band.textContent).toContain('Last updated 27 Nov 2026.');
    // the only focusable thing the band adds is Retry.
    const buttons = band.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe('Retry');
  });

  test('jest-axe clean in both pointer-facing states (default and retrying)', async () => {
    const model = resolveBandModel(readyCache(fixturePayload()));
    const { container, rerender } = render(
      <StatusBand model={model} retrying={false} onRetry={() => undefined} />,
    );
    expect(await axe(container)).toHaveNoViolations();
    rerender(<StatusBand model={model} retrying={true} onRetry={() => undefined} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('variants 3/4/5 — plain band rows, last-updated line, no button', () => {
  test.each([
    ['zero-data (rows [])', resolveBandModel(readyLive(emptyRowsFixture())), NO_DATA_YET],
    [
      'early-data (first active day under the 60-day threshold)',
      resolveBandModel(readyLive(earlyDataFixture(EARLY_DATA_THRESHOLD_DAYS - 20))),
      EARLY_DATA_NOTE,
    ],
    ['last-updated (established data)', resolveBandModel(readyLive(earlyDataFixture(200))), null],
  ] as const)('%s', (_name, model, note) => {
    const { container } = render(
      <StatusBand model={model as BandModel} retrying={false} onRetry={() => undefined} />,
    );
    const band = bandEl(container);
    expect(band.className).toBe('activity-status-band');
    expect(band).not.toHaveAttribute('role');
    expect(band.querySelector('button')).toBeNull();
    const rows = Array.from(band.querySelectorAll('.activity-band-row')).map(el => el.textContent);
    if (note === null) {
      expect(rows).toEqual([
        `${LAST_UPDATED_PREFIX}27 Nov 2026, 23:30${SINGAPORE_TIME_SUFFIX}`,
      ]);
    } else {
      expect(rows).toEqual([
        note,
        `${LAST_UPDATED_PREFIX}27 Nov 2026, 23:30${SINGAPORE_TIME_SUFFIX}`,
      ]);
    }
  });

  test('a null lastUpdated omits the line entirely — no NaN, no fabricated date', () => {
    const payload = earlyDataFixture(200);
    payload.metadata.lastUpdated = null;
    const { container } = render(
      <StatusBand model={resolveBandModel(readyLive(payload))} retrying={false} onRetry={() => undefined} />,
    );
    expect(bandEl(container).textContent).toBe('');
  });

  test('the as-of day the row names is the payload data, not the clock', () => {
    // earlyDataFixture anchors asOfDate at FIXTURE_TO_DAY; the early note
    // only appears under the threshold — the 200-day payload proves it.
    const young = resolveBandModel(readyLive(earlyDataFixture(40)));
    const old = resolveBandModel(readyLive(earlyDataFixture(200)));
    expect(young?.variant).toBe('early-data');
    expect(old?.variant).toBe('last-updated');
    expect(FIXTURE_TO_DAY).toBe('2026-11-27');
  });
});

describe('null model — reserved-empty element', () => {
  test('renders the empty reserved band (no text, no button, no role)', () => {
    const { container } = render(
      <StatusBand model={null} retrying={false} onRetry={() => undefined} />,
    );
    const band = bandEl(container);
    expect(band.className).toBe('activity-status-band');
    expect(band.textContent).toBe('');
    expect(band.querySelector('button')).toBeNull();
    expect(band).not.toHaveAttribute('role');
  });

  test('jest-axe clean', async () => {
    const { container } = render(
      <StatusBand model={null} retrying={false} onRetry={() => undefined} />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
