import { useEffect } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import type { Dataplane } from '@entities/Dataplane';
import { failureText } from '@shared/api';
import type { PageLink, StaticPagePath } from '@shared/lib/navigation';
import { Button, Switch } from '@shared/ui';

import { SettingsConfigChangedError } from '../api/DataplaneSettings.api';
import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { useSettingsForm } from '../model/DataplaneSettings.form';
import { SETTINGS_ACTION } from './DataplaneSettings.styles';
import { DataplaneSettingsNetworks } from './DataplaneSettingsNetworks';
import { DataplaneSettingsReview } from './DataplaneSettingsReview';

export function DataplaneSettingsEditor({
  data,
  locked,
  refresh,
  onCancel,
  onApplied,
  devicesTo,
  inboundsTo,
  routeTo,
}: {
  data: Dataplane;
  locked: boolean;
  refresh: () => void;
  onCancel: () => void;
  onApplied: () => void;
  devicesTo: StaticPagePath;
  inboundsTo: PageLink;
  routeTo: PageLink;
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  const state = useSettingsForm(data, locked, refresh, onApplied);
  const busy = locked || state.apply.isPending;
  const focusField = state.form.setFocus;
  useEffect(
    function focusSettingsEditor() {
      focusField('enabled');
    },
    [focusField]
  );
  return (
    <div className='space-y-4 text-sm'>
      <Controller
        control={state.form.control}
        name='enabled'
        render={({ field }) => (
          <label className='flex items-center justify-between gap-6 py-2 pointer-coarse:min-h-11'>
            <span className='min-w-0 wrap-anywhere'>{t('enabled')}</span>
            <Switch
              name={field.name}
              ref={field.ref}
              checked={field.value}
              onBlur={field.onBlur}
              onCheckedChange={field.onChange}
              disabled={busy}
            />
          </label>
        )}
      />
      <Controller
        control={state.form.control}
        name='lanInterface'
        render={({ field }) => (
          <DataplaneSettingsNetworks
            value={field.value}
            saved={data.model.lanInterface}
            onChange={field.onChange}
            disabled={busy}
          />
        )}
      />
      <Controller
        control={state.form.control}
        name='dnsHijack'
        render={({ field }) => (
          <label className='flex items-center justify-between gap-6 py-2 pointer-coarse:min-h-11'>
            <span className='min-w-0 wrap-anywhere'>{t('dns')}</span>
            <Switch
              name={field.name}
              ref={field.ref}
              checked={field.value}
              onBlur={field.onBlur}
              onCheckedChange={field.onChange}
              disabled={busy}
            />
          </label>
        )}
      />
      {state.apply.isError && (
        <div role='alert' className='space-y-1 text-pretty'>
          <p>{t('applyFailed')}</p>
          <p>
            {state.apply.error instanceof SettingsConfigChangedError
              ? t('configChanged')
              : (failureText(state.apply.error) ?? state.apply.error.message)}
          </p>
        </div>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button
          className={SETTINGS_ACTION}
          variant='outline'
          disabled={busy || state.networksBlocked || !state.dirty}
          onClick={state.startReview}
        >
          {t('review')}
        </Button>
        <Button className={SETTINGS_ACTION} variant='ghost' disabled={state.apply.isPending} onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
      <DataplaneSettingsReview
        candidate={state.candidate}
        review={state.review}
        stale={state.stale}
        locked={busy || state.networksBlocked}
        applying={state.apply.isPending}
        onClose={state.closeReview}
        onRetry={() => {
          if (state.candidate !== null) state.review.mutate(state.candidate);
        }}
        onApply={state.applyReviewed}
        devicesTo={devicesTo}
        inboundsTo={inboundsTo}
        routeTo={routeTo}
      />
    </div>
  );
}
