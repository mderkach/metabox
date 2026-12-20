import { linkOptions, useLocation, useNavigate } from '@tanstack/react-router';
import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { RULE_SET_LINKS } from '@test/ruleSetLinks';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { parse } from 'jsonc-parser';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { ConfigNodeAddDialogProvider } from '@features/Config/ConfigNodeAdd';

import type { SimpleRoutesLinks } from '../model/SimpleRoutes.links';
import { SimpleRoutesPage } from '../ui/SimpleRoutesPage';

const DIRECT = 'direct';
const MEDIA = 'media';
const NEWS = 'news.example.invalid';
const MUSIC = 'music.example.invalid';
const SITE = 'docs.example.invalid';
const DEVICE_LABEL = 'Ноутбук · 192.168.1.60';
const SET_TAG = 'video-sites';
const DEVICE = '192.168.1.60';
const COMMENT = '// Keep the imported rule as supplied.';
const DNS_HIJACK = { action: 'hijack-dns', inbound: ['dns-in'] };
const INBOUNDS = [
  { type: 'socks', tag: 'socks-in', listen_port: 1080 },
  { type: 'direct', tag: 'dns-in', listen_port: 1053, network: 'udp' },
];
const NEWS_RULE = { action: 'route', domain: [NEWS], outbound: DIRECT };
const MUSIC_RULE = { action: 'route', domain: [MUSIC], outbound: MEDIA };
const SERVICE = { action: 'route', rule_set: [SET_TAG], outbound: MEDIA };
const IMPORTED = {
  type: 'logical',
  mode: 'or',
  rules: [{ domain_suffix: ['private.invalid'] }, { port: [8443] }],
  action: 'reject',
};
const BASE_CONFIG = {
  outbounds: [
    { type: 'direct', tag: DIRECT },
    { type: 'socks', tag: MEDIA, server: '192.0.2.8', server_port: 1080 },
  ],
  dns: {
    servers: [{ type: 'tcp', tag: 'remote-dns', server: '192.0.2.53' }],
    rules: [
      { domain: ['internal.invalid'], action: 'reject' },
      { rule_set: [SET_TAG], action: 'route', server: 'remote-dns' },
    ],
  },
  route: {
    rules: [NEWS_RULE, MUSIC_RULE, SERVICE, IMPORTED],
    rule_set: [
      {
        type: 'remote',
        tag: SET_TAG,
        format: 'binary',
        url: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-youtube.srs',
      },
    ],
  },
};

function withImportComment(config: object) {
  return JSON.stringify(config, null, 2).replace('"mode": "or"', `${COMMENT}\n        "mode": "or"`);
}

const LINKS: SimpleRoutesLinks = {
  self: '/config/simple',
  help: '/how-it-works',
  proxies: '/proxies',
  providers: linkOptions({ to: '/config/$section', params: { section: 'providers' } }),
  raw: () => linkOptions({ to: '/config/raw' }),
  rule: (rule) => linkOptions({ to: '/config', search: { rule } }),
  diagnostics: (search) => linkOptions({ to: '/diagnostics', search }),
};

function serveSimpleText(text: string) {
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text, { headers: { ETag: '"simple-order-etag"' } })),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE)),
    ...createDeviceHandlers(),
    ...ruleSetHandlers
  );
}

function renderSimpleRoutes(initialEntry = '/config/simple') {
  function Screen() {
    const searchStr = useLocation({ select: (loc) => loc.searchStr });
    const navigate = useNavigate();
    const outbound = new URLSearchParams(searchStr).get('outbound') ?? undefined;
    return (
      <ConfigNodeAddDialogProvider>
        <SimpleRoutesPage
          links={LINKS}
          outbound={outbound}
          referenceLink={RULE_SET_LINKS.reference}
          onOutboundChange={(next) =>
            void navigate({ to: '/config/simple', search: next === undefined ? {} : { outbound: next } })
          }
        />
      </ConfigNodeAddDialogProvider>
    );
  }

  return renderWithRouter(Screen, {
    path: '/config/simple',
    initialEntry,
    validateSearch: (raw) => (typeof raw.outbound === 'string' ? { outbound: raw.outbound } : {}),
  });
}

