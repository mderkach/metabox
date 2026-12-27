import { Link } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { use, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { canStartManagedConfig, ConfigDocumentState, managedStarterExit, useConfigDocument } from '@entities/Config';
import { useDataplane } from '@entities/Dataplane';
import { ConfigNodeAddDialogContext } from '@features/Config/ConfigNodeAdd';
import { cn } from '@shared/lib/utils';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  Dialog,
  QueryFailure,
  SkeletonRows,
  SURFACE,
} from '@shared/ui';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import { canConfigureFirstSetup } from '../model/SimpleRoutes.firstSetup';
import type { SimpleRuleNavigation, SimpleRoutesLinks } from '../model/SimpleRoutes.links';
import { toSimpleRoutes } from '../model/SimpleRoutes.model';
import { SimpleRoutesAddDialog } from './SimpleRoutesAddDialog';
import { SimpleRoutesAddTrigger } from './SimpleRoutesAddTrigger';
import { SimpleRoutesDns } from './SimpleRoutesDns';
import { SimpleRoutesFirstSetup } from './SimpleRoutesFirstSetup';
import { SimpleRoutesHelp } from './SimpleRoutesHelp';
import { SimpleRoutesInterception } from './SimpleRoutesInterception';
import { SimpleRoutesOutbounds } from './SimpleRoutesOutbounds';
import { SimpleRoutesRules } from './SimpleRoutesRules';

