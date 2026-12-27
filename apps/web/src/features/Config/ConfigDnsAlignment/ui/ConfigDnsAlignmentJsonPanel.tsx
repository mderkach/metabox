import { Link } from '@tanstack/react-router';
import type { JSONPath } from 'jsonc-parser';
import { CheckCircle2, ChevronDown, Info, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PageLink } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Alert, AlertDescription, Button, buttonVariants, Card } from '@shared/ui';

import { CONFIG_DNS_ALIGNMENT_NS } from '../i18n/ConfigDnsAlignment.namespace.generated';
import { useDnsAlignmentRepair } from '../model/ConfigDnsAlignment.draft';
import { ConfigDnsAlignmentItem } from './ConfigDnsAlignmentItem';

export function ConfigDnsAlignmentJsonPanel({
  text,
  activeFindingId,
  simpleLink,
  onJumpPath,
}: {
  text: string;
  activeFindingId?: string;
  simpleLink?: PageLink;
  onJumpPath: (path: JSONPath) => void;
}) {
  const { t } = useTranslation(CONFIG_DNS_ALIGNMENT_NS);
  const { summary, stale, feedback, stageRepair } = useDnsAlignmentRepair(text);
  const [expanded, setExpanded] = useState(activeFindingId !== undefined);
  const [prevFindingId, setPrevFindingId] = useState(activeFindingId);

  if (activeFindingId !== prevFindingId) {
    setPrevFindingId(activeFindingId);
    if (activeFindingId !== undefined) {
      setExpanded(true);
    }
  }

  const hasFindings = summary.status === 'ready' && summary.findings.length > 0;
  const isUnknown = summary.status === 'unknown';
  const showExpandButton = hasFindings || isUnknown || summary.unknownRules.length > 0;

  let summaryText: string;
  if (isUnknown) {
    summaryText = t('json.summaryUnknown');
  } else if (hasFindings) {
    summaryText = t('json.summaryMismatch', { count: summary.findings.length });
  } else {
    summaryText = t('json.summaryOk', { count: summary.alignedCount });
  }

  let summaryIcon = <CheckCircle2 className='size-4 shrink-0 text-signal-ok' aria-hidden='true' />;
  if (hasFindings) {
    summaryIcon = <TriangleAlert className='size-4 shrink-0 text-signal-warn' aria-hidden='true' />;
  } else if (isUnknown) {
    summaryIcon = <Info className='size-4 shrink-0 text-muted-foreground' aria-hidden='true' />;
  }

  return (
    <Card
      size='sm'
      data-slot='dns-alignment-json-panel'
      className={cn('shrink-0 gap-0 py-0', hasFindings && 'border-signal-warn/40')}
    >
      <div className='flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm'>
        <div className='flex min-w-0 items-center gap-2'>
          {summaryIcon}
          <span className='min-w-0 font-medium wrap-anywhere'>{summaryText}</span>
        </div>

        <div className='flex flex-wrap items-center gap-1.5'>
          {showExpandButton && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              aria-expanded={expanded}
              onClick={() => {
                setExpanded((current) => !current);
              }}
              className='pointer-coarse:min-h-11'
            >
              {expanded ? t('json.closePanel') : t('json.openPanel')}
              <ChevronDown
                aria-hidden='true'
                className={cn(
                  'size-3.5 shrink-0 transition-transform duration-(--motion-exit) motion-reduce:transition-none',
                  expanded && 'rotate-180'
                )}
              />
            </Button>
          )}
          {simpleLink !== undefined && (
            <Link
              {...simpleLink}
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'pointer-coarse:min-h-11')}
            >
              {t('actions.openSimple')}
            </Link>
          )}
        </div>
      </div>

      {feedback !== null && (
        <div className='px-3 pb-2'>
          <Alert role={feedback.kind === 'staged' ? 'status' : 'alert'}>
            <AlertDescription>{t(`feedback.${feedback.kind}`)}</AlertDescription>
          </Alert>
        </div>
      )}

      {expanded && showExpandButton && (
        <div className='max-h-44 min-w-0 overflow-y-auto border-t border-border/70 sm:max-h-64'>
          {isUnknown && (
            <p className='px-3.5 py-2.5 text-xs text-pretty text-muted-foreground'>
              {t(summary.unknownReason === 'draft' ? 'unknown.draft' : 'unknown.ingress')}
            </p>
          )}

          {hasFindings && (
            <>
              <div className='min-w-0 divide-y divide-border'>
                {summary.findings.map((finding) => (
                  <ConfigDnsAlignmentItem
                    key={finding.id}
                    text={text}
                    finding={finding}
                    stale={stale}
                    showLines
                    highlighted={activeFindingId === finding.id}
                    onStage={stageRepair}
                    onJumpPath={onJumpPath}
                  />
                ))}
              </div>
              {summary.findings.some((finding) => finding.clashRuleModeAssumed) && (
                <p className='border-t border-border bg-muted/30 px-3.5 py-2 text-xs text-pretty text-muted-foreground'>
                  {t('banner.clashRuleMode')}
                </p>
              )}
            </>
          )}

          {summary.status === 'ready' && summary.unknownRules.length > 0 && (
            <p className='border-t border-border px-3.5 py-2 text-xs text-pretty text-muted-foreground'>
              {t('banner.unknownRules', { count: summary.unknownRules.length })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
