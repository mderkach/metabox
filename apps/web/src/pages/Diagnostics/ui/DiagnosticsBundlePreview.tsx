import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DiagnosticBundleWire } from '@entities/Diag';
import { cn } from '@shared/lib/utils';
import { Badge, Button } from '@shared/ui';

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

/** Section navigation pills with per-section status badges and exact JSON file viewer. */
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
    <div className='flex min-w-0 flex-col gap-3 p-4'>
      <div role='tablist' aria-label={t('bundle.title')} className='flex flex-wrap items-center gap-1.5'>
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <Button
              key={tab.id}
              role='tab'
              type='button'
              size='sm'
              aria-selected={isActive}
              variant={isActive ? 'secondary' : 'ghost'}
              className='gap-1.5 max-md:min-h-11 pointer-coarse:min-h-11'
              onClick={() => {
                setSelectedTab(tab.id);
              }}
            >
              <span>{t(`bundle.tabs.${tab.id}`)}</span>
              {tab.status !== undefined && (
                <Badge variant='outline' className={cn('px-1.5 py-0 text-xs', statusClass(tab.status))}>
                  {t(`bundle.sectionStatus.${tab.status}`)}
                </Badge>
              )}
            </Button>
          );
        })}
      </div>

      <DiagnosticsBundleSectionBody bundle={bundle} serialized={serialized} activeTab={activeTab} />
    </div>
  );
}
