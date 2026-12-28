import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { formatBytes } from '@shared/lib/format';
import { Button, Label } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';

export function UpdateSystemUploadFileField({
  id,
  label,
  file,
  inputRef,
  disabled,
  onSelect,
  onClear,
}: {
  id: string;
  label: string;
  file: File | null;
  inputRef: RefObject<HTMLInputElement | null>;
  disabled: boolean;
  onSelect: (file: File | null) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);

  return (
    <div className='flex flex-col gap-1.5'>
      <Label htmlFor={id}>{label}</Label>
      <input
        ref={inputRef}
        id={id}
        type='file'
        accept='.apk'
        tabIndex={-1}
        className='sr-only'
        disabled={disabled}
        onChange={(event) => {
          onSelect(event.target.files?.[0] ?? null);
        }}
      />
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={disabled}
          onClick={() => {
            inputRef.current?.click();
          }}
        >
          {t('upload.chooseFile')}
        </Button>
        {file !== null ? (
          <>
            <span className='min-w-0 font-mono text-xs wrap-anywhere text-foreground'>{file.name}</span>
            <span className='font-mono text-xs text-muted-foreground tabular-nums'>{formatBytes(file.size)}</span>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={disabled}
              onClick={() => {
                if (inputRef.current !== null) inputRef.current.value = '';
                onClear();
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
  );
}
