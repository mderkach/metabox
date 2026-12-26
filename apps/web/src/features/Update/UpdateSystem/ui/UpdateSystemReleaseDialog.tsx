import { Link, useRouterState } from '@tanstack/react-router';
import { CircleAlert, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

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
import { normalizeVersion, splitSizeTokens } from '../lib/UpdateSystem.format';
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
  const notesHeadingId = useId();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const blocker = useUpdateBlocker(updates.packageManagerAvailable);
  const coreMutation = useStartCoreUpdate();
  const panelMutation = useStartPanelUpdateOnline({ showError: false });
  const [allowWithoutRollback, setAllowWithoutRollback] = useState(false);
  const allowWithoutRollbackRef = useRef<HTMLSpanElement>(null);

  const panelUpdatable = hasPanelUpdate(updates);
  const coreUpdatable = hasCoreUpdate(updates);
  const needsCoreFirst = needsCoreBeforePanel(updates);
  const isSubmitting = coreMutation.isPending || panelMutation.isPending;
  const activeError = coreMutation.error ?? panelMutation.error;
  const rollbackUnavailable = isRollbackPackageUnavailableError(activeError);
  const showSettingsLink = settingsTo !== undefined && pathname !== settingsTo;

  useEffect(
    function focusAllowWithoutRollbackOnConflict() {
      if (rollbackUnavailable) {
        allowWithoutRollbackRef.current?.focus();
      }
    },
    [rollbackUnavailable]
  );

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

  const errorParts = activeError !== null ? splitSizeTokens(formatUpdateInstallError(activeError, t)) : null;

  let titleKey: 'modal.titleVersion' | 'modal.titleCore' | null = null;
  let titleVersion: string | null = null;
  if (panelUpdatable && updates.metabox !== undefined) {
    titleKey = 'modal.titleVersion';
    titleVersion = normalizeVersion(updates.metabox.latest);
  } else if (coreUpdatable && updates.core !== undefined) {
    titleKey = 'modal.titleCore';
    titleVersion = normalizeVersion(updates.core.latest);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={DIALOG_SIZE.List}>
        <DialogCloseButton label={t('action.close', { ns: SHARED_NS })} />
        <DialogHeader>
          <div className='flex flex-wrap items-center gap-2 pr-8'>
            <DialogTitle>
              {titleKey !== null && titleVersion !== null ? (
                <Trans
                  t={t}
                  i18nKey={titleKey}
                  values={{ version: titleVersion }}
                  components={{ ver: <span className='font-mono' /> }}
                />
              ) : (
                t('modal.title')
              )}
            </DialogTitle>
            {updates.metabox !== undefined && (
              <Badge variant='secondary'>
                {t(updates.metabox.source === 'github' ? 'status.sourceGithub' : 'status.sourceFeed')}
              </Badge>
            )}
          </div>
          <DialogDescription className='flex flex-col gap-1 font-mono text-xs'>
            {panelUpdatable && updates.metabox !== undefined && (
              <span className='wrap-anywhere'>
                {t('modal.panelDelta', {
                  from: normalizeVersion(updates.installedMetabox),
                  to: normalizeVersion(updates.metabox.latest),
                })}
              </span>
            )}
            {coreUpdatable && updates.core !== undefined && updates.installedCore !== undefined && (
              <span className='wrap-anywhere'>
                {t('modal.coreDelta', {
                  from: normalizeVersion(updates.installedCore),
                  to: normalizeVersion(updates.core.latest),
                })}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className='flex min-h-0 flex-col gap-3'>
          <div className='flex flex-col gap-1.5'>
            <h3 id={notesHeadingId} className='text-xs font-medium text-muted-foreground'>
              {t('modal.notesHeading')}
            </h3>
            <div
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable region must be keyboard-focusable
              tabIndex={0}
              role='region'
              aria-labelledby={notesHeadingId}
              className='max-h-[35dvh] overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
            >
              {updates.metabox?.notes !== undefined && updates.metabox.notes.trim() !== '' ? (
                <UpdateSystemNotes markdown={updates.metabox.notes} />
              ) : (
                <p className='text-sm text-muted-foreground'>{t('modal.noNotes')}</p>
              )}
            </div>
          </div>

          {blocker === 'dirty' && (
            <Alert role='note' className='bg-muted/40'>
              <TriangleAlert aria-hidden='true' className='text-signal-warn' />
              <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
                <span>{t('blocked.dirty')}</span>
                {configTo !== undefined && (
                  <Link
                    to={configTo}
                    className='inline-flex items-center font-medium text-primary underline underline-offset-4 hover:text-primary-hover pointer-coarse:min-h-11'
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
            <Alert role='note' className='bg-muted/40'>
              <TriangleAlert aria-hidden='true' className='text-signal-warn' />
              <AlertDescription>{t('blocked.applyActive')}</AlertDescription>
            </Alert>
          )}

          {blocker === 'core_updating' && (
            <Alert role='note' className='bg-muted/40'>
              <Info aria-hidden='true' />
              <AlertDescription>{t('blocked.coreUpdating')}</AlertDescription>
            </Alert>
          )}

          {blocker === 'unsupported' && (
            <Alert role='note' className='bg-muted/40'>
              <Info aria-hidden='true' />
              <AlertDescription>{t('blocked.unsupported')}</AlertDescription>
            </Alert>
          )}

          {blocker === null && (
            <p className='text-xs text-muted-foreground'>
              {needsCoreFirst ? t('modal.chainNote') : t('modal.restartNote')}
            </p>
          )}

          {errorParts !== null && (
            <Alert variant='destructive' className='bg-muted/40'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription className='flex flex-col gap-2 wrap-anywhere [&_p:not(:last-child)]:mb-0'>
                <p>
                  {errorParts.map((part, index) =>
                    part.mono ? (
                      <span key={index} className='font-mono tabular-nums'>
                        {part.text}
                      </span>
                    ) : (
                      part.text
                    )
                  )}
                </p>
                {rollbackUnavailable && (
                  <div className='flex items-center gap-2 pt-1'>
                    <Checkbox
                      ref={allowWithoutRollbackRef}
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
          {showSettingsLink ? (
            <Link
              to={settingsTo}
              hash='updates'
              className='inline-flex items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground pointer-coarse:min-h-11'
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
