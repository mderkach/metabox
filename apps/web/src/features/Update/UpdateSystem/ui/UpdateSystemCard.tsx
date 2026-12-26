import { Link } from '@tanstack/react-router';
import { Download, FileUp, Info, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CONFIG_SECTION, readConfiguredOutbounds, readSectionNodes, useConfig } from '@entities/Config';
import { useConfigPath, useDaemonStatus } from '@entities/Daemon';
import { hasAnyUpdate, useUpdates } from '@entities/Update';
import type { StaticPagePath } from '@shared/lib/navigation';
import { cn } from '@shared/lib/utils';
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

  const { outboundTags, providerPrefixes } = useMemo(() => {
    const raw = configQuery.data?.text;
    if (raw === undefined || raw === '') return { outboundTags: [] as string[], providerPrefixes: [] as string[] };
    const seen = new Set<string>();
    const tags: string[] = [];
    const prefixes = new Set<string>();
    const addTag = (tag: string, type: string) => {
      if (tag === '' || NON_PROXY_OUTBOUNDS.has(type) || seen.has(tag)) return;
      seen.add(tag);
      tags.push(tag);
    };

    for (const entry of readConfiguredOutbounds(raw).entries) {
      addTag(entry.tag, entry.type);
    }

    const providers = readSectionNodes(raw, CONFIG_SECTION.Providers);
    for (const [providerIdx, provider] of providers.entries()) {
      if (typeof provider !== 'object' || provider === null) continue;
      const providerType: unknown = Reflect.get(provider, 'type');
      const rawProviderTag: unknown = Reflect.get(provider, 'tag');
      const providerTag =
        typeof rawProviderTag === 'string' && rawProviderTag !== '' ? rawProviderTag : String(providerIdx);

      if (providerType === 'remote' || providerType === 'local') {
        prefixes.add(providerTag);
        continue;
      }

      if (providerType !== 'inline') continue;
      const inlineOutbounds: unknown = Reflect.get(provider, 'outbounds');
      if (!Array.isArray(inlineOutbounds)) continue;
      if (Reflect.get(provider, 'remove_emojis') === true) {
        const hasSelectable = inlineOutbounds.some(
          (node) => typeof node === 'object' && node !== null && Reflect.get(node, 'type') !== 'block'
        );
        if (hasSelectable) prefixes.add(providerTag);
        continue;
      }

      const counts = new Map<string, number>();
      for (const [memberIdx, node] of inlineOutbounds.entries()) {
        if (typeof node !== 'object' || node === null) continue;
        const rawTag: unknown = Reflect.get(node, 'tag');
        const rawType: unknown = Reflect.get(node, 'type');
        const baseTag = typeof rawTag === 'string' ? rawTag : '';
        const nodeType = typeof rawType === 'string' ? rawType : '';
        const nextCount = (counts.get(baseTag) ?? 0) + 1;
        counts.set(baseTag, nextCount);
        if (nodeType === 'block') continue;
        const memberTag = nextCount > 1 ? `${baseTag} #${String(nextCount)}` : baseTag;
        const fullTag = memberTag !== '' ? `${providerTag}/${memberTag}` : `${providerTag}/${String(memberIdx)}`;
        addTag(fullTag, nodeType);
      }
    }

    return { outboundTags: tags, providerPrefixes: [...prefixes] };
  }, [configQuery.data?.text]);

  const updatable = updates !== undefined && hasAnyUpdate(updates);
  const installDisabled = blocker !== null || panelUpdating;

  return (
    <Card id='updates' className={cn('scroll-mt-4', className)}>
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
          <Alert role='note' className='bg-muted/40'>
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
            <AlertDescription className='flex flex-wrap items-center justify-between gap-2 text-xs'>
              <span>{t('blocked.dirty')}</span>
              <Link
                to={configTo}
                className='inline-flex items-center font-medium text-primary underline underline-offset-4 hover:text-primary-hover pointer-coarse:min-h-11'
              >
                {t('blocked.dirtyLink')}
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {blocker === 'apply_active' && (
          <Alert role='note' className='bg-muted/40'>
            <TriangleAlert aria-hidden='true' className='text-signal-warn' />
            <AlertDescription className='text-xs'>{t('blocked.applyActive')}</AlertDescription>
          </Alert>
        )}

        {updates !== undefined && !updates.packageManagerAvailable && (
          <Alert role='note' className='bg-muted/40'>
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
            {updates !== undefined && (
              <UpdateSystemControls
                updates={updates}
                outboundTags={outboundTags}
                providerPrefixes={providerPrefixes}
                configLoaded={configQuery.data !== undefined}
              />
            )}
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
          <UpdateSystemUploadDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            disabled={installDisabled}
            installedVersion={updates.installedMetabox}
            architectures={[]}
          />
        </>
      )}
    </Card>
  );
}
