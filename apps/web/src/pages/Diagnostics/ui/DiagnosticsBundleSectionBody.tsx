import { useTranslation } from 'react-i18next';

import type { DiagnosticBundleWire } from '@entities/Diag';
import { cn } from '@shared/lib/utils';
import { JSON_CODE } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';

export type BundlePreviewTab = 'system' | 'settings' | 'network' | 'config' | 'logs' | 'trace' | 'exact';

const SECTION_REASON_KEY = {
  config_missing: 'bundle.sectionReason.config_missing',
  config_unreadable: 'bundle.sectionReason.config_unreadable',
  log_unavailable: 'bundle.sectionReason.log_unavailable',
  network_utilities_unavailable: 'bundle.sectionReason.network_utilities_unavailable',
  observer_unavailable: 'bundle.sectionReason.observer_unavailable',
  checks_failed: 'bundle.sectionReason.checks_failed',
  no_trace_captured: 'bundle.sectionReason.no_trace_captured',
  tracer_unavailable: 'bundle.sectionReason.tracer_unavailable',
} as const;

type SectionReasonKey = keyof typeof SECTION_REASON_KEY;

function isSectionReasonKey(value: string): value is SectionReasonKey {
  return value in SECTION_REASON_KEY;
}

function SectionNotice({ reason }: { reason?: string }) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const text =
    reason !== undefined && isSectionReasonKey(reason)
      ? t(SECTION_REASON_KEY[reason])
      : (reason ?? t('bundle.sectionStatus.unavailable'));

  return <p className='text-xs text-pretty text-muted-foreground'>{text}</p>;
}

