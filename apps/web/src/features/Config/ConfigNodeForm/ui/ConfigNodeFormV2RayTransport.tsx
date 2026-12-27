import { useId } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { useConfigFieldMetadata } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import {
  ConfigFieldHelp,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TokenInput,
} from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { UNSET, type ConfigNodeFormModel } from '../model';
import { VLESS_GUIDED_TRANSPORTS, VMESS_TRANSPORTS } from '../model/ConfigNodeForm.validators';

type TransportObject = Record<string, unknown>;

function readStringKey(obj: TransportObject, key: string): string {
  const val = obj[key];

  return typeof val === 'string' ? val : '';
}

function readWsHost(obj: TransportObject): string {
  const { headers } = obj;

  if (!isRecord(headers)) return '';

  const host = headers.Host ?? headers.host;

  if (typeof host === 'string') return host;

  return Array.isArray(host) && typeof host[0] === 'string' ? host[0] : '';
}

function readStringList(obj: TransportObject, key: string): string[] {
  const val = obj[key];

  if (typeof val === 'string' && val !== '') return [val];

  return Array.isArray(val) ? val.filter((item): item is string => typeof item === 'string') : [];
}

function withTransportKey(obj: TransportObject, type: string, key: string, value: unknown): TransportObject {
  const next: TransportObject = { ...obj, type };

  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    delete next[key];
  } else {
    next[key] = value;
  }

  return next;
}

function withWsHost(obj: TransportObject, host: string): TransportObject {
  const nextHeaders: Record<string, unknown> = isRecord(obj.headers) ? { ...obj.headers } : {};
  const trimmed = host.trim();

  if (trimmed === '') {
    delete nextHeaders.Host;
    delete nextHeaders.host;
  } else {
    nextHeaders.Host = trimmed;
  }

  const next: TransportObject = { ...obj, type: 'ws' };

  if (Object.keys(nextHeaders).length === 0) {
    delete next.headers;
  } else {
    next.headers = nextHeaders;
  }

  return next;
}

