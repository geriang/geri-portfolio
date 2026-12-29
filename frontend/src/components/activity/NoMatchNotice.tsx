/**
 * US-10 "R-M": the no-match notice (design §Interfaces, Patterns "one-
 * shot suppression flag + mount-pinned role"). It mounts ONLY when an
 * active filter combination matches zero rows of a non-empty payload
 * (`isNoMatch` in the section); the all-level-0 grid stays visible
 * above it (§7's literal reading, OQ-U10-7) and the chip band's own
 * Clear filters is suppressed while it shows (owner decision — this
 * notice owns the one Clear).
 *
 * Info style, never an error tone (§2: nothing went wrong); the icon
 * pairs with the words (§8.8). Its `role="status"` is decided ONCE at
 * mount from the `live` prop and never flipped: adding role="status"
 * to already-mounted content is an unpredictable AT announcement, so
 * the section pins the posture — silent when a FILTER action mounted
 * it (the section's single polite region already carries that news,
 * §8.7 one-announcement-per-action) and live when a US-11 RETRY settle
 * did (OQ-U10-5, owner start-gate decision 4).
 */
import { useRef } from 'react';
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { CLEAR_FILTERS, NO_MATCH_MESSAGE } from './activityCopy';

export interface NoMatchNoticeProps {
  /** true → role="status"; captured ONCE at mount in a ref, never flipped. */
  readonly live: boolean;
  readonly onClear: () => void;
}

export function NoMatchNotice({ live, onClear }: NoMatchNoticeProps): React.JSX.Element {
  // Mount-pinned live-region posture (design Patterns: a parent-flipped
  // role after mount was rejected — AT announcement timing is undefined).
  const roleRef = useRef<string | undefined>(live ? 'status' : undefined);
  return (
    <div className="activity-notice activity-notice--info" role={roleRef.current}>
      <InformationCircleIcon className="activity-notice-icon" aria-hidden={true} />
      <p className="activity-notice-text">{NO_MATCH_MESSAGE}</p>
      <button type="button" className="activity-clear-filters" onClick={onClear}>
        {CLEAR_FILTERS}
      </button>
    </div>
  );
}
