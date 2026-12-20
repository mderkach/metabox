import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { RULE_SET_ENDPOINT } from '@entities/RuleSet';
import { RULE_SET_CATALOG_FIXTURE } from '@entities/RuleSet/__tests__/RuleSet.fixture';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { parseJsonc } from '@shared/lib/jsonc';
import { Dialog, Toaster } from '@shared/ui';

import { RuleCatalogAddDialog } from '../ui/RuleCatalogAddDialog';

const CORE_VERSION = '1.14.3-extended-2.7.3';
const EXIT = 'media-exit';
const BACKUP = 'backup';
const RESOLVER = 'media-resolver';
const CATEGORY = 'youtube';
const SET_TAG = 'geosite-youtube';
const EXISTING_TAG = 'video-sites';
const SET_URL = 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-youtube.srs';
const HIJACK = { inbound: ['queries'], action: 'hijack-dns' };
const BASE_CONFIG = {
  inbounds: [
    { type: 'socks', tag: 'client', listen: '127.0.0.1', listen_port: 11080 },
    { type: 'direct', tag: 'queries', listen: '127.0.0.1', listen_port: 1053, network: 'udp' },
  ],
  outbounds: [
    { type: 'direct', tag: EXIT },
    { type: 'socks', tag: BACKUP, server: '192.0.2.8', server_port: 1080 },
  ],
  dns: { servers: [{ type: 'tcp', tag: RESOLVER, detour: EXIT, server: '192.0.2.53' }], rules: [] },
  route: { rules: [HIJACK] },
};

function serveCatalogStand(
  text: string,
  providers: Record<string, unknown> = {},
  proxies: Record<string, unknown> = {}
) {
  ConfigDocumentStore.getState().load(text, '"catalog-etag"');
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text, { headers: { ETag: '"catalog-etag"' } })),
    http.get(RULE_SET_ENDPOINT.catalog(), () => HttpResponse.json(RULE_SET_CATALOG_FIXTURE)),
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        core: { type: 'sing-box', variant: 'extended', version: CORE_VERSION },
        singbox_version: CORE_VERSION,
      })
    ),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE)),
    http.get(PROXY_ENDPOINT.providers(), () => HttpResponse.json({ providers })),
    http.get(PROXY_ENDPOINT.proxies(), () => HttpResponse.json({ proxies })),
    ...createDeviceHandlers(),
    ...ruleSetHandlers
  );
}

async function pickOption(trigger: HTMLElement, optionName: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name: optionName }));
}

function readDraftJson(): unknown {
  const { value, failure } = parseJsonc(ConfigDocumentStore.getState().draft ?? '{}');
  expect(failure).toBeNull();
  return value;
}

