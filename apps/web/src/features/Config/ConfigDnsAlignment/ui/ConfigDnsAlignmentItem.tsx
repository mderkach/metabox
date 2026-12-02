import { Link } from '@tanstack/react-router';
import type { JSONPath } from 'jsonc-parser';
import { ArrowRight, ChevronDown, TriangleAlert, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { DnsAlignmentFinding, PathEndpoint } from '@entities/Config';
import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Badge, Button, buttonVariants } from '@shared/ui';

import { CONFIG_DNS_ALIGNMENT_NS } from '../i18n/ConfigDnsAlignment.namespace.generated';
import { jsonPathLine } from '../model/ConfigDnsAlignment.draft';

const COMPACT_ITEMS_LIMIT = 2;

function formatEndpoint(
  endpoint: PathEndpoint,
  t: ReturnType<typeof useTranslation<typeof CONFIG_DNS_ALIGNMENT_NS>>['t']
): string {
  switch (endpoint.kind) {
    case 'direct':
      return t('item.pathDirect');
    case 'proxy':
      return t('item.pathProxy', { tag: endpoint.outbound });
    case 'local':
      return t('item.pathLocal');
    case 'fakeip':
      return t('item.pathFakeip');
    case 'block':
      return t('item.pathBlock');
    case 'unknown':
      return t('item.pathUnknown');
  }
}

function formatDnsOrigin(
  finding: DnsAlignmentFinding,
  t: ReturnType<typeof useTranslation<typeof CONFIG_DNS_ALIGNMENT_NS>>['t']
): string {
  switch (finding.dnsMatch.kind) {
    case 'rule':
      return t('item.dnsOriginRule', { number: finding.dnsMatch.index + 1, server: finding.dnsMatch.server });
    case 'final':
      return t('item.dnsOriginFinal', { server: finding.dnsMatch.server });
    case 'implicitFirst':
      return t('item.dnsOriginFirst', { server: finding.dnsMatch.server });
    case 'implicitLocal':
      return t('item.dnsOriginImplicitLocal');
  }
}

function formatRepairHint(
  finding: DnsAlignmentFinding,
  t: ReturnType<typeof useTranslation<typeof CONFIG_DNS_ALIGNMENT_NS>>['t']
): string {
  const { repair } = finding;
  if (!repair.supported) {
    return t(`repair.unsupported.${repair.reason}`);
  }
  if (repair.strategy === 'extendRule') {
    return t('repair.hintExtend', {
      number: repair.targetRuleIndex + 1,
      server: repair.targetServer,
      items: repair.items.join(', '),
    });
  }
  if (repair.strategy === 'replaceRuleServer') {
    return t('repair.hintReplace', {
      number: repair.targetRuleIndex + 1,
      server: repair.targetServer,
    });
  }
  if (finding.dnsMatch.kind === 'rule') {
    return t('repair.hintInsert', {
      number: repair.insertIndex + 1,
      server: repair.targetServer,
    });
  }
  return t('repair.hintInsertAtEnd', { server: repair.targetServer });
}

