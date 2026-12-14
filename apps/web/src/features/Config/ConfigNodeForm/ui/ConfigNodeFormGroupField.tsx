import { ChevronRight } from 'lucide-react';
import { use, useId, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { cn } from '@shared/lib/utils';
import { Button, ConfigFieldHelp, FieldLegend, FieldSet } from '@shared/ui';

import { countFilled, isFilledGroup, type ConfigNodeFormModel } from '../model';
import { configuredLegacyChildren } from '../model/ConfigNodeForm.legacy';
import { LegacyNodeFieldsContext, matchesRevealTarget, NodeFieldRevealContext } from './ConfigNodeForm.context';
import { useHasError } from './ConfigNodeForm.error';
import type { NodeFieldProps } from './ConfigNodeForm.field';
import { useNodeFieldMetadata } from './ConfigNodeForm.labels';
import { ConfigNodeFormDeprecatedBadge } from './ConfigNodeFormDeprecatedBadge';
import { ConfigNodeFormGroupCount } from './ConfigNodeFormGroupCount';
import { ConfigNodeFormRemoveField } from './ConfigNodeFormRemoveField';

/** A group this small reads as one block: a collapse would hide two fields behind a click. */
const FLAT_GROUP_FIELDS = 3;

/**
 * Nested object: its own fields under a common label, with the count of set fields so a
 * collapsed group still tells whether there is anything in it. A small group is a flat
 * subsection; a larger one is collapsed while nothing in it is set: a long type would otherwise
 * open as a wall of TLS and multiplex fields. Collapsed fields are not mounted, and form values
 * are not lost; a group with a remark inside stays open.
 */
export function ConfigNodeFormGroupField({ field, name, children }: NodeFieldProps) {
  const metadata = useNodeFieldMetadata(name);
  const { configured } = use(LegacyNodeFieldsContext);
  const legacyChildren = configuredLegacyChildren(name, configured);
  const { control, getValues } = useFormContext<ConfigNodeFormModel>();
  const value: unknown = useWatch({ control, name });
  const total = field.children?.length ?? 0;
  const flat = total <= FLAT_GROUP_FIELDS;
  const revealRequest = use(NodeFieldRevealContext);
  const matchesReveal = revealRequest !== null && matchesRevealTarget(name, revealRequest.name);
  const [open, setOpen] = useState(
    () => flat || matchesReveal || legacyChildren.size > 0 || isFilledGroup(getValues(name))
  );
  const [handledRevealId, setHandledRevealId] = useState<number | null>(matchesReveal ? revealRequest.id : null);
  const hasError = useHasError([name]);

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
  const labelId = contentId + '-label';
  const filled = countFilled(value, legacyChildren);

  if (flat) {
    return (
      <FieldSet
        aria-labelledby={labelId}
        data-node-group={name}
        data-legacy-field={metadata.deprecated ? name : undefined}
        className='min-w-0 gap-4 border-l border-border pl-3'
      >
        <FieldLegend variant='label' className='mb-0 flex flex-wrap items-baseline gap-x-2'>
          <span id={labelId}>{metadata.label}</span>
          {metadata.deprecated && <ConfigNodeFormDeprecatedBadge />}
          <ConfigFieldHelp {...metadata} />
          <ConfigNodeFormGroupCount filled={filled} total={total} />
        </FieldLegend>
        {children}
        {metadata.deprecated && <ConfigNodeFormRemoveField name={name} label={metadata.label} />}
      </FieldSet>
    );
  }

  return (
    <FieldSet
      aria-labelledby={labelId}
      data-node-group={name}
      data-legacy-field={metadata.deprecated ? name : undefined}
      className='min-w-0 gap-4 rounded-lg border border-border p-3'
    >
      <FieldLegend variant='label' className='mb-0 flex flex-wrap items-center gap-x-2 px-1'>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          aria-expanded={open}
          aria-controls={contentId}
          className='-mx-1 h-auto min-h-7 max-w-full py-1 text-left wrap-anywhere whitespace-normal max-md:min-h-11'
          onClick={() => {
            setOpen(!open);
          }}
        >
          <ChevronRight
            className={cn('shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-90')}
          />
          <span id={labelId} className='min-w-0'>
            {metadata.label}
          </span>
        </Button>
        {metadata.deprecated && <ConfigNodeFormDeprecatedBadge />}
        <ConfigFieldHelp {...metadata} />
        <ConfigNodeFormGroupCount filled={filled} total={total} />
      </FieldLegend>
      <div id={contentId} hidden={!open} className='flex flex-col gap-5'>
        {open && children}
      </div>
      {metadata.deprecated && <ConfigNodeFormRemoveField name={name} label={metadata.label} />}
    </FieldSet>
  );
}
