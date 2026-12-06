import { use } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { Button } from '@shared/ui';

import { LegacyNodeFieldsContext } from './ConfigNodeForm.context';

function nextField(button: HTMLButtonElement): HTMLElement | null {
  const form = button.form;
  const row = button.closest('[data-legacy-field]');

  if (form === null || row === null) return form;

  const controls = [
    ...form.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]), textarea, [role="switch"], [role="combobox"], button[aria-controls]'
    ),
  ].filter(
    (control) => !row.contains(control) && control.closest('[hidden], [disabled], [aria-disabled="true"]') === null
  );

  return (
    controls.find((control) => (button.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) ??
    controls.at(-1) ??
    form
  );
}

export function ConfigNodeFormRemoveField({ name, label }: { name: string; label: string }) {
  const { t } = useTranslation(SHARED_NS);
  const { remove } = use(LegacyNodeFieldsContext);

  return (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      className='self-start text-destructive max-md:min-h-11'
      aria-label={t('configField.removeNamed', { name: label })}
      onClick={(event) => {
        const target = nextField(event.currentTarget);

        if (remove(name, label)) target?.focus();
      }}
    >
      {t('configField.remove')}
    </Button>
  );
}
