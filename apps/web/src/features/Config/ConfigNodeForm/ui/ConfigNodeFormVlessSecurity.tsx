import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import type { FieldPlan } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { UNSET, type ConfigNodeFormModel } from '../model';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';

type SecurityMode = 'reality' | 'tls' | 'none';

function resolveSecurityMode(tlsEnabled: boolean, realityEnabled: boolean): SecurityMode {
  if (!tlsEnabled) return 'none';

  return realityEnabled ? 'reality' : 'tls';
}

const ALL_SECURITY_FIELDS = [
  'tls.server_name',
  'tls.reality.public_key',
  'tls.reality.short_id',
  'tls.utls.enabled',
  'tls.utls.fingerprint',
  'tls.reality.support_x25519mlkem768',
] as const;

function securityFieldNames(mode: SecurityMode, utlsEnabled: boolean): ReadonlySet<string> {
  if (mode === 'reality') {
    return new Set(ALL_SECURITY_FIELDS);
  }

  if (mode === 'tls') {
    return new Set(['tls.server_name', 'tls.utls.enabled', ...(utlsEnabled ? ['tls.utls.fingerprint'] : [])]);
  }

  return new Set();
}

export function ConfigNodeFormVlessSecurity({
  entries,
  builtTags,
}: {
  entries: ReadonlyMap<string, FieldPlan>;
  builtTags: readonly string[] | null;
}) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { control, setValue, getValues } = useFormContext<ConfigNodeFormModel>();
  const id = useId();
  const watchedTls = useWatch({ control, name: 'tls' });
  const tlsEnabled = isRecord(watchedTls) && watchedTls.enabled === true;
  const realityEnabled = isRecord(watchedTls) && isRecord(watchedTls.reality) && watchedTls.reality.enabled === true;
  const utlsEnabled = isRecord(watchedTls) && isRecord(watchedTls.utls) && watchedTls.utls.enabled === true;
  const mode = resolveSecurityMode(tlsEnabled, realityEnabled);
  const items: { value: SecurityMode; label: string }[] = [
    { value: 'reality', label: t('guided.vlessSecurityMode.reality') },
    { value: 'tls', label: t('guided.vlessSecurityMode.tls') },
    { value: 'none', label: t('guided.vlessSecurityMode.none') },
  ];

  function switchMode(next: string | null) {
    if (next === null || next === mode) return;

    const currentTls = getValues('tls');
    const baseTls: Record<string, unknown> = isRecord(currentTls) ? { ...currentTls } : {};

    if (next === 'reality') {
      const currentUtls: Record<string, unknown> = isRecord(baseTls.utls) ? { ...baseTls.utls } : {};
      const currentReality: Record<string, unknown> = isRecord(baseTls.reality) ? { ...baseTls.reality } : {};
      const fingerprint =
        typeof currentUtls.fingerprint === 'string' && currentUtls.fingerprint !== ''
          ? currentUtls.fingerprint
          : 'chrome';

      setValue(
        'tls',
        {
          ...baseTls,
          enabled: true,
          utls: { ...currentUtls, enabled: true, fingerprint },
          reality: { ...currentReality, enabled: true },
        },
        { shouldDirty: true, shouldTouch: true, shouldValidate: true }
      );
    } else if (next === 'tls') {
      delete baseTls.reality;
      setValue('tls', { ...baseTls, enabled: true }, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    } else if (next === 'none') {
      setValue('tls', UNSET, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    }
  }

  const visibleFields = securityFieldNames(mode, utlsEnabled);

  return (
    <div className='grid gap-3'>
      <div className='flex flex-col gap-1.5'>
        <Label htmlFor={id}>{t('guided.vlessSecurityModeLabel')}</Label>
        <Select items={items} value={mode} onValueChange={switchMode}>
          <SelectTrigger id={id} className='w-full text-xs'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} className='text-xs'>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {ALL_SECURITY_FIELDS.map((name) => {
        const field = entries.get(name);

        if (field === undefined) return null;

        return (
          <div key={name} className={visibleFields.has(name) ? 'min-w-0' : 'hidden'}>
            <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
          </div>
        );
      })}
    </div>
  );
}
