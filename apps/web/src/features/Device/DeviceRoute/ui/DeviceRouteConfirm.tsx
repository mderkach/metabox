import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { DataplaneChange } from '@entities/Dataplane';
import { ConfirmDialog } from '@shared/ui';

import type { DeviceRoutePreview } from '../api/DeviceRoutePreview.api';
import { DEVICE_ROUTE_NS } from '../i18n/DeviceRoute.namespace.generated';
import { DeviceRoutePreviewNotice } from './DeviceRoutePreviewNotice';

export function DeviceRouteConfirm({
  title,
  review,
  locked,
  trigger,
  fallbackFocus,
  onApply,
}: {
  title: string;
  review: DeviceRoutePreview;
  locked: boolean;
  trigger: RefObject<HTMLElement | null>;
  fallbackFocus: RefObject<HTMLElement | null>;
  onApply: (change: DataplaneChange) => void;
}) {
  const { t } = useTranslation(DEVICE_ROUTE_NS);
  const { candidate } = review;
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <ConfirmDialog
      open={candidate !== null}
      onOpenChange={(open) => {
        if (!open) review.close();
      }}
      title={<span className='block text-balance wrap-anywhere'>{title}</span>}
      description={t('dialog.description')}
      cancelLabel={t('dialog.cancel')}
      confirmLabel={t('dialog.apply')}
      confirmDisabled={locked || !review.ready}
      confirmDescription={review.describedBy}
      cancelRef={cancel}
      contentClassName='max-h-[85dvh] overflow-y-auto **:data-[slot=alert-dialog-cancel]:focus-visible:ring-ring'
      finalFocus={() => {
        const node = trigger.current;
        if (node?.isConnected === true && !node.matches(':disabled, [aria-disabled="true"]')) return node;

        return fallbackFocus.current ?? true;
      }}
      onConfirm={() => {
        if (!locked && review.ready && candidate !== null) onApply(candidate);
      }}
    >
      <DeviceRoutePreviewNotice
        review={review}
        onRetry={() => {
          cancel.current?.focus();
          review.retry();
        }}
      />
    </ConfirmDialog>
  );
}