export function SimpleRoutesPage({
  links,
  outbound,
  device,
  from,
  revealRules,
  revealDns,
  referenceLink,
  onOutboundChange,
  onCancelDevice,
}: Omit<SimpleRuleNavigation, 'links'> & {
  links: SimpleRoutesLinks;
  outbound?: string;
  device?: string;
  from?: 'devices';
  revealRules?: boolean | undefined;
  revealDns?: boolean | undefined;
  onCancelDevice?: () => void;
}) {
  const { t } = useTranslation(SIMPLE_ROUTES_NS);
  const document = useConfigDocument();
  const dataplane = useDataplane();
  const addDialog = use(ConfigNodeAddDialogContext);
  const starterId = useId();
  const starterTrigger = useRef<HTMLButtonElement>(null);
  const outboundsTrigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | undefined>(undefined);
  const content = useRef<HTMLDivElement>(null);
  const dnsSection = useRef<HTMLElement>(null);
  const rulesSection = useRef<HTMLElement>(null);
  const revealInitialRules = useRef(revealRules === true && outbound !== undefined);
  const revealInitialDns = useRef(revealDns === true);
  const [open, setOpen] = useState(false);
  const { config, text, appliedText } = document;
  const appliedEtag = ConfigDocumentState.use.appliedEtag();
  const model = useMemo(
    () => (config === null || text === null ? null : toSimpleRoutes(config, text, appliedText, appliedEtag)),
    [config, text, appliedText, appliedEtag]
  );
  const modelReady = model !== null;
  const source = document.query.data;
  const appliedConfig = source?.config ?? null;
  const sourceEmpty = appliedConfig !== null && source?.unknown.length === 0 && Object.keys(appliedConfig).length === 0;
  const plane = dataplane.data?.model;
  const needsFirstSetup =
    sourceEmpty || (appliedText !== null && plane !== undefined && canStartManagedConfig(appliedText, plane));
  const canEnableInterception =
    appliedConfig !== null &&
    source?.unknown.length === 0 &&
    canConfigureFirstSetup(dataplane.data) &&
    !dataplane.data.model.enabled &&
    managedStarterExit(appliedConfig, dataplane.data.model) !== undefined;
  const starterStaged = needsFirstSetup && config !== null && managedStarterExit(config, plane) !== undefined;
  const canSelectBeforeApply =
    needsFirstSetup &&
    canConfigureFirstSetup(dataplane.data) &&
    (starterStaged || (text !== null && canStartManagedConfig(text, dataplane.data.model)));
  const firstServer = config?.outbounds?.[0]?.tag;
  const setDialogReady = addDialog?.setReady;

  useLayoutEffect(
    function revealLinkedRules() {
      const scroller = content.current;
      if (!modelReady || scroller === null) return;
      if (revealInitialRules.current && rulesSection.current !== null) {
        revealInitialRules.current = false;
        scroller.scrollTop += rulesSection.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        return;
      }
      if (revealInitialDns.current && dnsSection.current !== null) {
        revealInitialDns.current = false;
        scroller.scrollTop += dnsSection.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      }
    },
    [modelReady]
  );

  useEffect(
    function registerAddDialog() {
      if (!modelReady || !setDialogReady) return;
      setDialogReady(true);
      return function unregisterAddDialog() {
        setDialogReady(false);
      };
    },
    [modelReady, setDialogReady]
  );

  function closeAddDialog() {
    // The first outbound replaces the starter and removes its trigger.
    if (opener.current === starterTrigger.current) opener.current = undefined;
    setOpen(false);
  }

  function restoreAddFocus() {
    return opener.current?.isConnected === true ? true : outboundsTrigger.current;
  }

  return (
    <div ref={content} className='min-h-0 grow overflow-y-auto px-4 py-5 sm:px-6'>
      <div className='flex w-full max-w-[90rem] min-w-0 flex-col gap-6'>
        {document.isPending && <SkeletonRows className={SURFACE} />}

        {document.query.isLoadingError && <QueryFailure messageKey='source.config' query={document.query} />}

        {model === null && document.query.isSuccess && (
          <Alert>
            <AlertTitle>{t('unavailable.title')}</AlertTitle>
            <AlertDescription>{t('unavailable.description')}</AlertDescription>
          </Alert>
        )}

        {model !== null && (
          <>
            {from === 'devices' && device !== undefined && links.device !== undefined && (
              <div className='flex flex-wrap items-center gap-2'>
                <Link {...links.device(device)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
                  <ArrowLeft className='mr-1.5 size-3.5' aria-hidden='true' />
                  {t('list.backToDevice')}
                </Link>
              </div>
            )}
            <SimpleRoutesHelp to={links.help} />
            <Dialog
              handle={addDialog?.handle}
              open={open}
              onOpenChange={(next, details) => {
                if (next) opener.current = details.trigger;
                setOpen(next);
              }}
            >
              {model.empty && (
                <section aria-labelledby={starterId}>
                  <Card size='sm'>
                    <CardHeader>
                      <h2 id={starterId} className='text-base font-semibold'>
                        {t('starter.title')}
                      </h2>
                      <CardDescription>{t('starter.description')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <SimpleRoutesAddTrigger ref={starterTrigger} primary />
                    </CardContent>
                  </Card>
                </section>
              )}

              {text !== null && (
                <SimpleRoutesRules
                  ref={rulesSection}
                  links={links}
                  onOutboundChange={onOutboundChange}
                  onCancelDevice={onCancelDevice}
                  referenceLink={referenceLink}
                  model={model}
                  text={text}
                  outbound={outbound}
                  device={device}
                />
              )}
              <SimpleRoutesOutbounds
                proxiesTo={links.proxies}
                onOutboundChange={onOutboundChange}
                outboundEntries={model.outboundEntries}
                outboundTypes={model.outboundTypes}
                outboundRuleCounts={model.outboundRuleCounts}
                providers={model.providers}
                stagedTags={model.stagedTags}
                hasStagedSubscriptions={model.hasStagedSubscriptions}
                suggestServices={model.suggestServices}
                outbound={outbound}
                addTriggerRef={outboundsTrigger}
              />
              {text !== null && (
                <SimpleRoutesDns
                  ref={dnsSection}
                  text={text}
                  servers={model.dnsServers}
                  rules={model.dnsRules}
                  final={model.dnsFinal}
                  rawLink={links.raw}
                >
                  {needsFirstSetup && firstServer !== undefined && firstServer !== '' && (
                    <SimpleRoutesFirstSetup
                      text={text}
                      appliedText={appliedText}
                      server={firstServer}
                      starterStaged={starterStaged}
                    />
                  )}
                </SimpleRoutesDns>
              )}
              <SimpleRoutesInterception
                inbounds={model.inbounds}
                appliedConfig={appliedConfig}
                waitForConfig={needsFirstSetup}
                canSelectBeforeApply={canSelectBeforeApply}
                canEnableInterception={canEnableInterception}
              />
              <SimpleRoutesAddDialog
                providersLink={links.providers}
                takenTags={model.takenTags}
                onAdded={closeAddDialog}
                finalFocus={restoreAddFocus}
              />
            </Dialog>
          </>
        )}
      </div>
    </div>
  );
}
