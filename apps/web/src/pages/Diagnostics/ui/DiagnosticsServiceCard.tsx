import { Link } from '@tanstack/react-router';
import { AlertTriangle } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isServiceTargetReason,
  SERVICE_STATUS,
  useServiceDiag,
  useServiceProbeMutation,
  type DiagnosticsSearch,
  type ServiceDiagTarget,
  type ServiceRuleContext,
} from '@entities/Diag';
import type { StaticPagePath } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Alert, AlertDescription, AlertTitle, QueryFailure, SkeletonRows, SURFACE, SURFACE_HEAD } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsObservationsPanel } from './DiagnosticsObservationsPanel';
import { DiagnosticsProbeSection } from './DiagnosticsProbeSection';

function toServiceTarget(search: DiagnosticsSearch): ServiceDiagTarget {
  return {
    ...(search.rule !== undefined ? { index: search.rule - 1 } : {}),
    ...(search.etag !== undefined ? { etag: search.etag } : {}),
    ...(search.service !== undefined ? { service: search.service } : {}),
    ...(search.draft === true ? { draft: true } : {}),
  };
}

function resolveHeadingService(rule: ServiceRuleContext | null, targetService: string | undefined, fallback: string) {
  if (rule !== null && rule.services.length > 0) return rule.services.join(', ');
  if (targetService !== undefined && targetService !== '') return targetService;
  return fallback;
}

function resolveRuleIndex(rule: ServiceRuleContext | null, targetRule: number | undefined): number | null {
  if (rule !== null) return rule.index + 1;
  return targetRule ?? null;
}

function resolveOutboundTypeKey(type: string) {
  switch (type) {
    case 'selector':
      return 'service.outboundType.selector' as const;
    case 'urltest':
      return 'service.outboundType.urltest' as const;
    case 'direct':
      return 'service.outboundType.direct' as const;
    case 'block':
      return 'service.outboundType.block' as const;
    case 'fallback':
      return 'service.outboundType.fallback' as const;
    default:
      return null;
  }
}

function resolveRouteTone(rule: ServiceRuleContext): string {
  if (rule.outboundType === 'direct' || rule.outbound === 'direct') return 'text-route-direct';
  if (rule.outboundType === 'block' || rule.outbound === 'block' || rule.action === 'reject') {
    return 'text-route-block';
  }
  return 'text-route-proxy';
}

export function DiagnosticsServiceCard({ target, routesTo }: { target: DiagnosticsSearch; routesTo?: StaticPagePath }) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const titleId = useId();
  const diagTarget = toServiceTarget(target);
  const query = useServiceDiag(diagTarget);
  const probeMutation = useServiceProbeMutation();
  const report = probeMutation.data?.target ?? query.data;
  const rule = report?.rule ?? null;
  const observations = report?.observations ?? null;
  const headingService = resolveHeadingService(rule, target.service, t('service.fallbackTarget'));
  const displayIndex = resolveRuleIndex(rule, target.rule);
  const outboundTypeKey =
    rule !== null && rule.outboundType !== null ? resolveOutboundTypeKey(rule.outboundType) : null;

  return (
    <section aria-labelledby={titleId} className={cn('flex min-w-0 flex-col overflow-hidden', SURFACE)}>
      <div className={cn('flex flex-wrap items-baseline justify-between gap-2', SURFACE_HEAD)}>
        <div className='min-w-0'>
          <h2 id={titleId} className='text-sm font-semibold wrap-anywhere'>
            {displayIndex !== null
              ? t('service.titleWithIndex', { index: displayIndex, service: headingService })
              : t('service.title', { service: headingService })}
          </h2>
          {rule?.name !== null && rule?.name !== undefined && (
            <p className='text-xs text-muted-foreground'>{rule.name}</p>
          )}
        </div>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          {report !== undefined && (
            <span className='text-xs font-medium text-muted-foreground'>{t(`service.status.${report.status}`)}</span>
          )}
          {routesTo !== undefined && (
            <Link
              to={routesTo}
              className='inline-flex items-center rounded-sm text-xs text-primary underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-md:min-h-11 pointer-coarse:min-h-11'
            >
              {t('service.backToRoutes')}
            </Link>
          )}
        </div>
      </div>

      {query.isPending && <SkeletonRows className='p-4' />}

      {query.isLoadingError && (
        <div className='p-4'>
          <QueryFailure messageKey='source.diag' query={query} />
        </div>
      )}

      {report !== undefined && (report.status !== SERVICE_STATUS.Resolved || rule === null) && (
        <div className='p-4'>
          <Alert>
            <AlertTriangle aria-hidden='true' className='text-signal-warn' />
            <AlertTitle>{t(`service.unresolved.${report.status}`)}</AlertTitle>
            <AlertDescription>
              {report.reason !== null && isServiceTargetReason(report.reason)
                ? t(`service.reason.${report.reason}`)
                : (report.reason ?? t('service.reason.generic'))}
            </AlertDescription>
          </Alert>
        </div>
      )}

      {report !== undefined && report.status === SERVICE_STATUS.Resolved && rule !== null && (
        <>
          <div className='grid min-w-0 grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0'>
            <div className='flex min-w-0 flex-col gap-2 p-4'>
              <h3 className='text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase'>
                {t('service.configured.heading')}
              </h3>
              <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm wrap-anywhere'>
                <dt className='text-muted-foreground'>{t('service.configured.services')}</dt>
                <dd className='font-mono'>{rule.services.join(', ')}</dd>

                <dt className='text-muted-foreground'>{t('service.configured.outbound')}</dt>
                <dd className='flex flex-wrap items-baseline gap-1.5'>
                  <span className={cn('font-mono font-medium', resolveRouteTone(rule))}>
                    {rule.outbound ?? rule.action}
                  </span>
                  {rule.outboundType !== null && (
                    <span className='text-xs text-muted-foreground'>
                      ({outboundTypeKey !== null ? t(outboundTypeKey) : rule.outboundType})
                    </span>
                  )}
                </dd>

                {rule.activeNode !== null && (
                  <>
                    <dt className='text-muted-foreground'>{t('service.configured.activeNode')}</dt>
                    <dd className='font-mono'>{rule.activeNode}</dd>
                  </>
                )}

                {rule.dnsServer !== null && (
                  <>
                    <dt className='text-muted-foreground'>{t('service.configured.dns')}</dt>
                    <dd className='font-mono'>
                      {rule.dnsServer}
                      {rule.dnsDetour !== null && (
                        <span className='ml-1.5 font-sans text-xs text-muted-foreground'>→ {rule.dnsDetour}</span>
                      )}
                    </dd>
                  </>
                )}
              </dl>
            </div>

            <DiagnosticsObservationsPanel
              observations={observations}
              refreshing={query.isFetching}
              onRefresh={() => {
                void query.refetch();
              }}
            />
          </div>

          <DiagnosticsProbeSection target={diagTarget} probeMutation={probeMutation} />
        </>
      )}
    </section>
  );
}
