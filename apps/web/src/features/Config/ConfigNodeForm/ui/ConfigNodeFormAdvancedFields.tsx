import { ChevronRight } from 'lucide-react';
import { use, useId, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button, FieldLegend, FieldSet } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { matchesRevealTarget, NodeFieldRevealContext } from './ConfigNodeForm.context';
import { useHasError } from './ConfigNodeForm.error';

/**
 * Disclosure of empty fields. Collapsed fields are not mounted, and form values are not lost.
 * `names` are the form names of the fields inside: a field with a remark keeps the disclosure open.
 */
export function ConfigNodeFormAdvancedFields({
  names,
  children,
  label,
  hint,
  triggerRef,
}: {
  names: readonly string[];
  children: ReactNode;
  label?: string;
  hint?: string;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const revealRequest = use(NodeFieldRevealContext);
  const matchesReveal = revealRequest !== null && names.some((name) => matchesRevealTarget(name, revealRequest.name));
  const [open, setOpen] = useState(matchesReveal);
  const [handledRevealId, setHandledRevealId] = useState<number | null>(matchesReveal ? revealRequest.id : null);
  const hasError = useHasError(names);

  if (hasError && !open) {
    setOpen(true);
  }

  if (matchesReveal && revealRequest.id !== handledRevealId) {
    setHandledRevealId(revealRequest.id);
    if (!open) {
      setOpen(true);
    }
  }

  const contentId = useId();

  return (
    <FieldSet
      className={cn(
        'min-w-0',
        open ? 'gap-4 rounded-lg border border-border p-3' : cn('border-0 p-0', hint === undefined ? 'gap-0' : 'gap-1')
      )}
    >
      <FieldLegend variant='label' className={cn('mb-0', open ? 'px-1' : 'w-full px-0')}>
        <Button
          ref={triggerRef}
          type='button'
          variant='ghost'
          size='sm'
          aria-expanded={open}
          aria-controls={contentId}
          className='-mx-1 h-auto min-h-7 max-w-full py-1 text-left text-xs wrap-anywhere whitespace-normal'
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <ChevronRight className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
          {label ?? t('advanced', { count: names.length })}
        </Button>
      </FieldLegend>
      {hint !== undefined && <p className='text-xs text-muted-foreground'>{hint}</p>}
      <div id={contentId} hidden={!open} className={open ? 'flex flex-col gap-5' : 'hidden'}>
        {open && children}
      </div>
    </FieldSet>
  );
}
