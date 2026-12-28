/**
 * US-11 R-N status band (design §Interfaces render contract): ONE always-
 * reserved element between the US-9 measure block and the US-8 totals
 * block, rendering exactly one BandModel at a time — it interprets nothing
 * (all priority logic lives in bandModel.ts). Variant 1's warning fill is
 * applied to the BAND ELEMENT ITSELF (no nested box) and carries the only
 * role="status" of the plain band family, announcing the notice on mount
 * (§8.7); the plain rows (variants 3–5) are static text that renders with
 * the data and is never announced. The only focusable thing the band ever
 * adds is its Retry button (offline variant only).
 */
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import type { BandModel } from './bandModel';
import { EARLY_DATA_NOTE, NO_DATA_YET } from './activityCopy';
import { ActivityRetryButton } from './ActivityRetryButton';

export interface StatusBandProps {
  readonly model: BandModel;
  readonly retrying: boolean;
  readonly onRetry: () => void;
}

export function StatusBand({ model, retrying, onRetry }: StatusBandProps): React.JSX.Element {
  if (model === null) {
    // Reserved-empty: variant 2 (notice lives in the grid block) and 6.
    return <div className="activity-status-band" />;
  }
  if (model.variant === 'offline') {
    return (
      <div className="activity-status-band activity-status-band--warning" role="status">
        <ExclamationTriangleIcon className="activity-band-icon" aria-hidden={true} />
        <span className="activity-band-notice">{model.noticeLabel}</span>
        <ActivityRetryButton retrying={retrying} onPress={onRetry} />
      </div>
    );
  }
  const note =
    model.variant === 'zero-data' ? NO_DATA_YET : model.variant === 'early-data' ? EARLY_DATA_NOTE : null;
  return (
    <div className="activity-status-band">
      <div className="activity-band-plain">
        {note === null ? null : <span className="activity-band-row">{note}</span>}
        {model.lastUpdatedLabel === null ? null : (
          <span className="activity-band-row">{model.lastUpdatedLabel}</span>
        )}
      </div>
    </div>
  );
}