describe('SimpleRoutesPage rule ordering, device exceptions and outbound filter in Chromium', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('ru');
  });

  it('an outbound deep link retains rule positions and reveals actual route and DNS references in the service row', async () => {
    await page.viewport(1280, 800);
    serveSimpleText(JSON.stringify(BASE_CONFIG, null, 2));
    const { router } = renderSimpleRoutes(`/config/simple?outbound=${MEDIA}`);

    const rulesRegion = await screen.findByRole('region', { name: 'Rules' });
    const findRow = (subject: string) =>
      within(rulesRegion)
        .getAllByRole('listitem')
        .find((item) => item.textContent.includes(subject));

    expect(within(rulesRegion).getByRole('button', { name: 'By type' })).toHaveAttribute('aria-pressed', 'true');
    expect(findRow(MUSIC)?.getAttribute('value')).toBe('2');
    expect(findRow(NEWS)).toBeUndefined();

    await userEvent.click(within(rulesRegion).getByRole('button', { name: 'In matching order' }));
    expect(findRow(MUSIC)?.getAttribute('value')).toBe('2');
    expect(findRow(SET_TAG)?.getAttribute('value')).toBe('3');

    await userEvent.click(within(rulesRegion).getByRole('button', { name: SET_TAG }));
    const serviceRow = findRow(SET_TAG);
    if (serviceRow === undefined) throw new Error('Expected service row');
    expect(within(serviceRow).getByText(/v2fly/)).toBeVisible();
    expect(within(serviceRow).getByRole('link', { name: 'Rule 3' })).toHaveAttribute('href', '/config?rule=3');
    expect(within(serviceRow).getByRole('link', { name: 'Rule 2' })).toHaveAttribute('href', '/config/dnsRules?node=2');

    await userEvent.click(within(rulesRegion).getByRole('button', { name: 'Clear filter' }));
    await waitFor(() => {
      expect(router.state.location.searchStr).toBe('');
      expect(findRow(NEWS)?.getAttribute('value')).toBe('1');
    });

    await userEvent.click(within(rulesRegion).getByRole('combobox', { name: 'Filter by outbound' }));
    await userEvent.click(await screen.findByRole('option', { name: DIRECT }));
    await waitFor(() => {
      expect(router.state.location.searchStr).toContain('outbound=direct');
      expect(findRow(MUSIC)).toBeUndefined();
    });
    expect(ConfigDocumentStore.getState().draft).toBeNull();
  });

  it('pointer and keyboard reorder the shared draft while preserving an imported rule and its JSONC comment', async () => {
    await page.viewport(1280, 800);
    const original = withImportComment(BASE_CONFIG);
    serveSimpleText(original);
    renderSimpleRoutes();

    const rulesRegion = await screen.findByRole('region', { name: 'Rules' });
    await userEvent.click(within(rulesRegion).getByRole('button', { name: 'In matching order' }));

    const findRow = (subject: string) =>
      within(rulesRegion)
        .getAllByRole('listitem')
        .find((item) => item.textContent.includes(subject));

    expect(within(rulesRegion).getByRole('link', { name: 'Edit in Editor' })).toHaveAttribute('href', '/config?rule=4');
    await userEvent.click(within(rulesRegion).getByRole('button', { name: 'Move rule 3 down' }));
    expect(
      await within(rulesRegion).findByText(
        'Rule 4 has conditions or an action that Simple cannot move across. Open Editor to change this order.'
      )
    ).toBeVisible();
    expect(findRow(SET_TAG)?.getAttribute('value')).toBe('3');

    const dragSecond = within(rulesRegion).getByRole('img', { name: 'Drag rule 2' });
    const newsRow = findRow(NEWS);
    if (newsRow === undefined) throw new Error('Expected NEWS row');
    await userEvent.dragAndDrop(dragSecond, newsRow);

    await waitFor(() => {
      expect(findRow(MUSIC)?.getAttribute('value')).toBe('1');
    });
    const stagedAfterDrag = ConfigDocumentStore.getState().draft ?? '';
    expect(stagedAfterDrag).toContain(COMMENT);
    expect(parse(stagedAfterDrag)).toEqual({
      ...BASE_CONFIG,
      route: { ...BASE_CONFIG.route, rules: [MUSIC_RULE, NEWS_RULE, SERVICE, IMPORTED] },
    });

    const moveFirstDown = within(rulesRegion).getByRole('button', { name: 'Move rule 1 down' });
    moveFirstDown.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(findRow(MUSIC)?.getAttribute('value')).toBe('2');
    });
    const restoredText = ConfigDocumentStore.getState().draft ?? original;
    expect(restoredText).toContain(COMMENT);
    expect(parse(restoredText)).toEqual(BASE_CONFIG);
  });

  it('a device exception and a custom domain preserve the verified leading DNS hijack without overflow at 375 px', async () => {
    await page.viewport(375, 812);
    const config = { inbounds: INBOUNDS, outbounds: BASE_CONFIG.outbounds, route: { rules: [DNS_HIJACK, MUSIC_RULE] } };
    serveSimpleText(JSON.stringify(config, null, 2));
    renderSimpleRoutes();

    const rulesRegion = await screen.findByRole('region', { name: 'Rules' });
    const musicRow = within(rulesRegion)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes(MUSIC));
    if (musicRow === undefined) throw new Error('Expected MUSIC row');

    await userEvent.click(within(musicRow).getByRole('button', { name: 'Add device exception' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Device' }));
    await userEvent.click(await screen.findByRole('option', { name: /192\.168\.1\.60/ }));
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Outbound' }));
    await userEvent.click(await screen.findByRole('option', { name: DIRECT }));

    expect(within(dialog).getByText(`New rule 2 · ${DEVICE_LABEL} → ${DIRECT}`)).toBeVisible();
    expect(within(dialog).getByText('General rule 2 moves to position 3.')).toBeVisible();
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to draft' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(parse(ConfigDocumentStore.getState().draft ?? '')).toEqual({
      ...config,
      route: { rules: [DNS_HIJACK, { ...MUSIC_RULE, outbound: DIRECT, source_ip_cidr: [DEVICE] }, MUSIC_RULE] },
    });

    await userEvent.click(within(rulesRegion).getByRole('button', { name: 'Add site or address' }));
    const siteDialog = await screen.findByRole('dialog');
    await userEvent.fill(within(siteDialog).getByRole('textbox', { name: 'Domain or IP address' }), SITE);
    await userEvent.click(within(siteDialog).getByRole('combobox', { name: 'Outbound' }));
    await userEvent.click(await screen.findByRole('option', { name: MEDIA }));

    expect(within(siteDialog).getByText(`New rule 4 · All devices → ${MEDIA}`)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    await userEvent.click(within(siteDialog).getByRole('button', { name: 'Add to draft' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(parse(ConfigDocumentStore.getState().draft ?? '')).toEqual({
      ...config,
      route: {
        rules: [
          DNS_HIJACK,
          { ...MUSIC_RULE, outbound: DIRECT, source_ip_cidr: [DEVICE] },
          MUSIC_RULE,
          { action: 'route', domain: [SITE], outbound: MEDIA },
        ],
      },
    });
  });

  it('an unknown overlap blocks staging and preserves the imported JSONC byte for byte', async () => {
    await page.viewport(375, 812);
    const config = { outbounds: BASE_CONFIG.outbounds, route: { rules: [IMPORTED, MUSIC_RULE] } };
    const original = withImportComment(config);
    serveSimpleText(original);
    renderSimpleRoutes();

    const rulesRegion = await screen.findByRole('region', { name: 'Rules' });
    const musicRow = within(rulesRegion)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes(MUSIC));
    if (musicRow === undefined) throw new Error('Expected MUSIC row');

    await userEvent.click(within(musicRow).getByRole('button', { name: 'Add device exception' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Device' }));
    await userEvent.click(await screen.findByRole('option', { name: /192\.168\.1\.60/ }));
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Outbound' }));
    await userEvent.click(await screen.findByRole('option', { name: DIRECT }));

    expect(within(dialog).getByRole('button', { name: 'Add to draft' })).toBeDisabled();
    expect(
      within(dialog).getByText('Possible overlap with rule 1. Review its conditions in Editor or JSON.')
    ).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(ConfigDocumentStore.getState().draft).toBeNull();
  });

  it('a long outbound tag keeps the rule filter inside a 320 px viewport', async () => {
    const longTag = 'long-outbound-tag-without-spaces-for-a-narrow-viewport-that-must-truncate-in-the-filter-menu';
    await page.viewport(320, 812);
    serveSimpleText(
      JSON.stringify(
        {
          outbounds: [
            { type: 'direct', tag: DIRECT },
            { type: 'socks', tag: longTag, server: '192.0.2.8', server_port: 1080 },
          ],
          route: { rules: [NEWS_RULE, { ...MUSIC_RULE, outbound: longTag }] },
        },
        null,
        2
      )
    );
    renderSimpleRoutes(`/config/simple?outbound=${DIRECT}`);

    const rulesRegion = await screen.findByRole('region', { name: 'Rules' });
    const filter = within(rulesRegion).getByRole('combobox', { name: 'Filter by outbound' });
    filter.focus();
    await userEvent.keyboard('{Enter}');

    const option = await screen.findByRole('option', { name: longTag });
    const optBox = option.getBoundingClientRect();
    expect(optBox.left).toBeGreaterThanOrEqual(0);
    expect(optBox.right).toBeLessThanOrEqual(320);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });
});
