import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import {
  Button,
  DIALOG_SIZE,
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/ui';

import { useStartPanelUpdateUpload } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { isRollbackPackageUnavailableError } from '../lib/UpdateSystem.error';
import { normalizeVersion } from '../lib/UpdateSystem.format';
import { UpdateSystemUploadErrorAlert } from './UpdateSystemUploadErrorAlert';
import { UpdateSystemUploadFileField } from './UpdateSystemUploadFileField';
import { UpdateSystemUploadRollbackSection } from './UpdateSystemUploadRollbackSection';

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
          <UpdateSystemUploadFileField
            id='update-apk-file'
            label={t('upload.packageLabel')}
            file={packageFile}
            inputRef={packageInputRef}
            disabled={uploadMutation.isPending}
            onSelect={(file) => {
              setPackageFile(file);
              setAllowWithoutRollback(false);
              uploadMutation.reset();
            }}
            onClear={() => {
              setPackageFile(null);
              setAllowWithoutRollback(false);
              uploadMutation.reset();
            }}
          />

          <UpdateSystemUploadRollbackSection
            visible={previousVisible}
            previousFile={previousFile}
            inputRef={previousInputRef}
            disabled={uploadMutation.isPending}
            onToggle={() => {
              setShowPrevious((prev) => !prev);
            }}
            onSelect={setPreviousFile}
            onClear={() => {
              setPreviousFile(null);
            }}
          />

          {uploadMutation.error !== null && (
            <UpdateSystemUploadErrorAlert
              error={uploadMutation.error}
              rollbackUnavailable={rollbackUnavailable}
              allowWithoutRollback={allowWithoutRollback}
              allowWithoutRollbackRef={allowWithoutRollbackRef}
              onAllowWithoutRollbackChange={setAllowWithoutRollback}
            />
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
