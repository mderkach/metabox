import { Link } from '@tanstack/react-router';
import { Download, FileUp, Info, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { readConfiguredOutbounds, useConfig } from '@entities/Config';
import { useConfigPath, useDaemonStatus } from '@entities/Daemon';
import { hasAnyUpdate, useUpdates } from '@entities/Update';
import type { StaticPagePath } from '@shared/lib/navigation';
import { Alert, AlertDescription, Button, CARD_TITLE, Card, CardContent, CardHeader, QueryFailure } from '@shared/ui';

import { usePanelUpdating } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { useUpdateBlocker } from '../lib/UpdateSystem.blocker';
import { UpdateSystemControls } from './UpdateSystemControls';
import { UpdateSystemReleaseDialog } from './UpdateSystemReleaseDialog';
import { UpdateSystemSelfNotice } from './UpdateSystemSelfNotice';
import { UpdateSystemUploadDialog } from './UpdateSystemUploadDialog';
import { UpdateSystemVersions } from './UpdateSystemVersions';

const NON_PROXY_OUTBOUNDS = new Set(['direct', 'block', 'dns']);

export function UpdateSystemCard({ configTo, className }: { configTo: StaticPagePath; className?: string }) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const status = useDaemonStatus();
  const configPath = useConfigPath();
  const updatesQuery = useUpdates();
  const configQuery = useConfig();
  const panelUpdating = usePanelUpdating();
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const updates = updatesQuery.data;
  const blocker = useUpdateBlocker(updates?.packageManagerAvailable ?? true);

  const outboundTags = useMemo(() => {
    const raw = configQuery.data?.text;
    if (raw === undefined || raw === '') return [];
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const entry of readConfiguredOutbounds(raw).entries) {
      if (NON_PROXY_OUTBOUNDS.has(entry.type) || seen.has(entry.tag)) continue;
      seen.add(entry.tag);
      tags.push(entry.tag);
    }
    return tags;
  }, [configQuery.data?.text]);

  const updatable = updates !== undefined && hasAnyUpdate(updates);
  const installDisabled = blocker !== null || panelUpdating;

  return (
    <Card className={className}>
      <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-2'>
        <h3 className={CARD_TITLE}>{t('title')}</h3>
        {updates !== undefined && updates.packageManagerAvailable && (
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              size='sm'
              disabled={installDisabled || !updatable}
              onClick={() => {
                setReleaseOpen(true);
              }}
            >
              <Download aria-hidden='true' className='size-3.5' />
              {t('controls.update')}
            </Button>
            <Button
              variant='outline'
              size='sm'
              disabled={installDisabled}
              onClick={() => {
                setUploadOpen(true);
              }}
            >
              <FileUp aria-hidden='true' className='size-3.5' />
              {t('controls.upload')}
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent className='flex flex-col gap-3'>
        {updates?.selfUpdate !== undefined && <UpdateSystemSelfNotice outcome={updates.selfUpdate} />}

        {blocker === 'dirty' && (
          <Alert role='note'>
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
            <AlertDescription className='flex flex-wrap items-center justify-between gap-2 text-xs'>
              <span>{t('blocked.dirty')}</span>
              <Link to={configTo} className='font-medium text-primary underline-offset-4 hover:underline'>
                {t('blocked.dirtyLink')}
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {blocker === 'apply_active' && (
          <Alert role='note'>
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
            <AlertDescription className='text-xs'>{t('blocked.applyActive')}</AlertDescription>
          </Alert>
        )}

        {updates !== undefined && !updates.packageManagerAvailable && (
          <Alert role='note'>
            <Info aria-hidden='true' />
            <AlertDescription className='text-xs'>{t('blocked.unsupported')}</AlertDescription>
          </Alert>
        )}

        {updatesQuery.isLoadingError ? (
          <QueryFailure messageKey='source.updates' query={updatesQuery} />
        ) : (
          <>
            <UpdateSystemVersions
              updates={updates}
              pending={updatesQuery.isPending && status.isPending}
              installedPanelFallback={status.data?.version}
              installedCoreFallback={status.data?.singboxVersion}
              configPath={configPath}
            />
            {updates !== undefined && <UpdateSystemControls updates={updates} outboundTags={outboundTags} />}
          </>
        )}
      </CardContent>

      {updates !== undefined && (
        <>
          <UpdateSystemReleaseDialog
            open={releaseOpen}
            onOpenChange={setReleaseOpen}
            updates={updates}
            configTo={configTo}
          />
          <UpdateSystemUploadDialog open={uploadOpen} onOpenChange={setUploadOpen} disabled={installDisabled} />
        </>
      )}
    </Card>
  );
}
