import { Route } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  SERVICE_STATUS,
  toConfirmedStatus,
  useClashConfigs,
  useDaemonReachable,
  useServiceState,
} from '@entities/Daemon';
import { failureText } from '@shared/api';
import { SHARED_NS } from '@shared/i18n';
import { cn } from '@shared/lib/utils';
import { PENDING_REVEAL, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from '@shared/ui';

import { useAppliedConfigText, useClashModePending, useSetClashMode } from '../api';
import { hasClashModeRules, registerModeTrigger, unregisterModeTrigger } from '../model';
import { toClashModeLabels } from './DaemonMode.labels';

/**
 * Runtime routing mode. It has no apply bar or confirmation: the config file
 * does not change.
 *
 * A dropdown, not segments: the mode set is open, since sing-box adds the
 * `clash_mode` values from config rules to the built-in ones, and segments for
 * such a set would not fit the phone width.
 *
 * In screen headers (`inHeader`) the control renders only while the core runs
 * and the applied config has route or DNS rules with `clash_mode`.
 */
export function DaemonModeSwitch({ inHeader = false }: { inHeader?: boolean }) {
  const { t } = useTranslation(SHARED_NS);
  const reachable = useDaemonReachable();
  const service = useServiceState();
  const clash = useClashConfigs();
  const setMode = useSetClashMode();
  const modePending = useClashModePending();
  const ownTriggerRef = useRef<HTMLButtonElement | null>(null);

  const serviceStatus = service.data === undefined ? null : toConfirmedStatus(service.data);
  const coreStopped = inHeader && (!reachable || (serviceStatus !== null && serviceStatus !== SERVICE_STATUS.Running));
  const hasMultipleModes = (clash.data?.modeList.length ?? 0) > 1;
  const configText = useAppliedConfigText(!coreStopped && hasMultipleModes);
  const hasModeRules = configText !== undefined && hasClashModeRules(configText);
  const hidden = inHeader && (coreStopped || !hasMultipleModes || !hasModeRules);

  const bindTrigger = useCallback(function bindModeTrigger(node: HTMLButtonElement | null) {
    const previous = ownTriggerRef.current;
    ownTriggerRef.current = node;

    if (node !== null) {
      registerModeTrigger(node);
    } else if (previous !== null) {
      unregisterModeTrigger(previous);
    }
  }, []);

  useEffect(function cleanupModeTrigger() {
    return function releaseModeTrigger() {
      if (ownTriggerRef.current !== null) {
        unregisterModeTrigger(ownTriggerRef.current);
      }
    };
  }, []);

  const modeList = clash.data?.modeList;
  const labels = useMemo(
    () => (modeList === undefined ? new Map<string, string>() : toClashModeLabels(t, modeList, configText)),
    [t, modeList, configText]
  );

  if (hidden) return null;

  if (clash.isPending) {
    return <Skeleton aria-hidden='true' className={cn('h-8 w-32', PENDING_REVEAL)} />;
  }

  if (clash.data === undefined) {
    const reason = failureText(clash.error) ?? clash.error.message;

    return <span className='text-sm text-muted-foreground'>{t('clashMode.unavailable', { reason })}</span>;
  }

  const { mode } = clash.data;
  const current = labels.get(mode) ?? mode;
  const label = t(inHeader ? 'clashMode.routing' : 'clashMode.label');

  return (
    <Select
      items={clash.data.modeList.map((value) => ({ value, label: labels.get(value) ?? value }))}
      value={mode}
      onValueChange={(value: string | null) => {
        if (!modePending && value !== null && value !== mode) {
          setMode.mutate({
            mode: value,
            undo: { previousMode: mode, modeLabel: labels.get(value) ?? value },
          });
        }
      }}
    >
      <SelectTrigger
        ref={bindTrigger}
        aria-disabled={modePending}
        aria-busy={modePending}
        aria-label={`${label}: ${current}`}
        title={inHeader ? current : undefined}
        className={cn('min-w-0', inHeader && 'max-sm:w-full sm:max-w-88')}
      >
        {inHeader && <Route aria-hidden='true' className='shrink-0 text-muted-foreground' />}
        <SelectValue className={inHeader ? 'min-w-0' : undefined} placeholder={current}>
          {inHeader ? <span className='truncate'>{current}</span> : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        align={inHeader ? 'end' : 'center'}
        alignItemWithTrigger={false}
        className='w-auto max-w-[calc(100vw-2rem)] min-w-(--anchor-width)'
      >
        {clash.data.modeList.map((value) => (
          <SelectItem key={value} value={value} className='*:whitespace-normal'>
            {labels.get(value) ?? value}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
