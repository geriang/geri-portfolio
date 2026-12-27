/**
 * US-11 task 10: ActivityRetryButton suite — the OQ-D2 render contract
 * (aria-disabled + aria-busy + handler-ignores-clicks, focus never
 * dropped) and the §5 loading form. Serves AC-7.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import { ActivityRetryButton } from '../ActivityRetryButton';
import { RETRY, RETRYING } from '../activityCopy';

expect.extend(toHaveNoViolations); // matcher registered LOCALLY (US-9 posture)

describe('§5 secondary Retry with its loading form (AC-7)', () => {
  test('default state: label Retry, not busy, clicks pass through', async () => {
    const onPress = jest.fn();
    render(<ActivityRetryButton retrying={false} onPress={onPress} />);
    const button = screen.getByRole('button', { name: RETRY });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('aria-disabled', 'false');
    expect(button).not.toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('retrying state: Retrying… + aria-busy + spinner aria-hidden, second activation never calls onPress', async () => {
    const onPress = jest.fn();
    const { container } = render(<ActivityRetryButton retrying={true} onPress={onPress} />);
    const button = screen.getByRole('button', { name: RETRYING });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    // §5 Loading: the spinner is decorative, the word carries the state.
    const spinner = container.querySelector('.activity-spinner') as HTMLElement;
    expect(spinner).not.toBeNull();
    expect(spinner).toHaveAttribute('aria-hidden', 'true');
    await userEvent.click(button);
    await userEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  test('document.activeElement stays on the button across the whole retrying cycle', async () => {
    const onPress = jest.fn();
    const { rerender, container } = render(
      <ActivityRetryButton retrying={false} onPress={onPress} />,
    );
    const button = screen.getByRole('button', { name: RETRY });
    button.focus();
    expect(document.activeElement).toBe(button);
    rerender(<ActivityRetryButton retrying={true} onPress={onPress} />);
    // OQ-D2: aria-disabled (not the disabled attribute) keeps focus here.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: RETRYING }));
    rerender(<ActivityRetryButton retrying={false} onPress={onPress} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: RETRY }));
    expect(container).toBeDefined();
  });

  test('jest-axe: both states have no violations', async () => {
    const { container, rerender } = render(<ActivityRetryButton retrying={false} onPress={() => undefined} />);
    expect(await axe(container)).toHaveNoViolations();
    rerender(<ActivityRetryButton retrying={true} onPress={() => undefined} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