export function ConfigDnsAlignmentItem({
  text,
  finding,
  stale,
  showLines = false,
  highlighted = false,
  onStage,
  openJsonLink,
  openSimpleLink,
  onJumpPath,
}: {
  text: string;
  finding: DnsAlignmentFinding;
  stale: boolean;
  showLines?: boolean;
  highlighted?: boolean;
  onStage: (findingId: string) => void;
  openJsonLink?: PageLink;
  openSimpleLink?: PageLink;
  onJumpPath?: (path: JSONPath) => void;
}) {
  const { t } = useTranslation(CONFIG_DNS_ALIGNMENT_NS);
  const routeRuleNumber = finding.routeRuleIndex + 1;
  const routeLine = showLines ? jsonPathLine(text, finding.routeRulePath) : null;
  const dnsLine = showLines ? jsonPathLine(text, finding.dnsNodePath) : null;
  const trafficLabel = formatEndpoint(finding.routePath, t);
  const dnsLabel = formatEndpoint(finding.dnsPathObj, t);
  const dnsOriginLabel = formatDnsOrigin(finding, t);
  const matcherLabel = t(`matchers.${finding.matcherKey}`);
  const visibleItems = finding.items.slice(0, COMPACT_ITEMS_LIMIT);
  const hiddenCount = finding.items.length - visibleItems.length;

  return (
    <article
      data-slot='dns-alignment-finding'
      data-finding-id={finding.id}
      className={cn(
        'min-w-0 rounded-lg border border-border/80 bg-background/85 p-3 text-sm',
        highlighted && 'border-signal-warn ring-1 ring-signal-warn/50'
      )}
    >
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='flex min-w-0 flex-wrap items-center gap-1.5'>
          <TriangleAlert className='size-3.5 shrink-0 text-signal-warn' aria-hidden='true' />
          <span className='font-medium'>{t('item.routeRule', { number: routeRuleNumber })}</span>
          {routeLine !== null && (
            <span className='text-xs text-muted-foreground tabular-nums'>
              ({t('item.lineTag', { line: routeLine })})
            </span>
          )}
          <Badge variant='outline' className='text-xs font-normal'>
            {matcherLabel}
          </Badge>
        </div>

        <div className='flex min-w-0 flex-wrap items-center gap-1'>
          {visibleItems.map((item) => (
            <code
              key={item}
              className='max-w-full rounded bg-muted px-1.5 py-0.5 font-mono text-xs wrap-anywhere text-foreground'
            >
              {item}
            </code>
          ))}
          {hiddenCount > 0 && (
            <span className='text-xs text-muted-foreground'>{t('item.moreItems', { count: hiddenCount })}</span>
          )}
        </div>
      </div>

      <div className='mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs'>
        <span className='min-w-0 wrap-anywhere'>
          <span className='text-muted-foreground'>{t('item.trafficLabel')}: </span>
          <strong className='font-medium text-foreground'>{trafficLabel}</strong>
        </span>
        <ArrowRight className='size-3 shrink-0 text-muted-foreground' aria-hidden='true' />
        <span className='min-w-0 wrap-anywhere'>
          <span className='text-muted-foreground'>{t('item.dnsLabel')}: </span>
          <strong className='font-medium text-signal-warn'>{dnsLabel}</strong>
          <span className='text-muted-foreground'> ({dnsOriginLabel})</span>
        </span>
      </div>

      <details className='group mt-2 text-xs text-muted-foreground'>
        <summary className='inline-flex cursor-pointer list-none items-center gap-1 rounded py-1 font-medium text-foreground/85 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden'>
          <ChevronDown
            aria-hidden='true'
            className='size-3.5 shrink-0 transition-transform duration-(--motion-exit) group-open:rotate-180 motion-reduce:transition-none'
          />
          {t('explain.toggle')}
        </summary>
        <div className='mt-1.5 max-w-help-text space-y-1 rounded-md bg-muted/45 p-2.5 text-xs wrap-anywhere text-foreground/90'>
          <p>
            {t('explain.route', {
              number: routeRuleNumber,
              matcher: matcherLabel,
              items: finding.items.join(', '),
              traffic: trafficLabel,
            })}
          </p>
          <p>
            {t('explain.dns', {
              origin: dnsOriginLabel,
              dns: dnsLabel,
            })}
          </p>
          {finding.clashRuleModeAssumed && <p className='text-muted-foreground'>{t('explain.clashNote')}</p>}
        </div>
      </details>

      <div className='mt-2.5 flex flex-col gap-2 border-t border-border/60 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'>
        <p className='max-w-help-text min-w-0 flex-1 text-xs text-pretty text-muted-foreground'>
          {formatRepairHint(finding, t)}
        </p>

        <div className='flex flex-wrap items-center gap-1.5'>
          {finding.repair.supported && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={stale}
              onClick={() => {
                onStage(finding.id);
              }}
              className='pointer-coarse:min-h-11'
            >
              <Wrench className='size-3.5' aria-hidden='true' />
              {t('repair.stageAction')}
            </Button>
          )}

          {onJumpPath !== undefined && (
            <>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={() => {
                  onJumpPath(finding.routeRulePath);
                }}
                className='pointer-coarse:min-h-11'
              >
                {routeLine !== null
                  ? t('actions.jumpRouteLine', { number: routeRuleNumber, line: routeLine })
                  : t('actions.jumpRoute', { number: routeRuleNumber })}
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={() => {
                  onJumpPath(finding.dnsNodePath);
                }}
                className='pointer-coarse:min-h-11'
              >
                {dnsLine !== null ? t('actions.jumpDnsLine', { line: dnsLine }) : t('actions.jumpDns')}
              </Button>
            </>
          )}

          {openJsonLink !== undefined && (
            <Link
              {...openJsonLink}
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'pointer-coarse:min-h-11')}
            >
              {t('actions.openJson')}
            </Link>
          )}

          {openSimpleLink !== undefined && (
            <Link
              {...openSimpleLink}
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'pointer-coarse:min-h-11')}
            >
              {t('actions.openSimple')}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
