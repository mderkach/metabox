import { Stethoscope } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { hasDiagnosticsTarget, type DiagnosticsSearch } from '@entities/Diag';
import { toOutboundTargets, useProxies } from '@entities/Proxy';
import { useDiagRun } from '@features/Diag/DiagRun';
import { SHARED_NS } from '@shared/i18n';
import type { StaticPagePath } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  QueryFailure,
  SURFACE,
  SURFACE_HEAD,
  SkeletonRows,
  TABLE_HEADER,
} from '@shared/ui';
import { PageHeader } from '@widgets/PageHeader';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsBundleCard } from './DiagnosticsBundleCard';
import { DIAGNOSTICS_COLUMN } from './DiagnosticsColumns';
import { DiagnosticsRow } from './DiagnosticsRow';
import { DiagnosticsServiceCard } from './DiagnosticsServiceCard';
import { DiagnosticsSummary } from './DiagnosticsSummary';
import { DiagnosticsTargetSelect } from './DiagnosticsTargetSelect';

/** The header row is also a table row: row numbering starts with it. */
const HEADER_ROWS = 1;

/**
 * Dataplane diagnostics: ports, DNS, nft chains and internet access. The run happens
 * only on the button and without polling: it sends packets from the router and leaves lines
 * in the sing-box log.
 */
export function DiagnosticsPage({
  target: serviceContext = {},
  routesTo,
}: {
  target?: DiagnosticsSearch;
  routesTo?: StaticPagePath;
} = {}) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const proxies = useProxies();
  const targets = useMemo(() => toOutboundTargets(proxies.data), [proxies.data]);
  const [chosen, setChosen] = useState<string | null>(null);
  const { report, start, started } = useDiagRun();
  // Until the user picks a node, the first group is checked: usually
  // it is the selector that the traffic goes through.
  const target = chosen ?? targets.at(0) ?? '';
  const checks = report.data ?? [];
  const hasContext = hasDiagnosticsTarget(serviceContext);
  const contextKey = `${serviceContext.rule ?? ''}:${serviceContext.etag ?? ''}:${serviceContext.service ?? ''}:${String(serviceContext.draft === true)}`;

  return (
    <>
      <PageHeader title={t('section.diagnostics', { ns: SHARED_NS })} />

      <div className='flex min-h-0 grow flex-col gap-5 overflow-y-auto px-4 py-5 *:w-full *:max-w-[90rem] *:shrink-0 sm:px-6'>
        {hasContext && <DiagnosticsServiceCard key={contextKey} target={serviceContext} routesTo={routesTo} />}

        <section className={cn('flex min-w-0 flex-col overflow-hidden', SURFACE)}>
          {hasContext && (
            <div className={SURFACE_HEAD}>
              <h2 className='text-sm font-semibold'>{t('title')}</h2>
            </div>
          )}
          <div className='flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3.5 py-2.5'>
            <DiagnosticsTargetSelect targets={targets} target={target} onTargetChange={setChosen} />
            <Button
              size='sm'
              variant={hasContext ? 'outline' : 'default'}
              className='max-md:min-h-11 pointer-coarse:min-h-11'
              disabled={report.isFetching}
              onClick={() => {
                start(target);
              }}
            >
              <Stethoscope data-icon='inline-start' />
              {report.isFetching ? t('run.pending') : t('run.action')}
            </Button>
            <p className='max-w-prose text-xs text-pretty text-muted-foreground'>{t('run.hint')}</p>
          </div>

          {!started && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t('idle.title')}</EmptyTitle>
                <EmptyDescription className='max-w-prose text-pretty'>{t('idle.description')}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {started && report.isPending && <SkeletonRows className='p-4' />}

          {report.isLoadingError && (
            <div className='p-4'>
              <QueryFailure messageKey='source.diag' query={report} />
            </div>
          )}

          {checks.length > 0 && <DiagnosticsSummary checks={checks} />}

          {checks.length > 0 && (
            <div role='table' aria-label={t('title')} aria-rowcount={checks.length + HEADER_ROWS}>
              <div role='rowgroup'>
                <div
                  role='row'
                  aria-rowindex={1}
                  className={cn(DIAGNOSTICS_COLUMN.Row, 'bg-table-head py-2 max-md:sr-only', TABLE_HEADER)}
                >
                  <span role='columnheader' className={DIAGNOSTICS_COLUMN.Name}>
                    {t('column.check')}
                  </span>
                  <span role='columnheader' className={DIAGNOSTICS_COLUMN.Status}>
                    {t('column.status')}
                  </span>
                  <span role='columnheader' className={DIAGNOSTICS_COLUMN.Result}>
                    {t('column.result')}
                  </span>
                </div>
              </div>

              <div role='rowgroup'>
                {checks.map((check, position) => (
                  <DiagnosticsRow key={check.name} check={check} rowIndex={position + 1 + HEADER_ROWS} />
                ))}
              </div>
            </div>
          )}
        </section>

        <DiagnosticsBundleCard proxy={target} />
      </div>
    </>
  );
}
