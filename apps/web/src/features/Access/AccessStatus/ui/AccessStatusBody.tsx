import type { PanelAccess } from '@entities/Access';

import { AccessStatusConfigured } from './AccessStatusConfigured';
import { AccessStatusObserved } from './AccessStatusObserved';

export function AccessStatusBody({
  access,
  isFetching,
  onRetry,
}: {
  access: PanelAccess;
  isFetching: boolean;
  onRetry: () => void;
}) {
  return (
    <div className='space-y-5'>
      <AccessStatusObserved observed={access.observed} />
      <AccessStatusConfigured
        configured={access.configured}
        drift={access.drift}
        isFetching={isFetching}
        onRetry={onRetry}
      />
    </div>
  );
}
