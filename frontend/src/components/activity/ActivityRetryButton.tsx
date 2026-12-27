/**
 * US-11 §5 Button (secondary) with its loading form (design §Interfaces
 * render contract), shared by both notices. Owner decision OQ-D2: the
 * Retry control ships `aria-disabled` + `aria-busy` and IGNORES clicks in
 * its handler instead of the `disabled` attribute design-system §5 names,
 * so a focused Retry never drops focus to `<body>` and AC-7's "focus
 * returns to the Retry button" is exact. The spinner is decorative
 * (§8.8 — the `Retrying…` word carries the state).
 */
import { RETRY, RETRYING } from './activityCopy';

export interface ActivityRetryButtonProps {
  readonly retrying: boolean;
  readonly onPress: () => void;
}

export function ActivityRetryButton({
  retrying,
  onPress,
}: ActivityRetryButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className="activity-retry"
      aria-disabled={retrying}
      aria-busy={retrying}
      onClick={() => {
        if (retrying) {
          return;
        }
        onPress();
      }}
    >
      {retrying ? <span className="activity-spinner" aria-hidden={true} /> : null}
      {retrying ? RETRYING : RETRY}
    </button>
  );
}
