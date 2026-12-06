import { useTranslation } from 'react-i18next';

import { toDataplaneNetworkChoices, useDataplaneNetworks } from '@entities/Dataplane';
import { Button, Checkbox, QueryFailure, SkeletonRows } from '@shared/ui';

import { DATAPLANE_SETTINGS_NS } from '../i18n/DataplaneSettings.namespace.generated';
import { sameNetworks } from '../model/DataplaneSettings.model';
import { SETTINGS_ACTION } from './DataplaneSettings.styles';

export function DataplaneSettingsNetworks({
  value,
  saved,
  onChange,
  disabled,
}: {
  value: readonly string[];
  saved: readonly string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(DATAPLANE_SETTINGS_NS);
  const inventory = useDataplaneNetworks();
  const choices = toDataplaneNetworkChoices(inventory.data ?? [], saved);
  return (
    <fieldset disabled={disabled} className='min-w-0 space-y-2'>
      <legend className='mb-2 font-medium'>{t('networks')}</legend>
      <p className='text-sm text-pretty text-muted-foreground'>{t('networksHelp')}</p>
      {inventory.isPending && <SkeletonRows />}
      {inventory.isError && (
        <>
          <p role='status' className='text-sm text-pretty'>
            {t('inventoryUnavailable')}
          </p>
          {!sameNetworks(value, saved) && (
            <Button
              className={SETTINGS_ACTION}
              variant='outline'
              onClick={() => {
                onChange([...saved]);
              }}
            >
              {t('restoreNetworks')}
            </Button>
          )}
          <QueryFailure messageKey='source.dataplaneNetworks' query={inventory} />
        </>
      )}
      {!inventory.isPending && choices.length === 0 && (
        <p className='text-sm text-muted-foreground'>{t('inventoryEmpty')}</p>
      )}
      {choices.map((choice) => {
        const selected = value.includes(choice.device);
        const unavailable = choice.unavailableReason !== null;
        const label =
          choice.name === choice.device || choice.device === '' ? choice.name : `${choice.name} · ${choice.device}`;
        return (
          <label
            key={choice.key}
            className='flex min-w-0 items-start gap-3 rounded-md border border-border p-3 text-sm pointer-coarse:min-h-11'
          >
            <Checkbox
              checked={selected}
              aria-label={label}
              disabled={
                disabled || inventory.isError || inventory.isPending || (unavailable && !saved.includes(choice.device))
              }
              onCheckedChange={(checked) => {
                onChange(checked ? [...value, choice.device] : value.filter((device) => device !== choice.device));
              }}
            />
            <span className='min-w-0 space-y-1 wrap-anywhere'>
              <span className='block'>{label}</span>
              {choice.aliases.length > 0 && (
                <span className='block text-xs text-muted-foreground'>
                  {t('aliases', { names: choice.aliases.join(', ') })}
                </span>
              )}
              {choice.unavailableReason !== null && (
                <span className='block text-xs text-muted-foreground'>
                  {t(`networkReason.${choice.unavailableReason}`)}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