function KeyValueList({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <dl className='grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2'>
      {rows.map((row) => (
        <div key={row.label} className='flex min-w-0 flex-col gap-0.5'>
          <dt className='text-muted-foreground'>{row.label}</dt>
          <dd className='min-w-0 font-mono break-all text-foreground'>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface DiagnosticsBundleSectionBodyProps {
  bundle: DiagnosticBundleWire;
  serialized: string;
  activeTab: BundlePreviewTab;
}

/** Renders the currently selected diagnostic bundle section or the exact serialized JSON file. */
export function DiagnosticsBundleSectionBody({ bundle, serialized, activeTab }: DiagnosticsBundleSectionBodyProps) {
  const { t } = useTranslation(DIAGNOSTICS_NS);

  if (activeTab === 'exact') {
    return (
      <pre
        data-testid='diagnostic-bundle-exact-json'
        className={cn(
          JSON_CODE,
          'max-h-[28rem] overflow-auto rounded-md border border-border bg-muted/40 p-3 [font-feature-settings:"calt"_0] whitespace-pre'
        )}
      >
        {serialized}
      </pre>
    );
  }

  if (activeTab === 'system') {
    const data = bundle.system.data;
    if (bundle.system.status !== 'ok' || data === undefined) {
      return <SectionNotice reason={bundle.system.reason} />;
    }
    const rev = data.loaded_revision;
    return (
      <div className='flex flex-col gap-3'>
        <KeyValueList
          rows={[
            { label: t('bundle.fields.daemonVersion'), value: data.daemon_version },
            { label: t('bundle.fields.coreVersion'), value: data.core.version ?? '—' },
            { label: t('bundle.fields.serviceStatus'), value: data.service?.status ?? '—' },
            {
              label: t('bundle.fields.uptime'),
              value: t('bundle.trace.durationOption', { seconds: bundle.daemon_uptime_seconds }),
            },
            {
              label: t('bundle.fields.loadedRevision'),
              value:
                rev?.proven === true && rev.match
                  ? t('bundle.fields.revisionMatched')
                  : t('bundle.fields.revisionUnverified'),
            },
          ]}
        />
        {data.service?.lastError !== undefined && data.service.lastError !== '' && (
          <pre className={cn(JSON_CODE, 'max-h-40 overflow-auto rounded border border-border bg-muted/40 p-2')}>
            {data.service.lastError}
          </pre>
        )}
      </div>
    );
  }

  if (activeTab === 'settings') {
    const data = bundle.settings.data;
    if (bundle.settings.status !== 'ok' || data === undefined) {
      return <SectionNotice reason={bundle.settings.reason} />;
    }
    const flag = (enabled: boolean) => (enabled ? t('bundle.fields.enabled') : t('bundle.fields.disabled'));
    let interceptionChecksValue = t('bundle.sectionStatus.unavailable');
    if (bundle.diagnostics.status === 'ok') {
      interceptionChecksValue = t('bundle.sectionStatus.ok');
    } else if (bundle.diagnostics.reason !== undefined && isSectionReasonKey(bundle.diagnostics.reason)) {
      interceptionChecksValue = t(SECTION_REASON_KEY[bundle.diagnostics.reason]);
    }

    return (
      <KeyValueList
        rows={[
          { label: t('bundle.fields.authEnabled'), value: flag(data.auth_enabled) },
          { label: t('bundle.fields.mcpEnabled'), value: flag(data.mcp_enabled) },
          { label: t('bundle.fields.httpsEnabled'), value: flag(data.https_enabled) },
          { label: t('bundle.fields.logLevel'), value: data.log_level },
          {
            label: t('bundle.fields.confirmWindow'),
            value: t('bundle.trace.durationOption', { seconds: data.confirm_window_seconds }),
          },
          {
            label: t('bundle.fields.interception'),
            value: data.dataplane !== undefined ? flag(data.dataplane.enabled) : t('bundle.sectionStatus.unavailable'),
          },
          {
            label: t('bundle.fields.interceptionChecks'),
            value: interceptionChecksValue,
          },
        ]}
      />
    );
  }

  if (activeTab === 'network') {
    const data = bundle.network.data;
    if (bundle.network.status !== 'ok' || data === undefined) {
      return <SectionNotice reason={bundle.network.reason} />;
    }
    const blocks = [data.ip_rules, data.ipv4_routes, data.table_routes, data.nft_metabox].filter(
      (block): block is string => block !== undefined && block !== ''
    );

    return (
      <div className='flex flex-col gap-3'>
        {data.nft_chains !== undefined && data.nft_chains.length > 0 && (
          <p className='font-mono text-xs break-all text-muted-foreground'>{data.nft_chains.join(', ')}</p>
        )}
        <pre
          className={cn(
            JSON_CODE,
            'max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 [font-feature-settings:"calt"_0] whitespace-pre'
          )}
        >
          {blocks.join('\n\n') || '—'}
        </pre>
      </div>
    );
  }

  if (activeTab === 'config') {
    const data = bundle.config.data;
    if (bundle.config.status !== 'ok' || data === undefined) {
      return <SectionNotice reason={bundle.config.reason} />;
    }
    return (
      <div className='flex flex-col gap-3'>
        <KeyValueList
          rows={[
            { label: t('bundle.fields.configSum'), value: data.sum ?? '—' },
            {
              label: t('bundle.fields.localRuleSets'),
              value:
                data.local_rule_sets !== undefined && data.local_rule_sets.length > 0
                  ? data.local_rule_sets
                      .map((rs) => `${rs.name} (${t('bundle.fields.bytesSize', { bytes: rs.size })})`)
                      .join(', ')
                  : '—',
            },
          ]}
        />
        <pre
          className={cn(
            JSON_CODE,
            'max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 [font-feature-settings:"calt"_0] whitespace-pre'
          )}
        >
          {data.masked_json}
        </pre>
      </div>
    );
  }

  if (activeTab === 'logs') {
    const data = bundle.logs.data;
    if (bundle.logs.status !== 'ok' || data === undefined) {
      return <SectionNotice reason={bundle.logs.reason} />;
    }
    const lines = data.entries.map((e) => `[${e.time ?? ''}] ${e.level ?? ''} ${e.message}`.trim()).join('\n');
    return (
      <div className='flex flex-col gap-2'>
        <div className='flex flex-wrap items-center gap-3 text-xs text-muted-foreground'>
          <span>
            {t('bundle.fields.logSource')}: <strong className='font-mono text-foreground'>{data.source}</strong>
          </span>
          <span className='tabular-nums'>{t('bundle.fields.entriesCount', { count: data.entries.length })}</span>
        </div>
        <pre
          className={cn(
            JSON_CODE,
            'max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 [font-feature-settings:"calt"_0] whitespace-pre'
          )}
        >
          {lines || '—'}
        </pre>
      </div>
    );
  }

  const trace = bundle.trace;
  if (trace?.status !== 'ok') {
    return <SectionNotice reason={trace?.reason} />;
  }
  const traceLines = (trace.entries ?? []).map((e) => `[${e.time}] ${e.source}/${e.level} ${e.message}`).join('\n');

  return (
    <div className='flex flex-col gap-2'>
      <div className='flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums'>
        <span>{t('bundle.fields.entriesCount', { count: trace.entries?.length ?? 0 })}</span>
        {trace.meta?.truncated === true && (
          <span className='text-signal-warn'>{t('bundle.fields.truncatedOutput')}</span>
        )}
      </div>
      <pre
        className={cn(
          JSON_CODE,
          'max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 [font-feature-settings:"calt"_0] whitespace-pre'
        )}
      >
        {traceLines || '—'}
      </pre>
    </div>
  );
}
