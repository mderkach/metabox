import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useEffect, useId, useMemo, useRef } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { parseConfig, replaceReviewedDraft, useConfigStale } from '@entities/Config';
import { getDevicesOptions, toDevices } from '@entities/Device';
import { isLiteralRuleIp, readPlainRouteConditions } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  QueryFailure,
} from '@shared/ui';

import { RULE_CUSTOM_ADD_NS } from '../i18n/RuleCustomAdd.namespace.generated';
import { customExits, planCustomRule } from '../model/RuleCustomAdd.model';
import { CustomRuleSchema, type CustomRuleForm } from '../model/RuleCustomAdd.schema';
import { RuleCustomAddSelect } from './RuleCustomAddSelect';

export function RuleCustomAddDialog({
  text,
  initialOutbound,
  initialDevice,
  ruleIndex,
  changed,
  onAdded,
}: {
  text: string;
  initialOutbound?: string;
  initialDevice?: string;
  ruleIndex?: number;
  changed: boolean;
  onAdded: () => void;
}) {
  const { t } = useTranslation([RULE_CUSTOM_ADD_NS, SHARED_NS]);
  const addressId = useId();
  const serverChanged = useConfigStale();
  const config = useMemo(() => parseConfig(text).config, [text]);
  const exits = useMemo(() => customExits(config), [config]);
  const exception = ruleIndex !== undefined;
  const deviceScoped = !exception && initialDevice !== undefined;
  const hasDeviceField = exception || deviceScoped;
  const subject = exception ? readPlainRouteConditions(config?.route?.rules?.[ruleIndex])?.entries?.join(', ') : '';
  const inventory = useQuery({ ...getDevicesOptions(), enabled: hasDeviceField, select: toDevices });
  const devices = useMemo(() => {
    const rows = inventory.data ?? [];
    const seen = new Set<string>();
    const ambiguous = new Set<string>();
    for (const { ip } of rows) {
      if (seen.has(ip)) ambiguous.add(ip);
      seen.add(ip);
    }
    return rows
      .filter(({ ip }) => !ambiguous.has(ip) && isLiteralRuleIp(ip))
      .map((row) => ({
        ...row,
        value: `${row.mac}/${row.ip}`,
        label: row.label === row.ip ? row.ip : `${row.label} · ${row.ip}`,
      }));
  }, [inventory.data]);
  const initialSelected = useMemo(
    () =>
      initialDevice === undefined
        ? undefined
        : devices.find((row) => row.mac === initialDevice || row.ip === initialDevice),
    [devices, initialDevice]
  );
  const preselectedFor = useRef<string | undefined>(undefined);
  const form = useForm<CustomRuleForm>({
    defaultValues: {
      address: '',
      device: initialSelected?.value ?? '',
      outbound: exits.find((tag) => tag === initialOutbound) ?? (exits.length === 1 ? exits[0] : ''),
    },
    resolver: zodResolver(CustomRuleSchema),
  });
  useEffect(
    function preselectInitialDevice() {
      if (initialDevice === undefined) {
        preselectedFor.current = undefined;
        return;
      }

      if (initialSelected === undefined || preselectedFor.current === initialDevice) {
        return;
      }

      preselectedFor.current = initialDevice;
      form.setValue('device', initialSelected.value, { shouldValidate: true });
    },
    [form, initialDevice, initialSelected]
  );
  const [address, device, outbound] = useWatch({ control: form.control, name: ['address', 'device', 'outbound'] });
  const selected = devices.find((row) => row.value === device);
  const deviceMissing = deviceScoped && inventory.isFetched && selected === undefined;
  const plan = useMemo(
    () =>
      outbound !== '' && (hasDeviceField ? selected !== undefined : address.trim() !== '')
        ? planCustomRule(
            text,
            { address, device: selected?.ip ?? '', outbound },
            ruleIndex,
            deviceScoped ? { deviceScope: true } : undefined
          )
        : undefined,
    [text, address, outbound, hasDeviceField, selected, ruleIndex, deviceScoped]
  );
  const stale = changed || serverChanged || !!form.formState.errors.root;
  const submit = form.handleSubmit(() => {
    if (plan?.ok !== true || (hasDeviceField && selected === undefined)) return;
    if (!replaceReviewedDraft(text, plan.text)) {
      form.setError('root', { type: 'stale' });
      return;
    }
    onAdded();
  });
  const scope = selected?.label ?? t('custom.all');
  let titleKey: 'custom.exceptionTitle' | 'custom.deviceTitle' | 'custom.title' = 'custom.title';
  if (exception) {
    titleKey = 'custom.exceptionTitle';
  } else if (deviceScoped) {
    titleKey = 'custom.deviceTitle';
  }
  let descriptionText = t('custom.description');
  if (exception) {
    descriptionText = t('custom.exceptionDescription', { position: ruleIndex + 1, subject });
  } else if (deviceScoped) {
    descriptionText = t('custom.deviceDescription');
  }

  return (
    <DialogContent
      showCloseButton={false}
      className='max-h-[calc(100dvh-2rem)] min-w-0 overflow-y-auto overscroll-contain sm:max-w-md'
    >
      <DialogHeader>
        <DialogTitle>{t(titleKey)}</DialogTitle>
        <DialogDescription className='wrap-anywhere'>{descriptionText}</DialogDescription>
      </DialogHeader>
      <FormProvider {...form}>
        <form
          className='grid min-w-0 gap-3'
          onSubmit={(event) => {
            void submit(event);
          }}
        >
          {hasDeviceField && (
            <>
              {inventory.isLoadingError && <QueryFailure query={inventory} messageKey='source.devices' />}
              <RuleCustomAddSelect name='device' items={devices} />
              {selected && !selected.static && (
                <p
                  role='note'
                  className='flex items-start gap-2 rounded-lg border border-signal-warn/40 bg-signal-warn/10 px-3 py-2 text-sm text-foreground'
                >
                  <AlertTriangle className='mt-0.5 size-4 shrink-0 text-signal-warn' aria-hidden='true' />
                  <span>{t('custom.dynamic', { ip: selected.ip })}</span>
                </p>
              )}
              {deviceMissing && <p className='text-sm text-destructive'>{t('custom.deviceMissing')}</p>}
            </>
          )}
          {!exception && (
            <div className='grid gap-1.5'>
              <Label htmlFor={addressId}>{t(deviceScoped ? 'custom.addressOptional' : 'custom.address')}</Label>
              <Controller
                control={form.control}
                name='address'
                render={({ field }) => (
                  <Input
                    {...field}
                    id={addressId}
                    autoComplete='off'
                    spellCheck={false}
                    placeholder={deviceScoped ? t('custom.addressOptionalPlaceholder') : 'example.org'}
                    aria-invalid={plan?.ok === false && plan.reason === 'invalid'}
                  />
                )}
              />
            </div>
          )}
          <RuleCustomAddSelect name='outbound' items={exits.map((value) => ({ value, label: value }))} />
          <div role='status' className='grid min-w-0 gap-1 text-sm wrap-anywhere'>
            {plan?.ok === true && (
              <>
                <p>{t('custom.preview', { position: plan.position, scope, outbound })}</p>
                {plan.before && (
                  <p className='text-muted-foreground'>
                    {t('custom.before', { position: plan.position, next: plan.position + 1 })}
                  </p>
                )}
              </>
            )}
            {plan?.ok === false && <p>{t(`custom.${plan.reason}`, { position: plan.position })}</p>}
            {stale && <p className='text-destructive'>{t('custom.stale')}</p>}
          </div>
          <div className='flex flex-wrap justify-end gap-2 pt-1'>
            <DialogClose render={<Button type='button' variant='ghost' />}>
              {t('action.cancel', { ns: SHARED_NS })}
            </DialogClose>
            <Button type='submit' disabled={stale || plan?.ok !== true}>
              {t('action.addToDraft', { ns: SHARED_NS })}
            </Button>
          </div>
        </form>
      </FormProvider>
    </DialogContent>
  );
}
