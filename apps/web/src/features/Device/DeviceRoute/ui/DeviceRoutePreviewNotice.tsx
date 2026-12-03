import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import type { DeviceRoutePreview } from '../api/DeviceRoutePreview.api';
import { DEVICE_ROUTE_NS } from '../i18n/DeviceRoute.namespace.generated';

export function DeviceRoutePreviewNotice({ review, onRetry }: { review: DeviceRoutePreview; onRetry: () => void }) {
  const { t } = useTranslation(DEVICE_ROUTE_NS);
  const { impact } = review;
  const removed = impact?.status === 'removed';
  let detail: string | undefined;

  if (removed) {
    const { reason, address, subnet } = impact;
    let key:
      | 'preview.removedAddress'
      | 'preview.removedSubnet'
      | 'preview.excludedByAddressInSubnet'
      | 'preview.excludedByAddress' = 'preview.removedAddress';
    if (reason === 'no_longer_listed_by_subnet') key = 'preview.removedSubnet';
    if (reason === 'explicit_exclusion')
      key = subnet !== undefined ? 'preview.excludedByAddressInSubnet' : 'preview.excludedByAddress';

    detail = t(key, { address, subnet });
  }

  return (
    <>
      <div role='status' aria-live='polite' aria-atomic='true' className='empty:sr-only'>
        {review.pending && <p className='text-sm text-muted-foreground'>{t('preview.checking')}</p>}
        {review.stale && <p className='text-sm text-pretty'>{t('scope.reviewChanged')}</p>}
        {review.failed && <p className='text-sm text-pretty'>{t('preview.failed')}</p>}
        {(removed || impact?.status === 'unknown') && (
          <div
            id={review.describedBy}
            className={cn(
              'space-y-1 rounded-md border p-3 text-sm text-pretty wrap-anywhere',
              removed ? 'border-signal-warn/40 bg-signal-warn/10' : 'border-border bg-muted'
            )}
          >
            <h3 className='font-semibold'>{t(removed ? 'preview.removed' : 'preview.unknown')}</h3>
            {detail !== undefined && (
              <p>
                {detail} {t('preview.consequence')}
              </p>
            )}
            {impact.reason === 'unavailable_address' && <p>{t('preview.unavailableAddress')}</p>}
          </div>
        )}
      </div>
      {review.failed && (
        <Button variant='outline' size='sm' onClick={onRetry}>
          {t('preview.retry')}
        </Button>
      )}
    </>
  );
}
