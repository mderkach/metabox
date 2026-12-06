import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { failureText } from '@shared/api';
import type { PageLink, StaticPagePath } from '@shared/lib/navigation';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SkeletonRows,
} from '@shared/ui';

import type { SettingsCandidate, SettingsReview, useSettingsReview } from '../api/DataplaneSettings.api';
import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { SETTINGS_ACTION } from './DataplaneSettings.styles';
import { DataplaneSettingsDiff } from './DataplaneSettingsDiff';
import { DataplaneSettingsPreflight } from './DataplaneSettingsPreflight';

export function DataplaneSettingsReview({
  candidate,
  review,
  stale,
  locked,
  applying,
  onClose,
  onRetry,
  onApply,
  devicesTo,
  inboundsTo,
  routeTo,
}: {
  candidate: SettingsCandidate | null;
  review: ReturnType<typeof useSettingsReview>;
  stale: boolean;
  locked: boolean;
  applying: boolean;
  onClose: () => void;
  onRetry: () => void;
  onApply: (review: SettingsReview) => void;
  devicesTo: StaticPagePath;
  inboundsTo: PageLink;
  routeTo: PageLink;
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  const title = useRef<HTMLHeadingElement>(null);
  const ready = !stale && !locked && review.isSuccess && review.data.issues.length === 0;
  return (
    <Dialog
      open={candidate !== null}
      onOpenChange={(open) => {
        if (!open && !applying) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={title}
        className='max-h-[85dvh] min-w-0 overflow-y-auto wrap-anywhere sm:max-w-xl'
      >
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1}>
            {t('reviewTitle')}
          </DialogTitle>
          <DialogDescription>{t('reviewDescription')}</DialogDescription>
        </DialogHeader>
        {candidate !== null && <DataplaneSettingsDiff current={candidate.current} proposed={candidate.model} />}
        {review.isPending && <SkeletonRows />}
        {stale && <p role='alert'>{t('stale')}</p>}
        {review.isError && !stale && (
          <div role='alert' className='space-y-2 text-sm'>
            <p>{t('reviewFailed')}</p>
            <p>{failureText(review.error) ?? review.error.message}</p>
            <Button className={SETTINGS_ACTION} variant='outline' onClick={onRetry}>
              {t('retry')}
            </Button>
          </div>
        )}
        {review.data !== undefined && !stale && (
          <>
            <DataplaneSettingsPreflight
              issues={review.data.issues}
              devicesTo={devicesTo}
              inboundsTo={inboundsTo}
              routeTo={routeTo}
            />
            {review.data.impact.status === 'removed' && (
              <p role='alert' className='text-sm text-pretty'>
                {t('impactRemoved', { address: review.data.impact.address })}
              </p>
            )}
            {review.data.impact.status === 'unknown' && (
              <p role='status' className='text-sm text-pretty'>
                {t('impactUnknown')}
              </p>
            )}
          </>
        )}
        <DialogFooter className='min-w-0'>
          <DialogClose disabled={applying} render={<Button className={SETTINGS_ACTION} variant='outline' />}>
            {t('back')}
          </DialogClose>
          <Button
            className={SETTINGS_ACTION}
            disabled={!ready}
            onClick={() => {
              if (ready) onApply(review.data);
            }}
          >
            {t('apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
