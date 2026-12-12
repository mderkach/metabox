import { Download, FileJson2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { useDiagBundleWorkflow } from '@features/Diag/DiagBundle';
import { cn } from '@shared/lib/utils';
import {
  Badge,
  Button,
  Checkbox,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Label,
  QueryFailure,
  SURFACE,
  SURFACE_HEAD,
  SkeletonRows,
} from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsBundlePreview } from './DiagnosticsBundlePreview';
import { DiagnosticsPrivacyDisclosure } from './DiagnosticsPrivacyDisclosure';
import { DiagnosticsTraceBar } from './DiagnosticsTraceBar';

interface DiagnosticsBundleCardProps {
  proxy: string;
}

/** Diagnostic bundle preview, retained-identifier disclosure, bounded trace controls, and local JSON export. */
export function DiagnosticsBundleCard({ proxy }: DiagnosticsBundleCardProps) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const includeTraceId = useId();
  const workflow = useDiagBundleWorkflow(proxy);

  let prepareLabel = t('bundle.actions.prepare');
  if (workflow.bundleQuery.isFetching) {
    prepareLabel = t('bundle.actions.preparing');
  } else if (workflow.hasRequested) {
    prepareLabel = t('bundle.actions.refresh');
  }

  return (
    <section className={cn('flex min-w-0 flex-col overflow-hidden', SURFACE)}>
      <div className={cn(SURFACE_HEAD, 'flex flex-wrap items-center justify-between gap-2')}>
        <div className='min-w-0'>
          <h2 className='text-sm font-semibold'>{t('bundle.title')}</h2>
          <p className='text-xs text-pretty text-muted-foreground'>{t('bundle.subtitle')}</p>
        </div>
        <Badge variant='outline' className='shrink-0 text-xs text-muted-foreground'>
          {t('bundle.fields.nonRestorable')}
        </Badge>
      </div>

      <DiagnosticsTraceBar
        status={workflow.trace.data}
        durationSeconds={workflow.durationSeconds}
        onDurationChange={workflow.setDurationSeconds}
        onStart={() => {
          workflow.startTrace.mutate(workflow.durationSeconds);
        }}
        onStop={() => {
          workflow.stopTrace.mutate();
        }}
        onClear={() => {
          workflow.clearTrace.mutate();
        }}
        isStarting={workflow.startTrace.isPending}
        isStopping={workflow.stopTrace.isPending}
        isClearing={workflow.clearTrace.isPending}
        error={workflow.startTrace.error ?? workflow.stopTrace.error ?? workflow.clearTrace.error}
      />

      <div className='flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3.5 py-2.5'>
        <Button
          size='sm'
          variant='outline'
          className='max-md:min-h-11 pointer-coarse:min-h-11'
          disabled={workflow.bundleQuery.isFetching}
          onClick={workflow.prepare}
        >
          <FileJson2 data-icon='inline-start' />
          {prepareLabel}
        </Button>

        {workflow.hasCapturedTrace && (
          <div className='flex min-h-9 items-center gap-2 max-md:min-h-11 pointer-coarse:min-h-11'>
            <Checkbox
              id={includeTraceId}
              checked={workflow.includeTrace}
              onCheckedChange={(checked) => {
                workflow.setIncludeTrace(checked === true);
              }}
            />
            <Label
              htmlFor={includeTraceId}
              className='flex min-h-9 cursor-pointer items-center text-xs font-normal max-md:min-h-11 pointer-coarse:min-h-11'
            >
              {t('bundle.actions.includeTrace')}
            </Label>
          </div>
        )}

        <Button
          size='sm'
          variant='outline'
          className='max-md:min-h-11 pointer-coarse:min-h-11'
          disabled={!workflow.previewMatchesCurrent}
          onClick={workflow.download}
        >
          <Download data-icon='inline-start' />
          {t('bundle.actions.download')}
        </Button>

        {workflow.hasRequested && !workflow.bundleQuery.isFetching && !workflow.previewMatchesCurrent && (
          <p className='text-xs text-pretty text-signal-warn'>{t('bundle.actions.staleHint')}</p>
        )}
      </div>

      <DiagnosticsPrivacyDisclosure />

      {!workflow.hasRequested && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t('bundle.idle.title')}</EmptyTitle>
            <EmptyDescription className='max-w-prose text-pretty'>{t('bundle.idle.description')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {workflow.hasRequested && workflow.bundleQuery.isPending && <SkeletonRows className='p-4' />}

      {workflow.bundleQuery.isLoadingError && (
        <div className='p-4'>
          <QueryFailure messageKey='source.diag' query={workflow.bundleQuery} />
        </div>
      )}

      {workflow.bundleQuery.data !== undefined && workflow.serialized !== null && (
        <DiagnosticsBundlePreview bundle={workflow.bundleQuery.data} serialized={workflow.serialized} />
      )}
    </section>
  );
}
