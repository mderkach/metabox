import { CircleAlert, RefreshCw, TriangleAlert } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

import { isUpdateStale, type UpdateRoute, type UpdatesState } from '@entities/Update';
import { cn } from '@shared/lib/utils';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@shared/ui';

import { useCheckUpdates, useSaveUpdateSettings } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { formatCheckedTimestamp } from '../lib/UpdateSystem.format';

const DIRECT_VALUE = '__direct__';

export function UpdateSystemControls({
  updates,
  outboundTags,
  providerPrefixes,
  configLoaded,
}: {
  updates: UpdatesState;
  outboundTags: readonly string[];
  providerPrefixes: readonly string[];
  configLoaded: boolean;
}) {
  const { t, i18n } = useTranslation(UPDATE_SYSTEM_NS);
  const saveSettings = useSaveUpdateSettings();
  const checkUpdates = useCheckUpdates();

  const currentOutbound = updates.route.mode === 'outbound' ? (updates.route.outbound ?? '') : '';
  const selectedValue = currentOutbound !== '' ? currentOutbound : DIRECT_VALUE;
  const slashIndex = currentOutbound.indexOf('/');
  const matchesProviderPrefix = slashIndex > 0 && providerPrefixes.includes(currentOutbound.slice(0, slashIndex));
  const outboundMissing =
    currentOutbound !== '' && configLoaded && !outboundTags.includes(currentOutbound) && !matchesProviderPrefix;
  let selectedRouteLabel = currentOutbound;
  if (selectedValue === DIRECT_VALUE) {
    selectedRouteLabel = t('controls.routeDirect');
  } else if (outboundMissing) {
    selectedRouteLabel = t('controls.routeOutboundMissing', { tag: currentOutbound });
  }

  const stale = isUpdateStale(updates);
  const checkedTime = updates.checkedAt !== undefined ? formatCheckedTimestamp(updates.checkedAt, i18n.language) : null;
  const channelLabel = t(updates.channel === 'testing' ? 'status.channelTesting' : 'status.channelStable');

  const handleToggleDaily = (enabled: boolean) => {
    saveSettings.mutate({
      enabled,
      route: updates.route,
    });
  };

  const handleRouteChange = (value: string | null) => {
    if (value === null) return;
    const nextRoute: UpdateRoute = value === DIRECT_VALUE ? { mode: 'direct' } : { mode: 'outbound', outbound: value };
    saveSettings.mutate({
      enabled: updates.enabled,
      route: nextRoute,
    });
  };

  return (
    <div className='flex flex-col gap-3 border-t border-border pt-3'>
      <div className='flex items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-0.5'>
          <Label htmlFor='updates-daily-switch' className='text-sm font-medium'>
            {t('controls.dailyLabel')}
          </Label>
          <p className='text-xs text-pretty text-muted-foreground'>{t('controls.dailyHelp')}</p>
        </div>
        <Switch
          id='updates-daily-switch'
          checked={updates.enabled}
          disabled={saveSettings.isPending}
          onCheckedChange={handleToggleDaily}
        />
      </div>

      <div className='flex flex-col gap-1.5'>
        <Label htmlFor='updates-route-select' className='text-sm font-medium'>
          {t('controls.routeLabel')}
        </Label>
        <Select value={selectedValue} disabled={saveSettings.isPending} onValueChange={handleRouteChange}>
          <SelectTrigger id='updates-route-select' className='w-full'>
            <SelectValue className={cn(selectedValue !== DIRECT_VALUE && 'font-mono text-xs')}>
              {selectedRouteLabel}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DIRECT_VALUE}>{t('controls.routeDirect')}</SelectItem>
            {outboundMissing && (
              <SelectItem value={currentOutbound}>
                {t('controls.routeOutboundMissing', { tag: currentOutbound })}
              </SelectItem>
            )}
            {outboundTags.map((tag) => (
              <SelectItem key={tag} value={tag}>
                <span className='font-mono text-xs'>{tag}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className='text-xs text-pretty text-muted-foreground'>{t('controls.routeHelp')}</p>
        {outboundMissing && (
          <Alert role='note' className='bg-muted/40'>
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
            <AlertDescription className='text-xs'>
              {t('controls.routeMissingWarning', { tag: currentOutbound })}
            </AlertDescription>
          </Alert>
        )}
      </div>

      <div className='grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground'>
          <span>{t('status.channel', { channel: channelLabel })}</span>
          {updates.metabox !== undefined && (
            <Badge variant='secondary'>
              {t(updates.metabox.source === 'github' ? 'status.sourceGithub' : 'status.sourceFeed')}
            </Badge>
          )}
          {stale && (
            <Badge variant='outline' className='border-signal-warn/50 text-signal-warn'>
              {t('status.stale')}
            </Badge>
          )}
          {checkedTime !== null ? (
            <span>
              <Trans
                t={t}
                i18nKey='status.checkedAt'
                components={{ time: <time dateTime={checkedTime.iso}>{checkedTime.label}</time> }}
              />
            </span>
          ) : (
            <span>{t('status.neverChecked')}</span>
          )}
        </div>
        <Button
          variant='outline'
          size='sm'
          className='shrink-0'
          disabled={checkUpdates.isPending}
          onClick={() => {
            checkUpdates.mutate();
          }}
        >
          <RefreshCw
            aria-hidden='true'
            className={cn('size-3.5', checkUpdates.isPending && 'animate-spin motion-reduce:animate-none')}
          />
          <span className='grid'>
            <span className={cn('col-start-1 row-start-1', checkUpdates.isPending && 'invisible')}>
              {t('controls.checkNow')}
            </span>
            <span
              aria-hidden={!checkUpdates.isPending}
              className={cn('col-start-1 row-start-1', !checkUpdates.isPending && 'invisible')}
            >
              {t('status.checking')}
            </span>
          </span>
        </Button>
      </div>

      {updates.lastErrorCode !== undefined && (
        <Alert role='status' variant={stale ? 'default' : 'destructive'} className='bg-muted/40'>
          {stale ? (
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
          ) : (
            <CircleAlert aria-hidden='true' />
          )}
          <AlertDescription className='flex flex-col gap-1 text-xs wrap-anywhere [&_p:not(:last-child)]:mb-0'>
            <p>{t(`errors.${updates.lastErrorCode}`)}</p>
            {stale && checkedTime !== null && <p>{t('errors.staleDetail', { time: checkedTime.label })}</p>}
            {updates.lastError !== undefined && updates.lastError !== '' && (
              <p className='font-mono text-xs text-muted-foreground'>{updates.lastError}</p>
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
