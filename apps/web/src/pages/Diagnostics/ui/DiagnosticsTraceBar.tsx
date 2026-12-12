import { Circle, Square, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { DiagnosticTraceStatusWire } from '@entities/Diag';
import { TRACE_DURATION_OPTIONS, type TraceDurationSeconds } from '@features/Diag/DiagBundle';
import { Badge, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';

const KIB = 1024;

function formatKiB(bytes: number): string {
  return `${Math.max(Math.round(bytes / KIB), bytes > 0 ? 1 : 0)} KiB`;
}

function isTraceDuration(value: number): value is TraceDurationSeconds {
  return (TRACE_DURATION_OPTIONS as readonly number[]).includes(value);
}

interface DiagnosticsTraceBarProps {
  status: DiagnosticTraceStatusWire | undefined;
  durationSeconds: TraceDurationSeconds;
  onDurationChange: (seconds: TraceDurationSeconds) => void;
  onStart: () => void;
  onStop: () => void;
  onClear: () => void;
  isStarting: boolean;
  isStopping: boolean;
  isClearing: boolean;
  error?: Error | null;
}

/** Optional bounded reproduction trace toolbar with tabular countdown and polite screen-reader status. */
export function DiagnosticsTraceBar({
  status,
  durationSeconds,
  onDurationChange,
  onStart,
  onStop,
  onClear,
  isStarting,
  isStopping,
  isClearing,
  error,
}: DiagnosticsTraceBarProps) {
  const { t } = useTranslation(DIAGNOSTICS_NS);

  const isRecording = status?.state === 'recording';
  const isCaptured = status?.state === 'captured';

  let announcement = '';
  if (status?.truncated === true) {
    announcement = t('bundle.trace.announceTruncated', { dropped: status.dropped_entries });
  } else if (isRecording) {
    announcement = t('bundle.trace.announceStarted', { seconds: status.duration_seconds ?? durationSeconds });
  } else if (isCaptured) {
    announcement = t('bundle.trace.announceStopped', { count: status.entry_count });
  }

  const durationItems = TRACE_DURATION_OPTIONS.map((seconds) => ({
    value: String(seconds),
    label: t('bundle.trace.durationOption', { seconds }),
  }));

  return (
    <div className='flex flex-col gap-2 border-b border-border px-3.5 py-2.5'>
      <div className='flex flex-wrap items-center gap-2'>
        <Select
          items={durationItems}
          value={String(durationSeconds)}
          disabled={isRecording || isStarting}
          onValueChange={(value: string | null) => {
            if (value === null) return;
            const parsed = Number.parseInt(value, 10);
            if (isTraceDuration(parsed)) {
              onDurationChange(parsed);
            }
          }}
        >
          <SelectTrigger
            size='sm'
            aria-label={t('bundle.trace.durationLabel')}
            className='w-28 max-md:min-h-11 pointer-coarse:min-h-11'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {durationItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isRecording ? (
          <Button
            size='sm'
            variant='destructive'
            className='max-md:min-h-11 pointer-coarse:min-h-11'
            disabled={isStopping}
            onClick={onStop}
          >
            <Square data-icon='inline-start' />
            {t('bundle.trace.stop')}
          </Button>
        ) : (
          <Button
            size='sm'
            variant='outline'
            className='max-md:min-h-11 pointer-coarse:min-h-11'
            disabled={isStarting}
            onClick={onStart}
          >
            <Circle data-icon='inline-start' />
            {t('bundle.trace.start')}
          </Button>
        )}

        {isRecording && (
          <Badge variant='secondary' className='font-mono text-xs tabular-nums'>
            {t('bundle.trace.recording', {
              remaining: status.remaining_seconds ?? 0,
              used: formatKiB(status.byte_size),
              max: formatKiB(status.max_bytes),
            })}
          </Badge>
        )}

        {isCaptured && (
          <>
            <Badge variant='secondary' className='font-mono text-xs tabular-nums'>
              {t('bundle.trace.captured', {
                count: status.entry_count,
                used: formatKiB(status.byte_size),
              })}
            </Badge>
            <Button
              size='sm'
              variant='ghost'
              className='max-md:min-h-11 pointer-coarse:min-h-11'
              disabled={isClearing}
              onClick={onClear}
            >
              <Trash2 data-icon='inline-start' />
              {t('bundle.trace.clear')}
            </Button>
          </>
        )}

        {status?.truncated === true && (
          <Badge variant='outline' className='text-xs text-signal-warn tabular-nums'>
            {t('bundle.trace.truncated', { dropped: status.dropped_entries })}
          </Badge>
        )}
      </div>

      {status?.core_stream === 'core_log_disabled' && (
        <p className='text-xs text-pretty text-signal-warn'>{t('bundle.trace.coreDisabled')}</p>
      )}
      {status?.core_stream === 'runtime_unavailable' && (
        <p className='text-xs text-pretty text-signal-warn'>{t('bundle.trace.coreUnavailable')}</p>
      )}
      {error !== undefined && error !== null && (
        <p role='alert' className='text-xs text-pretty text-destructive'>
          {error.message || t('bundle.trace.actionFailed')}
        </p>
      )}

      <div aria-live='polite' aria-atomic='true' className='sr-only'>
        {announcement}
      </div>
    </div>
  );
}
