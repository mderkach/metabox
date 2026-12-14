import { ChevronRight, RotateCcw } from 'lucide-react';
import { use, useId, useState } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { cn } from '@shared/lib/utils';
import { Button, Switch } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import {
  booleanGroupDetails,
  countFilled,
  isBooleanGroupOn,
  isBooleanGroupUnset,
  switchBooleanGroup,
  toBooleanGroupObject,
  UNSET,
  type ConfigNodeFormModel,
} from '../model';
import { configuredLegacyChildren } from '../model/ConfigNodeForm.legacy';
import { LegacyNodeFieldsContext, NodeFieldRevealContext } from './ConfigNodeForm.context';
import { errorText, useHasError } from './ConfigNodeForm.error';
import type { NodeFieldProps } from './ConfigNodeForm.field';
import { useNodeFieldMetadata } from './ConfigNodeForm.labels';
import { ConfigNodeFormFieldRow } from './ConfigNodeFormFieldRow';
import { ConfigNodeFormGroupCount } from './ConfigNodeFormGroupCount';

/**
 * Flag that also takes an object with details (`dns.optimistic`): a switch with a reset, as a
 * plain flag, and the details under a disclosure. Opening the details turns the value into its
 * object form, so the detail fields have a place in the form; the write path folds an object
 * holding only the flag back into the flag. Collapsed details are not mounted.
 */
export function ConfigNodeFormBooleanGroupField({ field, name, children }: NodeFieldProps) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { label, deprecated } = useNodeFieldMetadata(name);
  const { configured } = use(LegacyNodeFieldsContext);
  const legacyChildren = configuredLegacyChildren(name, configured);
  const { control, getValues } = useFormContext<ConfigNodeFormModel>();
  const id = useId();
  const errorId = useId();
  const contentId = useId();
  const revealRequest = use(NodeFieldRevealContext);
  const childRevealId = revealRequest?.name.startsWith(`${name}.`) === true ? revealRequest.id : null;
  const [open, setOpen] = useState(
    () => childRevealId !== null || legacyChildren.size > 0 || countFilled(booleanGroupDetails(getValues(name))) > 0
  );
  const [handledRevealId, setHandledRevealId] = useState<number | null>(childRevealId);
  const hasError = useHasError([name]);

  if (hasError && !open) {
    setOpen(true);
  }

  if (childRevealId !== null && childRevealId !== handledRevealId) {
    setHandledRevealId(childRevealId);
    if (!open) {
      setOpen(true);
    }
  }

  return (
    <Controller
      control={control}
      name={name}
      render={({ field: input, fieldState }) => {
        const details = booleanGroupDetails(input.value);

        return (
          <div className='flex flex-col gap-2'>
            <ConfigNodeFormFieldRow
              id={id}
              name={name}
              errorId={errorId}
              error={errorText(t, fieldState.error)}
              aside={
                !deprecated &&
                (isBooleanGroupUnset(input.value) ? (
                  <span className='text-xs text-muted-foreground'>{t('boolean.unset')}</span>
                ) : (
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon-xs'
                    aria-label={t('boolean.reset', { name: label })}
                    onClick={() => {
                      setOpen(false);
                      input.onChange(UNSET);
                    }}
                  >
                    <RotateCcw />
                  </Button>
                ))
              }
            >
              <Switch
                id={id}
                checked={isBooleanGroupOn(input.value)}
                aria-invalid={fieldState.invalid}
                onCheckedChange={(checked) => {
                  input.onChange(switchBooleanGroup(input.value, checked));
                }}
              />
            </ConfigNodeFormFieldRow>
            <div className='flex flex-col gap-3'>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                aria-expanded={open}
                aria-controls={contentId}
                aria-label={t('booleanGroup.detailsOf', { name: label })}
                className='-mx-2 self-start text-xs max-md:min-h-11'
                onClick={() => {
                  if (!open && details === null) {
                    input.onChange(toBooleanGroupObject(input.value));
                  }

                  setOpen(!open);
                }}
              >
                <ChevronRight
                  className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-90')}
                />
                {t('booleanGroup.details')}
                <ConfigNodeFormGroupCount
                  filled={countFilled(details, legacyChildren)}
                  total={field.children?.length ?? 0}
                />
              </Button>
              <div id={contentId} hidden={!open} className='flex flex-col gap-5 border-l border-border pl-3'>
                {open && details !== null && children}
              </div>
            </div>
          </div>
        );
      }}
    />
  );
}
