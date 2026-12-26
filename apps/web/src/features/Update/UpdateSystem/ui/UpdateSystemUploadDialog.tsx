import { ChevronDown, CircleAlert, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { formatBytes } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';
import {
  Alert,
  AlertDescription,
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

import { useStartPanelUpdateUpload } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { formatUpdateInstallError, isRollbackPackageUnavailableError } from '../lib/UpdateSystem.error';
import { normalizeVersion, splitSizeTokens } from '../lib/UpdateSystem.format';

export function UpdateSystemUploadDialog({
  open,
  onOpenChange,
  disabled,
  installedVersion,
  architectures = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
  installedVersion?: string;
  architectures?: readonly string[];
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const uploadMutation = useStartPanelUpdateUpload();
  const [packageFile, setPackageFile] = useState<File | null>(null);
  const [previousFile, setPreviousFile] = useState<File | null>(null);
  const [showPrevious, setShowPrevious] = useState(false);
  const [allowWithoutRollback, setAllowWithoutRollback] = useState(false);

  const packageInputRef = useRef<HTMLInputElement>(null);
  const previousInputRef = useRef<HTMLInputElement>(null);
  const allowWithoutRollbackRef = useRef<HTMLSpanElement>(null);

  const rollbackUnavailable = isRollbackPackageUnavailableError(uploadMutation.error);
  const previousVisible = showPrevious || rollbackUnavailable || previousFile !== null;

  useEffect(
    function focusAllowWithoutRollbackOnConflict() {
      if (rollbackUnavailable) {
        allowWithoutRollbackRef.current?.focus();
      }
    },
    [rollbackUnavailable]
  );

  const handleOpenChange = (next: boolean) => {
    if (!next && uploadMutation.isPending) return;
    if (!next) {
      uploadMutation.reset();
      setPackageFile(null);
      setPreviousFile(null);
      setShowPrevious(false);
      setAllowWithoutRollback(false);
      if (packageInputRef.current !== null) packageInputRef.current.value = '';
      if (previousInputRef.current !== null) previousInputRef.current.value = '';
    }
    onOpenChange(next);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || packageFile === null || uploadMutation.isPending) return;

    uploadMutation.mutate({
      file: packageFile,
      previousFile: previousFile ?? undefined,
      allowWithoutRollback,
    });
  };

  const canSubmit =
    !disabled &&
    packageFile !== null &&
    !uploadMutation.isPending &&
    (!rollbackUnavailable || previousFile !== null || allowWithoutRollback);

  const normalizedInstalled =
    installedVersion !== undefined && installedVersion !== '' ? normalizeVersion(installedVersion) : null;
  const archLabel = architectures.length > 0 ? architectures.join(', ') : null;
  const errorParts =
    uploadMutation.error !== null ? splitSizeTokens(formatUpdateInstallError(uploadMutation.error, t)) : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={DIALOG_SIZE.List}>
        <DialogCloseButton label={t('action.close', { ns: SHARED_NS })} />
        <DialogHeader>
          <DialogTitle>{t('upload.title')}</DialogTitle>
          <DialogDescription>{t('upload.description')}</DialogDescription>
          {normalizedInstalled !== null && (
            <p className='text-xs text-muted-foreground'>
              {archLabel !== null ? (
                <Trans
                  t={t}
                  i18nKey='upload.installedWithArch'
                  values={{ version: normalizedInstalled, arch: archLabel }}
                  components={{
                    ver: <span className='font-mono text-foreground' />,
                    arch: <span className='font-mono text-foreground' />,
                  }}
                />
              ) : (
                <Trans
                  t={t}
                  i18nKey='upload.installedInfo'
                  values={{ version: normalizedInstalled }}
                  components={{ ver: <span className='font-mono text-foreground' /> }}
                />
              )}
            </p>
          )}
        </DialogHeader>

        <form onSubmit={handleSubmit} className='flex flex-col gap-4'>
          <div className='flex flex-col gap-1.5'>
            <Label htmlFor='update-apk-file'>{t('upload.packageLabel')}</Label>
            <input
              ref={packageInputRef}
              id='update-apk-file'
              type='file'
              accept='.apk'
              tabIndex={-1}
              className='sr-only'
              disabled={uploadMutation.isPending}
              onChange={(event) => {
                setPackageFile(event.target.files?.[0] ?? null);
                uploadMutation.reset();
              }}
            />
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={uploadMutation.isPending}
                onClick={() => {
                  packageInputRef.current?.click();
                }}
              >
                {t('upload.chooseFile')}
              </Button>
              {packageFile !== null ? (
                <>
                  <span className='min-w-0 font-mono text-xs wrap-anywhere text-foreground'>{packageFile.name}</span>
                  <span className='font-mono text-xs text-muted-foreground tabular-nums'>
                    {formatBytes(packageFile.size)}
                  </span>
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    disabled={uploadMutation.isPending}
                    onClick={() => {
                      setPackageFile(null);
                      if (packageInputRef.current !== null) packageInputRef.current.value = '';
                      uploadMutation.reset();
                    }}
                  >
                    {t('upload.clearFile')}
                  </Button>
                </>
              ) : (
                <span className='text-xs text-muted-foreground'>{t('upload.noFile')}</span>
              )}
            </div>
          </div>

          <div className='flex flex-col gap-2'>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              aria-expanded={previousVisible}
              aria-controls='update-previous-apk-section'
              className='w-fit px-0 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground'
              onClick={() => {
                setShowPrevious((prev) => !prev);
              }}
            >
              <ChevronDown
                aria-hidden='true'
                className={cn(
                  'size-3.5 transition-transform motion-reduce:transition-none',
                  previousVisible && 'rotate-180'
                )}
              />
              {t('upload.previousToggle')}
            </Button>

            {previousVisible && (
              <div
                id='update-previous-apk-section'
                className='flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3'
              >
                <Label htmlFor='update-previous-apk-file'>{t('upload.previousLabel')}</Label>
                <input
                  ref={previousInputRef}
                  id='update-previous-apk-file'
                  type='file'
                  accept='.apk'
                  tabIndex={-1}
                  className='sr-only'
                  disabled={uploadMutation.isPending}
                  onChange={(event) => {
                    setPreviousFile(event.target.files?.[0] ?? null);
                  }}
                />
                <div className='flex flex-wrap items-center gap-2'>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    disabled={uploadMutation.isPending}
                    onClick={() => {
                      previousInputRef.current?.click();
                    }}
                  >
                    {t('upload.chooseFile')}
                  </Button>
                  {previousFile !== null ? (
                    <>
                      <span className='min-w-0 font-mono text-xs wrap-anywhere text-foreground'>
                        {previousFile.name}
                      </span>
                      <span className='font-mono text-xs text-muted-foreground tabular-nums'>
                        {formatBytes(previousFile.size)}
                      </span>
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        disabled={uploadMutation.isPending}
                        onClick={() => {
                          setPreviousFile(null);
                          if (previousInputRef.current !== null) previousInputRef.current.value = '';
                        }}
                      >
                        {t('upload.clearFile')}
                      </Button>
                    </>
                  ) : (
                    <span className='text-xs text-muted-foreground'>{t('upload.noFile')}</span>
                  )}
                </div>
                <p className='text-xs text-muted-foreground'>{t('upload.previousHelp')}</p>
              </div>
            )}
          </div>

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
                      id='upload-allow-without-rollback'
                      checked={allowWithoutRollback}
                      onCheckedChange={(checked) => {
                        setAllowWithoutRollback(checked === true);
                      }}
                    />
                    <Label htmlFor='upload-allow-without-rollback' className='text-xs font-normal text-foreground'>
                      {t('upload.allowWithoutRollback')}
                    </Label>
                  </div>
                )}
              </AlertDescription>
            </Alert>
          )}

          {uploadMutation.isPending && (
            <div role='status' className='flex items-center gap-2 text-xs text-muted-foreground'>
              <LoaderCircle aria-hidden='true' className='size-4 shrink-0 animate-spin motion-reduce:animate-none' />
              <span>{t('status.restarting')}</span>
            </div>
          )}

          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={uploadMutation.isPending}
              onClick={() => {
                handleOpenChange(false);
              }}
            >
              {t('upload.cancel')}
            </Button>
            <Button type='submit' disabled={!canSubmit}>
              {uploadMutation.isPending ? t('upload.uploading') : t('upload.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