export function ConfigNodeFormV2RayTransport({ profileId }: { profileId: 'vmess' | 'vless' }) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { control } = useFormContext<ConfigNodeFormModel>();
  const baseId = useId();
  const options = profileId === 'vmess' ? VMESS_TRANSPORTS : VLESS_GUIDED_TRANSPORTS;
  const items = options.map((value) => ({ value, label: t(`guided.transportType.${value}`) }));

  const wsPathMeta = useConfigFieldMetadata('transport', 'ws', 'path');
  const wsHeadersMeta = useConfigFieldMetadata('transport', 'ws', 'headers');
  const grpcServiceMeta = useConfigFieldMetadata('transport', 'grpc', 'service_name');
  const httpHostMeta = useConfigFieldMetadata('transport', 'http', 'host');
  const httpPathMeta = useConfigFieldMetadata('transport', 'http', 'path');
  const upgradeHostMeta = useConfigFieldMetadata('transport', 'httpupgrade', 'host');
  const upgradePathMeta = useConfigFieldMetadata('transport', 'httpupgrade', 'path');

  return (
    <Controller
      control={control}
      name='transport'
      render={({ field }) => {
        const current: TransportObject = isRecord(field.value) ? field.value : {};
        const activeType = typeof current.type === 'string' && current.type !== '' ? current.type : 'tcp';

        return (
          <div className='grid gap-3' data-node-field='transport'>
            <div className='flex flex-col gap-1.5'>
              <Label htmlFor={`${baseId}-type`}>{t('guided.transportTypeLabel')}</Label>
              <Select
                items={items}
                value={activeType}
                onValueChange={(next: string | null) => {
                  if (next === null || next === 'tcp') {
                    field.onChange(UNSET);
                  } else if (next !== activeType) {
                    field.onChange({ type: next });
                  }
                }}
              >
                <SelectTrigger id={`${baseId}-type`} className='w-full font-mono text-xs'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {items.map((item) => (
                    <SelectItem key={item.value} value={item.value} className='font-mono text-xs'>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {activeType === 'ws' && (
              <>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-ws-path`}>{wsPathMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.path'
                      label={wsPathMeta.label}
                      description={wsPathMeta.description}
                    />
                  </div>
                  <Input
                    id={`${baseId}-ws-path`}
                    className='font-mono text-xs'
                    value={readStringKey(current, 'path')}
                    onChange={(event) => {
                      field.onChange(withTransportKey(current, 'ws', 'path', event.target.value));
                    }}
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-ws-host`}>{wsHeadersMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.headers.Host'
                      label={wsHeadersMeta.label}
                      description={wsHeadersMeta.description}
                    />
                  </div>
                  <Input
                    id={`${baseId}-ws-host`}
                    className='font-mono text-xs'
                    value={readWsHost(current)}
                    onChange={(event) => {
                      field.onChange(withWsHost(current, event.target.value));
                    }}
                  />
                </div>
              </>
            )}

            {activeType === 'grpc' && (
              <div className='flex flex-col gap-1.5'>
                <div className='flex min-h-6 items-center gap-1'>
                  <Label htmlFor={`${baseId}-grpc-service`}>{grpcServiceMeta.label}</Label>
                  <ConfigFieldHelp
                    fieldKey='transport.service_name'
                    label={grpcServiceMeta.label}
                    description={grpcServiceMeta.description}
                  />
                </div>
                <Input
                  id={`${baseId}-grpc-service`}
                  className='font-mono text-xs'
                  value={readStringKey(current, 'service_name')}
                  onChange={(event) => {
                    field.onChange(withTransportKey(current, 'grpc', 'service_name', event.target.value));
                  }}
                />
              </div>
            )}

            {activeType === 'http' && (
              <>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-http-host`}>{httpHostMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.host'
                      label={httpHostMeta.label}
                      description={httpHostMeta.description}
                    />
                  </div>
                  <TokenInput
                    id={`${baseId}-http-host`}
                    label={httpHostMeta.label}
                    value={readStringList(current, 'host')}
                    onValueChange={(next) => {
                      const packed = next.length === 1 ? next[0] : next;
                      field.onChange(withTransportKey(current, 'http', 'host', packed));
                    }}
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-http-path`}>{httpPathMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.path'
                      label={httpPathMeta.label}
                      description={httpPathMeta.description}
                    />
                  </div>
                  <Input
                    id={`${baseId}-http-path`}
                    className='font-mono text-xs'
                    value={readStringKey(current, 'path')}
                    onChange={(event) => {
                      field.onChange(withTransportKey(current, 'http', 'path', event.target.value));
                    }}
                  />
                </div>
              </>
            )}

            {activeType === 'httpupgrade' && (
              <>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-upgrade-host`}>{upgradeHostMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.host'
                      label={upgradeHostMeta.label}
                      description={upgradeHostMeta.description}
                    />
                  </div>
                  <Input
                    id={`${baseId}-upgrade-host`}
                    className='font-mono text-xs'
                    value={readStringKey(current, 'host')}
                    onChange={(event) => {
                      field.onChange(withTransportKey(current, 'httpupgrade', 'host', event.target.value));
                    }}
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <div className='flex min-h-6 items-center gap-1'>
                    <Label htmlFor={`${baseId}-upgrade-path`}>{upgradePathMeta.label}</Label>
                    <ConfigFieldHelp
                      fieldKey='transport.path'
                      label={upgradePathMeta.label}
                      description={upgradePathMeta.description}
                    />
                  </div>
                  <Input
                    id={`${baseId}-upgrade-path`}
                    className='font-mono text-xs'
                    value={readStringKey(current, 'path')}
                    onChange={(event) => {
                      field.onChange(withTransportKey(current, 'httpupgrade', 'path', event.target.value));
                    }}
                  />
                </div>
              </>
            )}
          </div>
        );
      }}
    />
  );
}
