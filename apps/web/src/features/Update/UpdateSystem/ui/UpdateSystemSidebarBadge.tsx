import { ArrowUpCircle } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { isApplyActive, useDaemonReachable, useDaemonStatus } from '@entities/Daemon';
import { hasAnyUpdate, hasPanelUpdate, useUpdates } from '@entities/Update';
import type { StaticPagePath } from '@shared/lib/navigation';
import { Button } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { normalizeVersion } from '../lib/UpdateSystem.format';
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
  const status = useDaemonStatus();
  const updatesQuery = useUpdates({ enabled: reachable, showError: false });
  const [open, setOpen] = useState(false);

  const updates = updatesQuery.data;
  if (!reachable || updates === undefined || !hasAnyUpdate(updates)) {
    return null;
  }

  const coreUpdating =
    isApplyActive(status.data?.coreTransaction?.phase) || isApplyActive(updates.coreTransaction?.phase);
  const panelUpdatable = hasPanelUpdate(updates);
  const rawTarget = panelUpdatable ? updates.metabox?.latest : updates.core?.latest;
  const targetVersion = rawTarget !== undefined ? normalizeVersion(rawTarget) : undefined;
  const titleText =
    panelUpdatable && targetVersion !== undefined
      ? t('sidebar.badgeLabel', { version: targetVersion })
      : t('sidebar.updateCore');

  return (
    <>
      {collapsed ? (
        <Button
          variant='ghost'
          size='icon-sm'
          disabled={coreUpdating}
          aria-label={t('sidebar.badgeLabel', { version: targetVersion ?? '' })}
          title={titleText}
          className='text-primary-hover hover:text-primary-hover dark:text-primary dark:hover:text-primary'
          onClick={() => {
            setOpen(true);
          }}
        >
          <ArrowUpCircle aria-hidden='true' className='size-4' />
        </Button>
      ) : (
        <Button
          variant='outline'
          size='sm'
          disabled={coreUpdating}
          className='max-w-full rounded-full border-primary/30 bg-primary/10 px-2.5 text-xs font-medium text-foreground hover:bg-primary/20 dark:border-primary/30 dark:bg-primary/15 dark:hover:bg-primary/25'
          onClick={() => {
            setOpen(true);
          }}
        >
          <ArrowUpCircle aria-hidden='true' className='size-3.5 shrink-0 text-primary-hover dark:text-primary' />
          <span className='truncate'>
            {panelUpdatable && targetVersion !== undefined ? (
              <Trans
                t={t}
                i18nKey='sidebar.updateTo'
                values={{ version: targetVersion }}
                components={{ ver: <span className='font-mono' /> }}
              />
            ) : (
              t('sidebar.updateCore')
            )}
          </span>
        </Button>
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
