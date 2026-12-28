import { ChevronDown } from 'lucide-react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button } from '@shared/ui';

import { UPDATE_SYSTEM_NS } from '../i18n/UpdateSystem.namespace.generated';
import { UpdateSystemUploadFileField } from './UpdateSystemUploadFileField';

export function UpdateSystemUploadRollbackSection({
  visible,
  previousFile,
  inputRef,
  disabled,
  onToggle,
  onSelect,
  onClear,
}: {
  visible: boolean;
  previousFile: File | null;
  inputRef: RefObject<HTMLInputElement | null>;
  disabled: boolean;
  onToggle: () => void;
  onSelect: (file: File | null) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation(UPDATE_SYSTEM_NS);

  return (
    <div className='flex flex-col gap-2'>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        aria-expanded={visible}
        aria-controls='update-previous-apk-section'
        className='w-fit px-0 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground'
        onClick={onToggle}
      >
        <ChevronDown
          aria-hidden='true'
          className={cn('size-3.5 transition-transform motion-reduce:transition-none', visible && 'rotate-180')}
        />
        {t('upload.previousToggle')}
      </Button>

      {visible && (
        <div
          id='update-previous-apk-section'
          className='flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3'
        >
          <UpdateSystemUploadFileField
            id='update-previous-apk-file'
            label={t('upload.previousLabel')}
            file={previousFile}
            inputRef={inputRef}
            disabled={disabled}
            onSelect={onSelect}
            onClear={onClear}
          />
          <p className='text-xs text-muted-foreground'>{t('upload.previousHelp')}</p>
        </div>
      )}
    </div>
  );
}
