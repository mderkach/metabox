import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { SHARED_NS } from '@shared/i18n';
import { Button } from '@shared/ui';

import { RULE_EDIT_NS } from '../i18n/RuleEdit.namespace.generated';
import type { RuleEditModel } from '../model/RuleEdit.schema';

export function RuleActionRemovalWarning({
  id,
  action,
  fields,
  onCancel,
  onConfirm,
}: {
  id: string;
  action: RuleEditModel['action'];
  fields: readonly string[];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(RULE_EDIT_NS);
  const warningRef = useRef<HTMLDivElement>(null);

  useEffect(function revealActionWarning() {
    warningRef.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  return (
    <div ref={warningRef} className='flex flex-col gap-3 rounded-lg border border-border bg-card p-3'>
      <div className='flex min-w-0 items-start gap-2' role='alert' id={id}>
        <TriangleAlert className='mt-0.5 size-4 shrink-0 text-signal-warn' aria-hidden='true' />
        <div className='min-w-0 text-sm'>
          <p className='text-pretty'>{t('actionChange.warning', { action: t(`action.${action}`) })}</p>
          <ul className='mt-1 list-disc ps-4 wrap-anywhere'>
            {fields.map((field) => (
              <li key={field}>
                {field === 'outbound' ? (
                  <>
                    {t('field.outbound.label')} (<code translate='no'>{field}</code>)
                  </>
                ) : (
                  <code translate='no'>{field}</code>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className='flex flex-wrap gap-2'>
        <Button type='button' variant='outline' size='sm' className='pointer-coarse:min-h-11' onClick={onCancel}>
          {t('action.cancel', { ns: SHARED_NS })}
        </Button>
        <Button type='button' size='sm' className='pointer-coarse:min-h-11' onClick={onConfirm}>
          {t('actionChange.confirm')}
        </Button>
      </div>
    </div>
  );
}
