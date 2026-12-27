import { Fragment, use, useRef } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { buildTagOfType, FIELD_KIND, type FieldPlan } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';
import { Alert, AlertDescription, AlertTitle, Button, FieldLegend, FieldSet } from '@shared/ui';

import { CONFIG_NODE_FORM_NS } from '../i18n/ConfigNodeForm.namespace.generated';
import { toFieldName, type ConfigNodeFormModel } from '../model';
import type { GuidedGroup, GuidedProfile } from '../model/ConfigNodeForm.guided';
import { readField } from '../model/ConfigNodeForm.overrides';
import { WIREGUARD_KEEPALIVE_FIELD, WIREGUARD_PEER_FIELDS } from '../model/ConfigNodeForm.wireguard';
import { LegacyNodeFieldsContext } from './ConfigNodeForm.context';
import { useHasError } from './ConfigNodeForm.error';
import { ConfigNodeFormAdvancedFields } from './ConfigNodeFormAdvancedFields';
import { ConfigNodeFormHysteria2Obfs } from './ConfigNodeFormHysteria2Obfs';
import { ConfigNodeFormMixedUsers } from './ConfigNodeFormMixedUsers';
import { ConfigNodeFormNodeField } from './ConfigNodeFormNodeField';
import { ConfigNodeFormV2RayTransport } from './ConfigNodeFormV2RayTransport';
import { ConfigNodeFormVlessSecurity } from './ConfigNodeFormVlessSecurity';
import { ConfigNodeFormWireguardPeer } from './ConfigNodeFormWireguardPeer';

