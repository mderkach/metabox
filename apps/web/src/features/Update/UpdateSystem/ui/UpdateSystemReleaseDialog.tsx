import { Link } from '@tanstack/react-router';
import { CircleAlert, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  UpdateChainStore,
  hasCoreUpdate,
  hasPanelUpdate,
  needsCoreBeforePanel,
  type UpdatesState,
} from '@entities/Update';
import { SHARED_NS } from '@shared/i18n';
import type { StaticPagePath } from '@shared/lib/navigation';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  DIALOG_SIZE,
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@shared/ui';

import { useStartCoreUpdate, useStartPanelUpdateOnline } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { useUpdateBlocker } from '../lib/UpdateSystem.blocker';
import { formatUpdateInstallError, isRollbackPackageUnavailableError } from '../lib/UpdateSystem.error';
import { UpdateSystemNotes } from './UpdateSystemNotes';

export function UpdateSystemReleaseDialog({
  open,
  onOpenChange,
  updates,
  settingsTo,
  configTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  updates: UpdatesState;
  settingsTo?: StaticPagePath;
  configTo?: StaticPagePath;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const blocker = useUpdateBlocker(updates.packageManagerAvailable);
  const coreMutation = useStartCoreUpdate();
  const panelMutation = useStartPanelUpdateOnline({ showError: false });
  const [allowWithoutRollback, setAllowWithoutRollback] = useState(false);

  const panelUpdatable = hasPanelUpdate(updates);
  const coreUpdatable = hasCoreUpdate(updates);
  const needsCoreFirst = needsCoreBeforePanel(updates);
  const isSubmitting = coreMutation.isPending || panelMutation.isPending;
  const activeError = coreMutation.error ?? panelMutation.error;
  const rollbackUnavailable = isRollbackPackageUnavailableError(activeError);

  const handleOpenChange = (next: boolean) => {
    if (!next && isSubmitting) return;
    if (!next) {
      coreMutation.reset();
      panelMutation.reset();
      setAllowWithoutRollback(false);
    }
    onOpenChange(next);
  };

  const handleConfirm = () => {
    if (blocker !== null || isSubmitting) return;
    coreMutation.reset();
    panelMutation.reset();

    if (needsCoreFirst) {
      UpdateChainStore.getState().setChainPanelAfterCore(panelUpdatable);
      coreMutation.mutate(undefined, {
        onSuccess: () => {
          onOpenChange(false);
        },
        onError: () => {
          UpdateChainStore.getState().setChainPanelAfterCore(false);
        },
      });
      return;
    }

    panelMutation.mutate({ allowWithoutRollback });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={DIALOG_SIZE.List}>
        <DialogCloseButton label={t('action.close', { ns: SHARED_NS })} />
        <DialogHeader>
          <div className='flex flex-wrap items-center gap-2 pr-8'>
            <DialogTitle>{t('modal.title')}</DialogTitle>
            {updates.metabox !== undefined && (
              <Badge variant='secondary'>
                {t(updates.metabox.source === 'github' ? 'status.sourceGithub' : 'status.sourceFeed')}
              </Badge>
            )}
          </div>
          <DialogDescription className='flex flex-col gap-1 font-mono text-xs'>
            {panelUpdatable && updates.metabox !== undefined && (
              <span className='wrap-anywhere'>
                {t('modal.panelDelta', { from: updates.installedMetabox, to: updates.metabox.latest })}
              </span>
            )}
            {coreUpdatable && updates.core !== undefined && updates.installedCore !== undefined && (
              <span className='wrap-anywhere'>
                {t('modal.coreDelta', { from: updates.installedCore, to: updates.core.latest })}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className='flex min-h-0 flex-col gap-3'>
          <div className='flex flex-col gap-1.5'>
            <h3 className='text-xs font-medium tracking-wider text-muted-foreground uppercase'>
              {t('modal.notesHeading')}
            </h3>
            <div className='max-h-56 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3'>
              {updates.metabox?.notes !== undefined && updates.metabox.notes.trim() !== '' ? (
                <UpdateSystemNotes markdown={updates.metabox.notes} />
              ) : (
                <p className='text-sm text-muted-foreground'>{t('modal.noNotes')}</p>
              )}
            </div>
          </div>

          {blocker === 'dirty' && (
            <Alert>
              <TriangleAlert aria-hidden='true' className='text-signal-warn' />
              <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
                <span>{t('blocked.dirty')}</span>
                {configTo !== undefined && (
                  <Link
                    to={configTo}
                    className='font-medium text-primary underline-offset-4 hover:underline'
                    onClick={() => {
                      handleOpenChange(false);
                    }}
                  >
                    {t('blocked.dirtyLink')}
                  </Link>
                )}
              </AlertDescription>
            </Alert>
          )}

          {blocker === 'apply_active' && (
            <Alert>
              <TriangleAlert aria-hidden='true' className='text-signal-warn' />
              <AlertDescription>{t('blocked.applyActive')}</AlertDescription>
            </Alert>
          )}

          {blocker === 'unsupported' && (
            <Alert>
              <Info aria-hidden='true' />
              <AlertDescription>{t('blocked.unsupported')}</AlertDescription>
            </Alert>
          )}

          {blocker === null && (
            <p className='text-xs text-muted-foreground'>
              {needsCoreFirst ? t('modal.chainNote') : t('modal.restartNote')}
            </p>
          )}

          {activeError !== null && (
            <Alert variant='destructive'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription className='flex flex-col gap-2 wrap-anywhere'>
                <p>{formatUpdateInstallError(activeError, t)}</p>
                {rollbackUnavailable && (
                  <div className='flex items-center gap-2 pt-1'>
                    <Checkbox
                      id='update-allow-without-rollback'
                      checked={allowWithoutRollback}
                      onCheckedChange={(checked) => {
                        setAllowWithoutRollback(checked === true);
                      }}
                    />
                    <Label htmlFor='update-allow-without-rollback' className='text-xs font-normal text-foreground'>
                      {t('modal.allowWithoutRollback')}
                    </Label>
                  </div>
                )}
              </AlertDescription>
            </Alert>
          )}

          {panelMutation.isPending && (
            <div role='status' className='flex items-center gap-2 text-xs text-muted-foreground'>
              <LoaderCircle aria-hidden='true' className='size-4 shrink-0 animate-spin motion-reduce:animate-none' />
              <span>{t('status.restarting')}</span>
            </div>
          )}
        </div>

        <DialogFooter className='flex-wrap items-center gap-2 sm:justify-between'>
          {settingsTo !== undefined ? (
            <Link
              to={settingsTo}
              className='text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline'
              onClick={() => {
                handleOpenChange(false);
              }}
            >
              {t('modal.settingsLink')}
            </Link>
          ) : (
            <span />
          )}
          <div className='flex items-center gap-2'>
            <Button
              variant='outline'
              disabled={isSubmitting}
              onClick={() => {
                handleOpenChange(false);
              }}
            >
              {t('modal.cancel')}
            </Button>
            <Button
              disabled={
                blocker !== null ||
                isSubmitting ||
                (!panelUpdatable && !coreUpdatable) ||
                (rollbackUnavailable && !allowWithoutRollback)
              }
              onClick={handleConfirm}
            >
              {isSubmitting ? t('modal.starting') : t('modal.confirm')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
