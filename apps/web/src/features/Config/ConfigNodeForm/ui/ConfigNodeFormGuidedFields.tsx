import { Fragment, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { FIELD_KIND, type FieldPlan } from '@shared/lib/schemaShape';
import { Button, FieldLegend, FieldSet } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { toFieldName, type ConfigNodeFormModel } from '../model';
import { readField } from '../model/ConfigNodeForm.overrides';
import { VLESS_XHTTP_ADVANCED, VLESS_XHTTP_GROUPS } from '../model/ConfigNodeForm.vlessXhttp';
import { useHasError } from './ConfigNodeForm.error';
import { ConfigNodeFormAdvancedFields } from './ConfigNodeFormAdvancedFields';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

export function ConfigNodeFormGuidedFields({
  primary,
  rest,
  builtTags,
  node,
  creating,
}: {
  primary: readonly FieldPlan[];
  rest: readonly FieldPlan[];
  builtTags: readonly string[] | null;
  node: ConfigNodeFormModel;
  creating: boolean;
}) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const advancedTrigger = useRef<HTMLButtonElement>(null);
  const entries = new Map(primary.map((field) => [toFieldName(field.path), field]));
  const advanced = VLESS_XHTTP_ADVANCED.flatMap((name) => {
    const field = entries.get(name);

    return field === undefined ? [] : [field];
  });
  const advancedPaths = advanced.flatMap(fieldPaths);
  const otherPaths = rest.flatMap(fieldPaths);

  function hasConfiguredValue(field: FieldPlan): boolean {
    if (field.kind === FIELD_KIND.Literal) return false;

    if (field.children !== undefined) return field.children.some(hasConfiguredValue);

    const name = toFieldName(field.path);

    return (
      !['tls.enabled', 'tls.utls.enabled', 'tls.reality.enabled'].includes(name) && readField(node, name) !== undefined
    );
  }

  const configured = !creating && [...advanced, ...rest].some(hasConfiguredValue);
  const modeHasError = useHasError(['transport.mode']);
  const hasError = useHasError([...primary, ...rest].map((field) => toFieldName(field.path)));

  const editStatus = hasError ? t('guided.pending') : t('guided.draft');

  function revealAdvanced() {
    const trigger = advancedTrigger.current;

    if (trigger?.getAttribute('aria-expanded') === 'false') trigger.click();

    trigger?.focus();
  }

  function revealDownload() {
    const fieldset = advancedTrigger.current?.closest('fieldset');
    const trigger = fieldset?.querySelector<HTMLButtonElement>(
      '[data-node-group="transport.download"] button[aria-expanded]'
    );

    if (trigger?.getAttribute('aria-expanded') === 'false') trigger.click();

    trigger?.focus();
  }

  return (
    <>
      <div className='flex flex-col items-start gap-2'>
        <p className='text-xs text-muted-foreground' role={creating ? undefined : 'status'}>
          {creating ? t('guided.help') : editStatus}
        </p>
        <Button
          type='button'
          variant='link'
          size='sm'
          className='h-auto max-w-full px-0 text-left wrap-break-word whitespace-normal max-md:min-h-11'
          onClick={revealAdvanced}
        >
          {t('guided.jump')}
        </Button>
      </div>
      {VLESS_XHTTP_GROUPS.map(({ label, fields }) => (
        <FieldSet key={label} className='min-w-0 gap-3'>
          <FieldLegend variant='label'>{t(`guided.${label}`)}</FieldLegend>
          <div className={label === 'connection' ? 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]' : 'grid gap-3'}>
            {fields.map((name) => {
              const field = entries.get(name);

              return field === undefined ? null : (
                <div key={name} className={name === 'tag' || name === 'uuid' ? 'col-span-full min-w-0' : 'min-w-0'}>
                  <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
                </div>
              );
            })}
          </div>
        </FieldSet>
      ))}
      <ConfigNodeFormAdvancedFields
        names={[...advancedPaths, ...otherPaths]}
        label={t('guided.advanced')}
        hint={configured ? t('guided.configured') : t('guided.advancedHint')}
        triggerRef={advancedTrigger}
      >
        {advanced.map((field) => (
          <Fragment key={field.key}>
            <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
            {field.key === 'transport.mode' && modeHasError && (
              <Button
                type='button'
                variant='link'
                size='sm'
                className='h-auto self-start px-0 text-left whitespace-normal max-md:min-h-11'
                onClick={revealDownload}
              >
                {t('guided.fixDownload')}
              </Button>
            )}
          </Fragment>
        ))}
        <ConfigNodeFormAdvancedFields names={otherPaths} label={t('guided.otherSettings')}>
          {rest.map((field) => (
            <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
          ))}
        </ConfigNodeFormAdvancedFields>
      </ConfigNodeFormAdvancedFields>
    </>
  );
}

function fieldPaths(field: FieldPlan): string[] {
  return field.children?.flatMap(fieldPaths) ?? [toFieldName(field.path)];
}
