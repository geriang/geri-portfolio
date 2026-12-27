/**
 * US-11 task 12: UnavailableNotice suite — §9 copy verbatim, one Retry,
 * decorative icon, own role="status". Serves AC-3, UI-3.
 */
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import { UnavailableNotice } from '../UnavailableNotice';
import { RETRY, UNAVAILABLE_NOTICE } from '../activityCopy';

expect.extend(toHaveNoViolations); // matcher registered LOCALLY (US-9 posture)

describe('in-grid unavailable notice (§9 verbatim, info style)', () => {
  test('text is the §9 sentence byte-exactly and it carries exactly one Retry', () => {
    const onRetry = jest.fn();
    const { container } = render(<UnavailableNotice retrying={false} onRetry={onRetry} />);
    const notice = container.querySelector('.activity-notice') as HTMLElement;
    expect(notice).not.toBeNull();
    expect(notice).toHaveAttribute('role', 'status'); // announces once on mount
    // the words carry the meaning; the icon is decorative decoration (§8.8).
    const icon = notice.querySelector('svg') as HTMLElement;
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    // textContent includes the button label; the message span is exact.
    const message = notice.querySelector('.activity-notice-row > span:not([aria-hidden])') as HTMLElement;
    expect(message.textContent).toBe(UNAVAILABLE_NOTICE);
    const buttons = notice.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe(RETRY);
    // no §7 violations: no codes/URLs anywhere in the notice text.
    expect(notice.textContent).not.toMatch(/\d{3}|http|stack/i);
  });

  test('Retry activation calls onRetry exactly once per click', async () => {
    const onRetry = jest.fn();
    const { container } = render(<UnavailableNotice retrying={false} onRetry={onRetry} />);
    await userEvent.click(container.querySelector('button') as HTMLButtonElement);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  test('jest-axe clean in both states', async () => {
    const { container, rerender } = render(
      <UnavailableNotice retrying={false} onRetry={() => undefined} />,
    );
    expect(await axe(container)).toHaveNoViolations();
    rerender(<UnavailableNotice retrying={true} onRetry={() => undefined} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
