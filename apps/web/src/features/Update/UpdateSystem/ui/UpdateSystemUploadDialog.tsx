import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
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
  Input,
  Label,
} from '@shared/ui';

import { useStartPanelUpdateUpload } from '../api/UpdateSystem.api';
import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { formatUpdateInstallError, isRollbackPackageUnavailableError } from '../lib/UpdateSystem.error';

export function UpdateSystemUploadDialog({
  open,
  onOpenChange,
  disabled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const uploadMutation = useStartPanelUpdateUpload();
  const [packageFile, setPackageFile] = useState<File | null>(null);
  const [previousFile, setPreviousFile] = useState<File | null>(null);
  const [allowWithoutRollback, setAllowWithoutRollback] = useState(false);

  const rollbackUnavailable = isRollbackPackageUnavailableError(uploadMutation.error);

  const handleOpenChange = (next: boolean) => {
    if (!next && uploadMutation.isPending) return;
    if (!next) {
      uploadMutation.reset();
      setPackageFile(null);
      setPreviousFile(null);
      setAllowWithoutRollback(false);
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={DIALOG_SIZE.List}>
        <DialogCloseButton label={t('action.close', { ns: SHARED_NS })} />
        <DialogHeader>
          <DialogTitle>{t('upload.title')}</DialogTitle>
          <DialogDescription>{t('upload.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className='flex flex-col gap-4'>
          <div className='flex flex-col gap-1.5'>
            <Label htmlFor='update-apk-file'>{t('upload.packageLabel')}</Label>
            <Input
              id='update-apk-file'
              type='file'
              accept='.apk'
              disabled={uploadMutation.isPending}
              onChange={(event) => {
                setPackageFile(event.target.files?.[0] ?? null);
                uploadMutation.reset();
              }}
            />
          </div>

          <div className='flex flex-col gap-1.5'>
            <Label htmlFor='update-previous-apk-file'>{t('upload.previousLabel')}</Label>
            <Input
              id='update-previous-apk-file'
              type='file'
              accept='.apk'
              disabled={uploadMutation.isPending}
              onChange={(event) => {
                setPreviousFile(event.target.files?.[0] ?? null);
              }}
            />
            <p className='text-xs text-muted-foreground'>{t('upload.previousHelp')}</p>
          </div>

          {uploadMutation.error !== null && (
            <Alert variant='destructive'>
              <CircleAlert aria-hidden='true' />
              <AlertDescription className='flex flex-col gap-2 wrap-anywhere'>
                <p>{formatUpdateInstallError(uploadMutation.error, t)}</p>
                {rollbackUnavailable && (
                  <div className='flex items-center gap-2 pt-1'>
                    <Checkbox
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
