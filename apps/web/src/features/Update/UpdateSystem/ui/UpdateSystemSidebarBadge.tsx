import { ArrowUpCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDaemonReachable } from '@entities/Daemon';
import { hasAnyUpdate, hasPanelUpdate, useUpdates } from '@entities/Update';
import type { StaticPagePath } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { UpdateSystemReleaseDialog } from './UpdateSystemReleaseDialog';

export function UpdateSystemSidebarBadge({
  collapsed,
  settingsTo,
  configTo,
}: {
  collapsed: boolean;
  settingsTo: StaticPagePath;
  configTo?: StaticPagePath;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const reachable = useDaemonReachable();
  const updatesQuery = useUpdates({ enabled: reachable, showError: false });
  const [open, setOpen] = useState(false);

  const updates = updatesQuery.data;
  if (!reachable || updates === undefined || !hasAnyUpdate(updates)) {
    return null;
  }

  const panelUpdatable = hasPanelUpdate(updates);
  const targetVersion = panelUpdatable ? updates.metabox?.latest : updates.core?.latest;
  const label =
    panelUpdatable && targetVersion !== undefined
      ? t('sidebar.updateTo', { version: targetVersion })
      : t('sidebar.updateCore');

  return (
    <>
      {collapsed ? (
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label={t('sidebar.badgeLabel', { version: targetVersion ?? '' })}
          title={label}
          className='text-primary hover:text-primary'
          onClick={() => {
            setOpen(true);
          }}
        >
          <ArrowUpCircle aria-hidden='true' className='size-4' />
        </Button>
      ) : (
        <button
          type='button'
          className={cn(
            'inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/25 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
          )}
          onClick={() => {
            setOpen(true);
          }}
        >
          <ArrowUpCircle aria-hidden='true' className='size-3.5 shrink-0' />
          <span className='truncate font-mono'>{label}</span>
        </button>
      )}

      <UpdateSystemReleaseDialog
        open={open}
        onOpenChange={setOpen}
        updates={updates}
        settingsTo={settingsTo}
        configTo={configTo}
      />
    </>
  );
}
