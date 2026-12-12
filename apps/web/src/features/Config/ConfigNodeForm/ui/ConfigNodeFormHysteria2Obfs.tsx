import { useEffect } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { FieldPlan } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { UNSET, type ConfigNodeFormModel } from '../model';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

export function ConfigNodeFormHysteria2Obfs({
  entries,
  builtTags,
}: {
  entries: ReadonlyMap<string, FieldPlan>;
  builtTags: readonly string[] | null;
}) {
  const { control, setValue, getValues } = useFormContext<ConfigNodeFormModel>();
  const obfs = useWatch({ control, name: 'obfs' });
  const obfsType = isRecord(obfs) ? obfs.type : undefined;
  const typeField = entries.get('obfs.type');
  const passwordField = entries.get('obfs.password');

  useEffect(
    function clearPasswordWhenObfsDisabled() {
      const currentObfs = getValues('obfs');
      const currentPassword = isRecord(currentObfs) ? currentObfs.password : undefined;

      if (obfsType !== 'salamander' && currentPassword !== UNSET && currentPassword !== undefined) {
        setValue('obfs', UNSET, { shouldValidate: true });
      }
    },
    [getValues, obfsType, setValue]
  );

  return (
    <div className='grid gap-3'>
      {typeField !== undefined && <ConfigNodeFormNodeField field={typeField} builtTags={builtTags} />}
      {obfsType === 'salamander' && passwordField !== undefined && (
        <ConfigNodeFormNodeField field={passwordField} builtTags={builtTags} />
      )}
    </div>
  );
}
