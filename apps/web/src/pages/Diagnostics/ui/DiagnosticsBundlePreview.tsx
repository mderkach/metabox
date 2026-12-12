import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DiagnosticBundleWire } from '@entities/Diag';
import { cn } from '@shared/lib/utils';
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/ui';

import { DIAGNOSTICS_NS } from '../i18n/Diagnostics.namespace.generated';
import { DiagnosticsBundleSectionBody, type BundlePreviewTab } from './DiagnosticsBundleSectionBody';

interface DiagnosticsBundlePreviewProps {
  bundle: DiagnosticBundleWire;
  serialized: string;
}

type SectionStatus = 'ok' | 'skipped' | 'unavailable';

interface TabDef {
  id: BundlePreviewTab;
  status?: SectionStatus;
}

const VALID_TABS = new Set<string>(['system', 'settings', 'network', 'config', 'logs', 'trace', 'exact']);

function isBundlePreviewTab(value: string): value is BundlePreviewTab {
  return VALID_TABS.has(value);
}

function toSectionStatus(raw: string): SectionStatus {
  if (raw === 'ok' || raw === 'skipped' || raw === 'unavailable') {
    return raw;
  }
  return 'unavailable';
}

function statusClass(status: SectionStatus): string {
  switch (status) {
    case 'ok':
      return 'text-signal-ok';
    case 'skipped':
      return 'text-muted-foreground';
    case 'unavailable':
      return 'text-signal-warn';
  }
}

/** Section navigation tabs with per-section status badges and exact JSON file viewer. */
export function DiagnosticsBundlePreview({ bundle, serialized }: DiagnosticsBundlePreviewProps) {
  const { t } = useTranslation(DIAGNOSTICS_NS);
  const [selectedTab, setSelectedTab] = useState<BundlePreviewTab>('system');

  const tabs: TabDef[] = [
    { id: 'system', status: toSectionStatus(bundle.system.status) },
    { id: 'settings', status: toSectionStatus(bundle.settings.status) },
    { id: 'network', status: toSectionStatus(bundle.network.status) },
    { id: 'config', status: toSectionStatus(bundle.config.status) },
    { id: 'logs', status: toSectionStatus(bundle.logs.status) },
    ...(bundle.trace !== undefined ? [{ id: 'trace' as const, status: toSectionStatus(bundle.trace.status) }] : []),
    { id: 'exact' },
  ];

  const activeTab: BundlePreviewTab = tabs.some((tab) => tab.id === selectedTab) ? selectedTab : 'system';

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        if (typeof value === 'string' && isBundlePreviewTab(value)) {
          setSelectedTab(value);
        }
      }}
      className='flex min-w-0 flex-col gap-3 p-4'
    >
      <TabsList
        variant='line'
        aria-label={t('bundle.title')}
        className='h-auto w-full flex-wrap justify-start gap-x-2 gap-y-1 border-b border-border pb-1.5 group-data-horizontal/tabs:h-auto'
      >
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.id}
            value={tab.id}
            className='h-auto flex-none gap-1.5 px-2 py-1.5 text-xs max-md:min-h-11 pointer-coarse:min-h-11'
          >
            <span>{t(`bundle.tabs.${tab.id}`)}</span>
            {tab.status !== undefined && (
              <Badge variant='outline' className={cn('px-1.5 py-0 text-xs', statusClass(tab.status))}>
                {t(`bundle.sectionStatus.${tab.status}`)}
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value={activeTab} className='min-w-0'>
        <DiagnosticsBundleSectionBody bundle={bundle} serialized={serialized} activeTab={activeTab} />
      </TabsContent>
    </Tabs>
  );
}