describe('RuleCatalogAddDialog Base UI selects, layout and runtime subscription states', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await page.viewport(1280, 800);
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('ru');
  });

  it('previews and stages one source-qualified route and DNS pair after exact rules with the same outcome', async () => {
    const baseText = JSON.stringify(BASE_CONFIG, null, 2);
    serveCatalogStand(baseText);

    const firstRender = renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={baseText}
          outbounds={BASE_CONFIG.outbounds}
          stagedTags={new Set()}
          initialOutbound={BACKUP}
          initialService='YouTube'
          finalFocus={false}
          onAdded={vi.fn<() => void>()}
        />
      </Dialog>
    ));

    const firstDialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    expect(firstDialog.getByRole('searchbox', { name: 'Find a service' })).toHaveValue('YouTube');
    const firstOutbound = await firstDialog.findByRole('combobox', { name: 'Send traffic through' });
    expect(within(firstOutbound).getByText(BACKUP)).toBeVisible();
    expect(firstOutbound).toHaveAccessibleDescription('In applied config');
    expect(
      await firstDialog.findByText(
        `No compatible DNS resolver for ${BACKUP}. Configure a resolver with a matching connection.`
      )
    ).toBeVisible();
    expect(firstDialog.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
    firstRender.unmount();

    const exactRoute = { domain: ['youtube.com'], action: 'route', outbound: EXIT };
    const exactDns = { domain: 'youtube.com', action: 'route', server: RESOLVER };
    const configWithExact = {
      ...BASE_CONFIG,
      route: { rules: [HIJACK, exactRoute] },
      dns: { ...BASE_CONFIG.dns, rules: [exactDns] },
    };
    const text = JSON.stringify(configWithExact, null, 2);
    serveCatalogStand(text);

    const onAdded = vi.fn<() => void>();
    renderWithRouter(() => (
      <>
        <Toaster />
        <Dialog open>
          <RuleCatalogAddDialog
            text={text}
            outbounds={BASE_CONFIG.outbounds}
            stagedTags={new Set()}
            initialOutbound={BACKUP}
            initialService='YouTube'
            finalFocus={false}
            onAdded={onAdded}
          />
        </Dialog>
      </>
    ));

    const dialogElement = await screen.findByRole('dialog', { name: 'Add service' });
    const dialog = within(dialogElement);
    const outboundSelect = await dialog.findByRole('combobox', { name: 'Send traffic through' });

    expect(await dialog.findByRole('radio', { name: `${CATEGORY} Runet Freedom · geosite` })).toBeVisible();
    await userEvent.click(dialog.getByRole('radio', { name: `${CATEGORY} v2fly · geosite` }));
    await pickOption(outboundSelect, EXIT);
    const resolverSelect = await dialog.findByRole('combobox', { name: 'DNS resolver' });
    await pickOption(resolverSelect, RESOLVER);

    const submit = dialog.getByRole('button', { name: 'Add to draft' });
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    expect(dialog.getByText('Route #3')).toBeVisible();
    expect(dialog.getByText('DNS rule #2')).toBeVisible();
    const previewRegion = dialog.getByRole('region', { name: 'Draft changes' });
    expect(
      within(previewRegion).getByText('The rules cover all devices whose traffic passes through the core.')
    ).toBeVisible();
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    await userEvent.click(submit);
    expect(onAdded).toHaveBeenCalledOnce();
    expect(readDraftJson()).toEqual({
      ...configWithExact,
      route: {
        rules: [HIJACK, exactRoute, { action: 'route', rule_set: [SET_TAG], outbound: EXIT }],
        rule_set: [{ type: 'remote', tag: SET_TAG, format: 'binary', url: SET_URL }],
      },
      dns: {
        ...configWithExact.dns,
        rules: [exactDns, { action: 'route', rule_set: [SET_TAG], server: RESOLVER }],
      },
    });
  });

  it('reuses an existing DNS rule at 375 px without overflow and keeps a repeated pair unchanged via Done', async () => {
    await page.viewport(375, 812);
    const existingSet = { type: 'remote', tag: EXISTING_TAG, format: 'binary', url: SET_URL };
    const config = {
      ...BASE_CONFIG,
      dns: { ...BASE_CONFIG.dns, rules: [{ rule_set: [EXISTING_TAG], action: 'route', server: RESOLVER }] },
      route: { ...BASE_CONFIG.route, rule_set: [existingSet] },
    };
    const text = JSON.stringify(config, null, 2);
    serveCatalogStand(text);

    const onAdded = vi.fn<() => void>();
    const { unmount } = renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={text}
          outbounds={BASE_CONFIG.outbounds}
          stagedTags={new Set()}
          finalFocus={false}
          onAdded={onAdded}
        />
      </Dialog>
    ));

    const dialogElement = await screen.findByRole('dialog', { name: 'Add service' });
    const dialog = within(dialogElement);
    await userEvent.fill(dialog.getByRole('searchbox', { name: 'Find a service' }), CATEGORY);
    await userEvent.click(await dialog.findByRole('radio', { name: `${CATEGORY} v2fly · geosite` }));
    await pickOption(dialog.getByRole('combobox', { name: 'Send traffic through' }), EXIT);

    const submit = dialog.getByRole('button', { name: 'Add to draft' });
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    expect(dialog.getByText(EXISTING_TAG)).toBeVisible();
    expect(dialog.getByText('DNS rule #1')).toBeVisible();
    expect(dialog.getByText(/keep existing rule/)).toBeVisible();
    expect(dialogElement.scrollWidth).toBeLessThanOrEqual(dialogElement.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    await userEvent.click(submit);
    const stagedOnce = ConfigDocumentStore.getState().draft ?? '';
    expect(stagedOnce).not.toBe('');
    unmount();

    const onSecondClose = vi.fn<() => void>();
    renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={stagedOnce}
          outbounds={BASE_CONFIG.outbounds}
          stagedTags={new Set()}
          finalFocus={false}
          onAdded={onSecondClose}
        />
      </Dialog>
    ));

    const secondDialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    await userEvent.fill(secondDialog.getByRole('searchbox', { name: 'Find a service' }), CATEGORY);
    await userEvent.click(await secondDialog.findByRole('radio', { name: `${CATEGORY} v2fly · geosite` }));
    await pickOption(secondDialog.getByRole('combobox', { name: 'Send traffic through' }), EXIT);
    await userEvent.click(await secondDialog.findByRole('button', { name: 'Done' }));
    expect(ConfigDocumentStore.getState().draft).toBe(stagedOnce);
  });

  it('identifies an imported DNS conflict and leaves a pre-existing draft byte-for-byte intact', async () => {
    const imported = {
      ...BASE_CONFIG,
      dns: {
        ...BASE_CONFIG.dns,
        rules: [{ domain_suffix: ['youtube.com'], action: 'reject' }],
      },
    };
    const appliedText = JSON.stringify(imported, null, 2);
    const dirtyDraft = JSON.stringify({ ...imported, log: { level: 'warn' } }, null, 2);
    serveCatalogStand(appliedText);
    ConfigDocumentStore.getState().replace(dirtyDraft);

    renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={dirtyDraft}
          outbounds={BASE_CONFIG.outbounds}
          stagedTags={new Set()}
          finalFocus={false}
          onAdded={vi.fn<() => void>()}
        />
      </Dialog>
    ));

    const dialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    await userEvent.fill(dialog.getByRole('searchbox', { name: 'Find a service' }), CATEGORY);
    await userEvent.click(await dialog.findByRole('radio', { name: `${CATEGORY} v2fly · geosite` }));
    await pickOption(dialog.getByRole('combobox', { name: 'Send traffic through' }), EXIT);
    await pickOption(await dialog.findByRole('combobox', { name: 'DNS resolver' }), RESOLVER);

    expect(
      await dialog.findByText('DNS rule #1 may change how this service is resolved. Review it in Editor.')
    ).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
    expect(ConfigDocumentStore.getState().draft).toBe(dirtyDraft);
  });

  it('replaces selected initial search text on typing in an empty configuration without touching the draft', async () => {
    serveCatalogStand('{}');

    renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text='{}'
          outbounds={[]}
          stagedTags={new Set()}
          initialService='YouTube'
          finalFocus={false}
          onAdded={vi.fn<() => void>()}
        />
      </Dialog>
    ));

    const dialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    const search = dialog.getByRole('searchbox', { name: 'Find a service' });
    await waitFor(() => {
      expect(search).toHaveFocus();
    });
    expect(search).toHaveValue('YouTube');
    expect(await dialog.findByRole('radio', { name: `${CATEGORY} v2fly · geosite` })).toBeVisible();
    expect(dialog.getAllByRole('combobox')).toHaveLength(1);
    expect(dialog.getByRole('button', { name: 'Add to draft' })).toBeDisabled();

    await userEvent.keyboard('d');
    expect(search).toHaveValue('d');
    expect(ConfigDocumentStore.getState().draft).toBeNull();
  });

  it('distinguishes staged subscriptions from applied runtime subscription servers with and without a group', async () => {
    const providerTag = 'synthetic-provider';
    const groupTag = 'subscription-group';
    const childName = `${providerTag}/node-a`;
    const childProxy = { name: childName, type: 'Socks5', udp: true, history: [] };
    const groupedText = JSON.stringify(
      {
        providers: [{ type: 'remote', tag: providerTag, url: 'https://subscription.example.invalid/list' }],
        outbounds: [{ type: 'selector', tag: groupTag, providers: [providerTag] }],
      },
      null,
      2
    );

    serveCatalogStand(groupedText);
    const { unmount } = renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={groupedText}
          outbounds={[{ type: 'selector', tag: groupTag, providers: [providerTag] }]}
          stagedTags={new Set([groupTag])}
          hasStagedSubscriptions
          initialService='Discord'
          finalFocus={false}
          onAdded={vi.fn<() => void>()}
        />
      </Dialog>
    ));

    const stagedDialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    expect(
      await stagedDialog.findByText('Apply the draft to let the router load servers from the new subscription.')
    ).toBeVisible();
    const stagedOutbound = stagedDialog.getByRole('combobox', { name: 'Send traffic through' });
    expect(within(stagedOutbound).getByText(new RegExp(groupTag))).toBeVisible();
    expect(stagedOutbound).toHaveAccessibleDescription('Added to draft');
    expect(
      await stagedDialog.findByText(
        `The catalog cannot pair DNS through the subscription group “${groupTag}”. Use a verified outbound such as a direct connection or a compatible SOCKS5 server.`
      )
    ).toBeVisible();
    expect(stagedDialog.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
    unmount();

    serveCatalogStand(
      groupedText,
      {
        [providerTag]: {
          name: providerTag,
          type: 'Proxy',
          vehicleType: 'HTTP',
          updatedAt: '2026-01-01T00:00:00Z',
          proxies: [childProxy],
        },
      },
      {
        [childName]: childProxy,
        [groupTag]: { ...childProxy, name: groupTag, type: 'Selector', all: [childName], now: childName },
      }
    );

    renderWithRouter(() => (
      <Dialog open>
        <RuleCatalogAddDialog
          text={groupedText}
          outbounds={[{ type: 'selector', tag: groupTag, providers: [providerTag] }]}
          stagedTags={new Set()}
          appliedProviderTags={new Set([providerTag])}
          initialService='Discord'
          finalFocus={false}
          onAdded={vi.fn<() => void>()}
        />
      </Dialog>
    ));

    const appliedDialog = within(await screen.findByRole('dialog', { name: 'Add service' }));
    expect(await appliedDialog.findByText('The core lists 1 subscription server in this group.')).toBeVisible();
    const appliedOutbound = appliedDialog.getByRole('combobox', { name: 'Send traffic through' });
    expect(appliedOutbound).toHaveAccessibleDescription('In applied config');
    expect(appliedDialog.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
  });
});
