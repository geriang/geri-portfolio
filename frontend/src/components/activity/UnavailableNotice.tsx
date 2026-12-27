/**
 * US-11 in-grid unavailable notice (design §Interfaces): variant 2's
 * message — §9 copy verbatim, info style (surface via --a-status-info),
 * centred inside the grid block's reserved 122/184 px band "in place of
 * the grid" (§7). The notice carries its own role="status" so it announces
 * once on mount (§8.7); the InformationCircle icon is decorative (§8.8 —
 * surface + icon + words, never colour alone) and the Retry control is
 * the shared §5 secondary button.
 */
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { UNAVAILABLE_NOTICE } from './activityCopy';
import { ActivityRetryButton } from './ActivityRetryButton';

export interface UnavailableNoticeProps {
  readonly retrying: boolean;
  readonly onRetry: () => void;
}

export function UnavailableNotice({
  retrying,
  onRetry,
}: UnavailableNoticeProps): React.JSX.Element {
  return (
    <div className="activity-notice" role="status">
      <span className="activity-notice-row">
        <InformationCircleIcon className="activity-notice-icon" aria-hidden={true} />
        <span>{UNAVAILABLE_NOTICE}</span>
      </span>
      <ActivityRetryButton retrying={retrying} onPress={onRetry} />
    </div>
  );
}
