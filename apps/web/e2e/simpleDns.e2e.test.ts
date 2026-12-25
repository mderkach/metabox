import { SHARED_NS } from '../src/shared/i18n/Shared.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const RESOLVER = 'office-dns';
const ADDRESS = '192.0.2.54';
const DOMAIN = 'office.example';
const DIRECT = 'wan';
const PROXY = 'proxy';
const NODE = 'relay';
const DIRECT_RULE = { action: 'route', domain: [DOMAIN], server: 'old-dns' };
const CONFIG = {
  log: { level: 'warn' },
  inbounds: [
    { type: 'socks', tag: 'client', listen: '127.0.0.1', listen_port: 11080 },
    { type: 'direct', tag: 'queries', listen: '127.0.0.1', listen_port: 1053, network: 'udp' },
  ],
  outbounds: [
    { type: 'direct', tag: DIRECT },
    { type: 'socks', tag: NODE, server: '192.0.2.5', server_port: 1080 },
    { type: 'selector', tag: PROXY, outbounds: [NODE] },
  ],
  route: {
    rules: [
      { action: 'hijack-dns', inbound: ['queries'] },
      { action: 'route', domain: [DOMAIN], outbound: DIRECT },
      { action: 'route', domain: ['proxy.example'], outbound: PROXY },
      { action: 'route', domain: ['relay.example'], outbound: NODE },
    ],
    final: PROXY,
  },
  dns: {
    servers: [
      { type: 'tcp', tag: 'old-dns', server: '192.0.2.53' },
      { type: 'tcp', tag: 'group-dns', server: '192.0.2.55', detour: PROXY },
      { type: 'hosts', tag: 'imported', predefined: { 'local.example': '192.0.2.1' } },
    ],
    rules: [DIRECT_RULE],
    final: 'old-dns',
    disable_cache: true,
  },
};

test(
  'adding a resolver only changes inventory until reassignment in the shared DNS draft',
  { tag: E2E_TAG.Mock },
  async ({ simpleDns: dns, simpleRoutesPage: routes, applyBar }) => {
    await routes.openWithConfig(CONFIG);
    await dns.settings.click();
    await expect(dns.assignments).toBeVisible();
    await expect(dns.assignment(DOMAIN)).toContainText('old-dns');
    await test.step('add a TCP resolver and inspect the shared document', async () => {
      await dns.add.click();
      await dns.name.fill(RESOLVER);
      await dns.address.fill(ADDRESS);
      await dns.stage.click();
      await expect(dns.inventoryRow(RESOLVER)).toContainText(dns.unassigned);
      await expect(dns.assignment(DOMAIN)).toContainText('old-dns');
      await routes.jsonView.click();
      await expect(routes.configText).toHaveValue(new RegExp(RESOLVER));
      const text: unknown = JSON.parse(await routes.configText.inputValue());
      expect(text).toEqual({
        ...CONFIG,
        dns: { ...CONFIG.dns, servers: [...CONFIG.dns.servers, { tag: RESOLVER, type: 'tcp', server: ADDRESS }] },
      });
      await routes.simpleView.click();
      await dns.settings.click();
    });
    await test.step('reassign the direct path, leaving the other paths and imported settings intact', async () => {
      await dns.select(dns.assignment(DOMAIN), RESOLVER);
      await expect(dns.assignment(DOMAIN)).toContainText(RESOLVER);
      await routes.jsonView.click();
      const staged: unknown = JSON.parse(await routes.configText.inputValue());
      expect(staged).toEqual({
        ...CONFIG,
        dns: {
          ...CONFIG.dns,
          servers: [...CONFIG.dns.servers, { tag: RESOLVER, type: 'tcp', server: ADDRESS }],
          rules: [{ ...DIRECT_RULE, server: RESOLVER }],
        },
      });
      await applyBar.apply();
      await expect(applyBar.nodeChanges).toContainText(translate(SHARED_NS, 'nodeKind.dnsRules'));
      await expect(applyBar.nodeChanges).toContainText(RESOLVER);
      await expect(applyBar.confirmPrompt).toBeHidden();
    });
  }
);
