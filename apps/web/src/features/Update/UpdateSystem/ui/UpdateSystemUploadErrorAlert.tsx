import { CircleAlert } from 'lucide-react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, AlertDescription, Checkbox, Label } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { formatUpdateInstallError } from '../lib/UpdateSystem.error';
import { splitSizeTokens } from '../lib/UpdateSystem.format';

export function UpdateSystemUploadErrorAlert({
  error,
  rollbackUnavailable,
  allowWithoutRollback,
  allowWithoutRollbackRef,
  onAllowWithoutRollbackChange,
}: {
  error: Error;
  rollbackUnavailable: boolean;
  allowWithoutRollback: boolean;
  allowWithoutRollbackRef: RefObject<HTMLSpanElement | null>;
  onAllowWithoutRollbackChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);
  const errorParts = splitSizeTokens(formatUpdateInstallError(error, t));

  return (
    <Alert variant='destructive' className='bg-muted/40'>
      <CircleAlert aria-hidden='true' />
      <AlertDescription className='flex flex-col gap-2 wrap-anywhere [&_p:not(:last-child)]:mb-0'>
        <p>
          {errorParts.map((part) =>
            part.mono ? (
              <span key={part.start} className='font-mono tabular-nums'>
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
                onAllowWithoutRollbackChange(checked === true);
              }}
            />
            <Label htmlFor='upload-allow-without-rollback' className='text-xs font-normal text-foreground'>
              {t('upload.allowWithoutRollback')}
            </Label>
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