export function ConfigNodeFormGuidedFields({
  profile,
  primary,
  rest,
  builtTags,
  node,
  creating,
}: {
  profile: GuidedProfile;
  primary: readonly FieldPlan[];
  rest: readonly FieldPlan[];
  builtTags: readonly string[] | null;
  node: ConfigNodeFormModel;
  creating: boolean;
}) {
  const { t } = useTranslation(CONFIG_NODE_FORM_NS);
  const { control } = useFormContext<ConfigNodeFormModel>();
  const { configured: legacyConfigured } = use(LegacyNodeFieldsContext);
  const watchedMethod = useWatch({ control, name: 'method' });
  const watchedQuic = useWatch({ control, name: 'quic' });
  const watchedTls = useWatch({ control, name: 'tls' });
  const watchedTlsEnabled = isRecord(watchedTls) && watchedTls.enabled === true;
  const watchedUtlsEnabled = isRecord(watchedTls) && isRecord(watchedTls.utls) && watchedTls.utls.enabled === true;
  const requiredBuildTag = buildTagOfType(profile.registry, profile.type);
  const missingBuildTag =
    requiredBuildTag !== null && builtTags !== null && !builtTags.includes(requiredBuildTag) ? requiredBuildTag : null;
  const advancedTrigger = useRef<HTMLButtonElement>(null);
  const entries = new Map(primary.map((field) => [toFieldName(field.path), field]));
  const advanced = profile.advanced.flatMap((name) => {
    const field = entries.get(name);

    return field === undefined ? [] : [field];
  });
  const legacyFields = rest.filter((field) => fieldPaths(field).some((name) => legacyConfigured.has(name)));
  const otherRest = rest.filter((field) => !fieldPaths(field).some((name) => legacyConfigured.has(name)));
  const isWireguard = profile.id === 'wireguard';
  const isVlessXhttp = profile.id === 'vless-reality-xhttp';
  const advancedPaths = [
    ...(isWireguard ? [toFieldName(WIREGUARD_KEEPALIVE_FIELD.path)] : []),
    ...advanced.flatMap(fieldPaths),
  ];
  const otherPaths = otherRest.flatMap(fieldPaths);

  function hasConfiguredValue(field: FieldPlan): boolean {
    if (field.kind === FIELD_KIND.Literal) return false;

    const name = toFieldName(field.path);

    if (isWireguard && name === 'peers') {
      return (
        (Array.isArray(node.peers) && node.peers.length > 1) ||
        readField(node, 'peers.0.persistent_keepalive_interval') !== undefined
      );
    }

    if (field.children !== undefined) return field.children.some(hasConfiguredValue);

    return !profile.presetFlags.includes(name) && readField(node, name) !== undefined;
  }

  const configured = !creating && [...advanced, ...otherRest].some(hasConfiguredValue);
  const modeHasError = useHasError(isVlessXhttp ? ['transport.mode'] : []);
  const allErrorPaths = [
    ...primary.map((field) => toFieldName(field.path)),
    ...rest.map((field) => toFieldName(field.path)),
    ...(isWireguard
      ? [...WIREGUARD_PEER_FIELDS.map((field) => toFieldName(field.path)), toFieldName(WIREGUARD_KEEPALIVE_FIELD.path)]
      : []),
  ];
  const hasError = useHasError(allErrorPaths);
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

  function renderGroupContent(group: GuidedGroup) {
    if (group.custom === 'wireguard-peer') {
      return <ConfigNodeFormWireguardPeer node={node} builtTags={builtTags} onRevealAdvanced={revealAdvanced} />;
    }

    if (group.custom === 'mixed-users') {
      return <ConfigNodeFormMixedUsers />;
    }

    if (group.custom === 'hysteria2-obfs') {
      return <ConfigNodeFormHysteria2Obfs entries={entries} builtTags={builtTags} />;
    }

    if (group.custom === 'v2ray-transport' && (profile.id === 'vmess' || profile.id === 'vless')) {
      return <ConfigNodeFormV2RayTransport profileId={profile.id} />;
    }

    if (group.custom === 'vless-security') {
      return <ConfigNodeFormVlessSecurity entries={entries} builtTags={builtTags} />;
    }

    const twoCol = group.hostPort !== undefined;
    const fullWidth = new Set(group.fullWidth ?? []);

    return (
      <div className={twoCol ? 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]' : 'grid gap-3'}>
        {group.fields.map((name) => {
          if (profile.id === 'shadowsocks' && name === 'password' && watchedMethod === 'none') {
            return null;
          }

          if (
            profile.id === 'naive' &&
            name === 'quic_congestion_control' &&
            watchedQuic !== true &&
            readField(node, 'quic_congestion_control') === undefined
          ) {
            return null;
          }

          if (
            profile.id === 'vmess' &&
            (name === 'tls.server_name' || name === 'tls.utls.enabled' || name === 'tls.utls.fingerprint') &&
            !watchedTlsEnabled
          ) {
            return null;
          }

          if (
            profile.id === 'vmess' &&
            name === 'tls.utls.fingerprint' &&
            !watchedUtlsEnabled &&
            readField(node, 'tls.utls.fingerprint') === undefined
          ) {
            return null;
          }

          const field = entries.get(name);

          return field === undefined ? null : (
            <div key={name} className={twoCol && fullWidth.has(name) ? 'col-span-full min-w-0' : 'min-w-0'}>
              <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <>
      {missingBuildTag !== null && (
        <Alert>
          <AlertTitle>{t('guided.unbuiltType.title', { tag: missingBuildTag })}</AlertTitle>
          <AlertDescription>{t('guided.unbuiltType.body', { tag: missingBuildTag })}</AlertDescription>
        </Alert>
      )}
      {profile.calloutKey !== undefined && (
        <Alert>
          <AlertTitle>{t(`guided.callout.${profile.calloutKey}.title`)}</AlertTitle>
          <AlertDescription>{t(`guided.callout.${profile.calloutKey}.body`)}</AlertDescription>
        </Alert>
      )}
      <div className='flex flex-col items-start gap-2'>
        <p className='text-xs text-muted-foreground' role={creating ? undefined : 'status'}>
          {creating ? t(`guided.${profile.helpKey}`) : editStatus}
        </p>
        <Button
          type='button'
          variant='link'
          size='sm'
          className='h-auto max-w-full px-0 text-left wrap-break-word whitespace-normal max-md:min-h-11'
          onClick={revealAdvanced}
        >
          {t(`guided.${profile.jumpKey}`)}
        </Button>
      </div>
      {profile.groups.map((group) => (
        <FieldSet key={group.label} className='min-w-0 gap-3'>
          <FieldLegend variant='label'>{t(`guided.${group.label}`)}</FieldLegend>
          {group.note !== undefined && (
            <p className='text-xs text-muted-foreground'>{t(`guided.note.${group.note}`)}</p>
          )}
          {renderGroupContent(group)}
        </FieldSet>
      ))}
      {legacyFields.map((field) => (
        <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
      ))}
      <ConfigNodeFormAdvancedFields
        names={[...advancedPaths, ...otherPaths]}
        label={t('guided.advanced')}
        hint={configured ? t('guided.configured') : t(`guided.${profile.advancedHintKey}`)}
        triggerRef={advancedTrigger}
      >
        {isWireguard && <ConfigNodeFormNodeField field={WIREGUARD_KEEPALIVE_FIELD} builtTags={builtTags} />}
        {advanced.map((field) => (
          <Fragment key={field.key}>
            <ConfigNodeFormNodeField field={field} builtTags={builtTags} />
            {isVlessXhttp && field.key === 'transport.mode' && modeHasError && (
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
        {otherRest.length > 0 && (
          <ConfigNodeFormAdvancedFields names={otherPaths} label={t('guided.otherSettings')}>
            {otherRest.map((field) => (
              <ConfigNodeFormNodeField key={field.key} field={field} builtTags={builtTags} />
            ))}
          </ConfigNodeFormAdvancedFields>
        )}
      </ConfigNodeFormAdvancedFields>
    </>
  );
}

function fieldPaths(field: FieldPlan): string[] {
  return field.children?.flatMap(fieldPaths) ?? [toFieldName(field.path)];
}
