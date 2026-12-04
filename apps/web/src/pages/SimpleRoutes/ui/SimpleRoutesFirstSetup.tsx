import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useId, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import {
  canStartManagedConfig,
  ConfigDocumentStore,
  hasVerifiedDnsCore,
  planManagedStarter,
  replaceReviewedDraft,
  useConfigStale,
} from '@entities/Config';
import {
  isApplyActive,
  SERVICE_STATUS,
  toConfirmedStatus,
  useDaemonStatus,
  useServiceState,
  type DaemonStatus,
  type ServiceState,
} from '@entities/Daemon';
import { useDataplane } from '@entities/Dataplane';
import { Button, Card, CardContent, CardDescription, CardHeader, Input, Label } from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import { canConfigureFirstSetup, FirstSetupSchema, type FirstSetupValues } from '../model/SimpleRoutes.firstSetup';

function supportsSetup(status: DaemonStatus | undefined): boolean {
  return (
    status?.coreType === 'sing-box' &&
    status.coreVariant === 'extended' &&
    hasVerifiedDnsCore(status.singboxVersion) &&
    !isApplyActive(status.transaction?.phase) &&
    !isApplyActive(status.dataplaneTransaction?.phase)
  );
}

function supportsService(service: ServiceState | undefined): boolean {
  if (service === undefined) return false;
  const status = toConfirmedStatus(service);
  return status === SERVICE_STATUS.Stopped || (status === SERVICE_STATUS.Running && service.managed);
}

export function SimpleRoutesFirstSetup({
  text,
  appliedText,
  server,
  starterStaged,
}: {
  text: string;
  appliedText: string | null;
  server: string;
  starterStaged: boolean;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const id = useId();
  const focusAfterStage = useRef(false);
  const focusSetupStatus = useCallback(function focusStagedStatus(element: HTMLParagraphElement | null) {
    if (element === null || !focusAfterStage.current) return;
    focusAfterStage.current = false;
    element.focus();
  }, []);
  const dataplane = useDataplane();
  const status = useDaemonStatus();
  const service = useServiceState();
  const stale = useConfigStale();
  const form = useForm<FirstSetupValues>({
    defaultValues: { address: '' },
    resolver: zodResolver(FirstSetupSchema),
  });
  const { isSubmitting, errors } = form.formState;
  const { data: plane, isError: planeFailed } = dataplane;
  const ready =
    !planeFailed &&
    !status.isError &&
    !service.isError &&
    supportsService(service.data) &&
    !stale &&
    supportsSetup(status.data) &&
    canConfigureFirstSetup(plane) &&
    canStartManagedConfig(text, plane.model);

  async function stage({ address }: FirstSetupValues) {
    const [currentPlane, currentStatus, currentService] = await Promise.all([
      dataplane.refetch(),
      status.refetch(),
      service.refetch(),
    ]);
    const current = currentPlane.data;
    if (
      currentPlane.isSuccess &&
      currentStatus.isSuccess &&
      currentService.isSuccess &&
      supportsService(currentService.data) &&
      supportsSetup(currentStatus.data) &&
      canConfigureFirstSetup(current) &&
      current.etag === plane?.etag &&
      ConfigDocumentStore.getState().applied === appliedText
    ) {
      const candidate = planManagedStarter(text, address, current.model);
      if (candidate !== null && replaceReviewedDraft(text, candidate)) {
        focusAfterStage.current = true;
        return;
      }
    }
    form.setError('root', { type: 'changed' });
  }

  if (!ready && !isSubmitting) {
    if (errors.root !== undefined) {
      return (
        <p role='alert' className='text-sm text-destructive'>
          {t('firstSetup.changed')}
        </p>
      );
    }
    if (starterStaged) {
      return (
        <div className='space-y-1 text-sm text-muted-foreground'>
          <p ref={focusSetupStatus} role='status' tabIndex={-1}>
            {t('firstSetup.staged')}
          </p>
          <p className='max-w-prose'>{t('firstSetup.lanDns')}</p>
        </div>
      );
    }
    if (status.isPending || service.isPending || dataplane.isPending) return null;
    return <p className='max-w-prose text-sm text-muted-foreground'>{t('firstSetup.unavailable')}</p>;
  }

  return (
    <Card size='sm'>
      <CardHeader>
        <h3 id={`${id}-heading`} className='font-semibold'>
          {t('firstSetup.title')}
        </h3>
        <CardDescription className='max-w-prose wrap-anywhere'>
          {t('firstSetup.description', { server })}
        </CardDescription>
        <p className='max-w-prose text-sm text-muted-foreground'>{t('firstSetup.lanDns')}</p>
      </CardHeader>
      <CardContent>
        <form
          className='grid gap-3'
          aria-busy={isSubmitting}
          aria-labelledby={`${id}-heading`}
          onSubmit={(event) => {
            void form.handleSubmit(stage)(event);
          }}
        >
          <Label htmlFor={id}>{t('firstSetup.address')}</Label>
          <Controller
            name='address'
            control={form.control}
            render={({ field, fieldState }) => (
              <div className='grid gap-1.5'>
                <Input
                  {...field}
                  id={id}
                  aria-describedby={fieldState.invalid ? `${id}-error` : undefined}
                  aria-invalid={fieldState.invalid}
                  autoComplete='off'
                  spellCheck={false}
                  readOnly={isSubmitting}
                  className='max-w-xs font-mono pointer-coarse:min-h-11'
                />
                {fieldState.invalid && (
                  <p id={`${id}-error`} role='alert' className='text-sm text-destructive'>
                    {t('firstSetup.invalidAddress')}
                  </p>
                )}
              </div>
            )}
          />
          {errors.root !== undefined && (
            <p role='alert' className='text-sm text-destructive'>
              {t('firstSetup.changed')}
            </p>
          )}
          <div>
            <Button type='submit' size='sm' className='pointer-coarse:min-h-11' disabled={!ready || isSubmitting}>
              {t(isSubmitting ? 'firstSetup.staging' : 'firstSetup.stage')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
