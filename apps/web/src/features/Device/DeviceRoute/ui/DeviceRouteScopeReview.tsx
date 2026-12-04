import { useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { DataplaneChange, DataplaneModel } from '@entities/Dataplane';
import type { Device } from '@entities/Device';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@shared/ui';

import { useDeviceRoutePreview } from '../api/DeviceRoutePreview.api';
import { DEVICE_ROUTE_NS } from '../i18n/DeviceRoute.namespace.generated';
import { DeviceRoutePreviewNotice } from './DeviceRoutePreviewNotice';
import { DeviceRouteScopeValue } from './DeviceRouteScopeValue';

export function DeviceRouteScopeReview({
  current,
  proposed,
  etag,
  devices,
  disabled,
  focus,
  onApply,
}: {
  current: DataplaneModel;
  proposed: DataplaneModel;
  etag: string | null;
  devices: readonly Device[];
  disabled: boolean;
  focus: RefObject<HTMLElement | null>;
  onApply: (change: DataplaneChange) => void;
}) {
  const { t } = useTranslation(DEVICE_ROUTE_NS);
  const [open, setOpen] = useState(false);
  const applied = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const preview = useDeviceRoutePreview(etag);
  const [review, setReview] = useState<{ current: DataplaneModel; change: DataplaneChange } | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          applied.current = false;
          const change = { model: proposed, base: etag };
          setReview({ current, change });
          preview.start(change);
        } else {
          preview.close();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant='outline' size='sm' disabled={disabled} />}>
        {t('scope.review')}
      </DialogTrigger>
      {review !== null && (
        <DialogContent
          showCloseButton={false}
          initialFocus={cancel}
          {...(preview.describedBy !== undefined && { 'aria-describedby': `${descriptionId} ${preview.describedBy}` })}
          finalFocus={() => (applied.current || disabled ? focus.current : true)}
          className='max-h-[85dvh] overflow-y-auto sm:max-w-lg'
        >
          <DialogHeader>
            <DialogTitle>{t('scope.review')}</DialogTitle>
            <DialogDescription id={descriptionId}>
              {t(review.current.enabled || !review.change.model.dnsHijack ? 'dialog.description' : 'scope.enableDns')}
            </DialogDescription>
          </DialogHeader>
          {disabled && !preview.stale && <p role='status'>{t('scope.reviewChanged')}</p>}
          <DeviceRoutePreviewNotice
            review={preview}
            onRetry={() => {
              cancel.current?.focus();
              preview.retry();
            }}
          />
          <dl className='grid gap-3 sm:grid-cols-2'>
            <div className='min-w-0 space-y-1'>
              <dt className='font-medium'>{t('scope.current')}</dt>
              <dd>
                <DeviceRouteScopeValue model={review.current} devices={devices} />
              </dd>
            </div>
            <div className='min-w-0 space-y-1'>
              <dt className='font-medium'>{t('scope.proposed')}</dt>
              <dd>
                <DeviceRouteScopeValue model={review.change.model} devices={devices} />
              </dd>
            </div>
          </dl>
          <DialogFooter>
            <DialogClose ref={cancel} render={<Button variant='outline' className='focus-visible:ring-ring' />}>
              {t('dialog.cancel')}
            </DialogClose>
            <Button
              disabled={disabled || !preview.ready}
              aria-describedby={preview.describedBy}
              onClick={() => {
                if (disabled || !preview.ready) return;
                applied.current = true;
                onApply(review.change);
                preview.close();
                setOpen(false);
              }}
            >
              {t(review.current.enabled ? 'scope.apply' : 'scope.enable')}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
