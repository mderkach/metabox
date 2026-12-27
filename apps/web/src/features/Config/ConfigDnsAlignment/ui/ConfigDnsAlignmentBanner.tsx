import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { DnsAlignmentFinding } from '@entities/Config';
import type { PageLink } from '@shared/lib/navigation';
import { Alert, AlertDescription, AlertTitle } from '@shared/ui';

import { CONFIG_DNS_ALIGNMENT_NS } from '../i18n/ConfigDnsAlignment.namespace.generated';
import { useDnsAlignmentRepair } from '../model/ConfigDnsAlignment.draft';
import { ConfigDnsAlignmentItem } from './ConfigDnsAlignmentItem';

export function ConfigDnsAlignmentBanner({
  text,
  rawFindingLink,
}: {
  text: string;
  rawFindingLink?: (finding: DnsAlignmentFinding) => PageLink;
}) {
  const { t } = useTranslation(CONFIG_DNS_ALIGNMENT_NS);
  const { summary, stale, feedback, stageRepair } = useDnsAlignmentRepair(text);

  if (summary.status === 'unknown') {
    const reasonKey = summary.unknownReason === 'draft' ? 'unknown.draft' : 'unknown.ingress';
    return (
      <div className='min-w-0 space-y-2' data-slot='dns-alignment-banner'>
        {feedback !== null && (
          <Alert role={feedback.kind === 'staged' ? 'status' : 'alert'}>
            <AlertDescription>{t(`feedback.${feedback.kind}`)}</AlertDescription>
          </Alert>
        )}
        <Alert className='border-signal-warn/40 bg-signal-warn/10'>
          <TriangleAlert className='text-signal-warn' aria-hidden='true' />
          <AlertTitle>{t(reasonKey)}</AlertTitle>
        </Alert>
      </div>
    );
  }

  if (summary.findings.length === 0 && summary.unknownRules.length === 0 && feedback === null) {
    return null;
  }

  return (
    <div className='min-w-0 space-y-2.5' data-slot='dns-alignment-banner'>
      {feedback !== null && (
        <Alert role={feedback.kind === 'staged' ? 'status' : 'alert'}>
          <AlertDescription>{t(`feedback.${feedback.kind}`)}</AlertDescription>
        </Alert>
      )}

      {summary.findings.length > 0 && (
        <div
          role='region'
          aria-label={t('banner.title', { count: summary.findings.length })}
          className='min-w-0 overflow-hidden rounded-xl border border-signal-warn/40 bg-card'
        >
          <div className='flex items-start gap-2.5 border-b border-border bg-signal-warn/10 px-3.5 py-3'>
            <TriangleAlert className='mt-0.5 size-4 shrink-0 text-signal-warn' aria-hidden='true' />
            <div className='min-w-0 space-y-0.5'>
              <p className='text-sm font-medium text-pretty text-foreground'>
                {t('banner.title', { count: summary.findings.length })}
              </p>
              <p className='max-w-help-text text-xs text-pretty text-muted-foreground'>{t('banner.subtitle')}</p>
            </div>
          </div>

          <div className='min-w-0 divide-y divide-border'>
            {summary.findings.map((finding) => (
              <ConfigDnsAlignmentItem
                key={finding.id}
                text={text}
                finding={finding}
                stale={stale}
                onStage={stageRepair}
                openJsonLink={rawFindingLink?.(finding)}
              />
            ))}
          </div>

          {summary.findings.some((finding) => finding.clashRuleModeAssumed) && (
            <p className='max-w-help-text border-t border-border bg-muted/30 px-3.5 py-2 text-xs text-pretty text-muted-foreground'>
              {t('banner.clashRuleMode')}
            </p>
          )}
        </div>
      )}

      {summary.unknownRules.length > 0 && (
        <p className='max-w-help-text text-xs text-pretty text-muted-foreground'>
          {t('banner.unknownRules', { count: summary.unknownRules.length })}
        </p>
      )}
    </div>
  );
}
