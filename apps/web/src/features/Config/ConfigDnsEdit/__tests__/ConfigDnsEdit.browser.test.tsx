import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { parse } from 'jsonc-parser';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { ConfigDocumentStore, useConfigCurrent } from '@entities/Config';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { ConfigDnsEdit } from '../ui/ConfigDnsEdit';

const SERVERS = [
  { type: 'tcp', tag: 'primary', server: '192.0.2.10' },
  { type: 'tcp', tag: 'alpha', server: '192.0.2.11' },
  { type: 'tcp', tag: 'beta', server: '192.0.2.12' },
  { type: 'tcp', tag: 'gamma', server: '192.0.2.13' },
];
const CHAIN = { type: 'fallback', tag: 'chain', servers: ['primary', 'alpha', 'beta'], timeout: '2s' };
const HOSTS = { type: 'hosts', tag: 'lan', path: ['example.hosts'], predefined: { 'keep.example': '192.0.2.80' } };
const BASE_CONFIG = {
  dns: {
    servers: [...SERVERS, CHAIN, HOSTS],
    final: 'chain',
    strategy: 'prefer_ipv4',
    rules: [{ domain: 'keep.example', server: 'lan' }],
  },
  route: { default_domain_resolver: 'primary' },
};
const NOTE = '// retain this imported note';
const BASE_JSONC = JSON.stringify(BASE_CONFIG, null, 2).replace('  "route"', `  ${NOTE}\n  "route"`);
const DOMAIN = 'lab.home.arpa';
const ADDRESSES = ['192.0.2.44', '2001:db8::44'];

function LiveDnsEdit({ initial }: { initial: string }) {
  const text = useConfigCurrent() ?? initial;
  return (
    <div className='p-4'>
      <ConfigDnsEdit text={text} />
    </div>
  );
}

function serveDnsCore() {
  worker.use(
    http.get(DAEMON_ENDPOINT.status(), () =>
      HttpResponse.json({
        ...DAEMON_STATUS_FIXTURE,
        core: { type: 'sing-box', variant: 'extended', version: '1.14.3-extended-2.7.3' },
      })
    )
  );
}

describe('ConfigDnsEdit backup chains, static records, and DNS assignments in Chromium', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('en');
    serveDnsCore();
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    document.documentElement.classList.remove('dark');
    await i18next.changeLanguage('ru');
  });

  it('the backup order follows the chain across pointer and keyboard edits while preserving comments', async () => {
    await page.viewport(1280, 800);
    ConfigDocumentStore.getState().load(BASE_JSONC, '"dns-etag"');
    renderWithQuery(<LiveDnsEdit initial={BASE_JSONC} />);

    await userEvent.click(await screen.findByText('Backup servers'));
    const chainRegion = await screen.findByRole('region', { name: 'chain' });
    const backupList = () => within(chainRegion).getByRole('list', { name: 'Order of backup servers' });
    const listTexts = () =>
      within(backupList())
        .getAllByRole('listitem')
        .map((item) => item.textContent);

    expect(screen.getByRole('button', { name: 'Move alpha up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move beta down' })).toBeDisabled();

    const addGamma = screen.getByRole('button', { name: 'Add gamma as a backup' });
    addGamma.focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      const gammaItem = within(backupList())
        .getAllByRole('listitem')
        .find((item) => item.textContent.includes('gamma'));
      expect(gammaItem).toHaveFocus();
    });
    await userEvent.keyboard('{Enter}');
    expect(listTexts()).toEqual([
      expect.stringContaining('alpha'),
      expect.stringContaining('beta'),
      expect.stringContaining('gamma'),
    ]);

    const moveGammaUp = screen.getByRole('button', { name: 'Move gamma up' });
    moveGammaUp.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(listTexts()).toEqual([
        expect.stringContaining('alpha'),
        expect.stringContaining('gamma'),
        expect.stringContaining('beta'),
      ]);
      expect(screen.getByRole('button', { name: 'Move gamma up' })).toHaveFocus();
    });

    const dragBeta = within(chainRegion).getByRole('img', { name: 'Drag beta' });
    const alphaRow = within(backupList())
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('alpha'));
    if (alphaRow === undefined) throw new Error('Expected alpha row');
    await userEvent.dragAndDrop(dragBeta, alphaRow);
    await waitFor(() => {
      expect(listTexts()).toEqual([
        expect.stringContaining('beta'),
        expect.stringContaining('alpha'),
        expect.stringContaining('gamma'),
      ]);
    });

    const removeAlpha = screen.getByRole('button', { name: 'Remove alpha from backups' });
    removeAlpha.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      const gammaItem = within(backupList())
        .getAllByRole('listitem')
        .find((item) => item.textContent.includes('gamma'));
      expect(gammaItem).toHaveFocus();
    });

    const staged = ConfigDocumentStore.getState().draft ?? '';
    expect(staged).toContain(NOTE);
    expect(parse(staged)).toEqual({
      ...BASE_CONFIG,
      dns: {
        ...BASE_CONFIG.dns,
        servers: [...SERVERS, { ...CHAIN, servers: ['primary', 'beta', 'gamma'] }, HOSTS],
      },
    });
  });

  it('address family and static records share the JSONC draft while preserving comments', async () => {
    await page.viewport(1280, 800);
    ConfigDocumentStore.getState().load(BASE_JSONC, '"dns-etag"');
    renderWithQuery(<LiveDnsEdit initial={BASE_JSONC} />);

    await userEvent.click(await screen.findByText('Advanced: IPv6 and static records'));
    const family = await screen.findByRole('combobox', { name: 'DNS address family' });
    expect(within(family).getByText('Prefer IPv4')).toBeVisible();

    await userEvent.click(await screen.findByText(/Static records ·/));
    const addRecord = () => screen.getByRole('button', { name: 'Add record' });
    await userEvent.click(addRecord());
    const domainInput = () => screen.getByRole('textbox', { name: 'Domain' });
    await waitFor(() => {
      expect(domainInput()).toHaveFocus();
    });
    await userEvent.keyboard('{Escape}');
    expect(addRecord()).toHaveFocus();
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    await userEvent.click(addRecord());
    await userEvent.fill(domainInput(), DOMAIN);
    const addressesInput = () => screen.getByRole('textbox', { name: 'IP addresses' });
    await userEvent.fill(addressesInput(), '999.0.0.1');
    await userEvent.click(screen.getByRole('button', { name: 'Add to draft' }));
    expect(addressesInput()).toHaveAttribute('aria-invalid', 'true');

    await userEvent.fill(addressesInput(), ADDRESSES.join(', '));
    await userEvent.click(screen.getByRole('button', { name: 'Add to draft' }));
    await waitFor(() => {
      expect(addRecord()).toHaveFocus();
    });

    await userEvent.click(screen.getByRole('button', { name: `Edit ${DOMAIN}` }));
    expect(addressesInput()).toHaveValue(ADDRESSES.join(', '));
    const renamed = 'dual.home.arpa';
    await userEvent.fill(domainInput(), renamed);
    await userEvent.click(screen.getByRole('button', { name: 'Save to draft' }));

    const removeKeep = screen.getByRole('button', { name: 'Remove keep.example' });
    removeKeep.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(addRecord()).toHaveFocus();
    });

    await userEvent.click(family);
    await userEvent.click(await screen.findByRole('option', { name: 'Prefer IPv6' }));

    await waitFor(() => {
      const staged = ConfigDocumentStore.getState().draft ?? '';
      expect(staged).toContain(NOTE);
      expect(parse(staged)).toEqual({
        ...BASE_CONFIG,
        dns: {
          ...BASE_CONFIG.dns,
          strategy: 'prefer_ipv6',
          servers: [...SERVERS, CHAIN, { ...HOSTS, predefined: { [renamed]: ADDRESSES } }],
        },
      });
    });
  });

  it('an imported parallel chain remains readable while inventory can be extended', async () => {
    await page.viewport(1280, 800);
    const parallelChain = { ...CHAIN, strategy: 'parallel' };
    const config = { ...BASE_CONFIG, dns: { ...BASE_CONFIG.dns, servers: [...SERVERS, parallelChain, HOSTS] } };
    const initial = JSON.stringify(config, null, 2);
    ConfigDocumentStore.getState().load(initial, '"dns-etag"');
    renderWithQuery(<LiveDnsEdit initial={initial} />);

    await userEvent.click(await screen.findByText('Backup servers'));
    const chainRegion = await screen.findByRole('region', { name: 'chain' });
    expect(within(chainRegion).getByText(/parallel/)).toBeVisible();
    expect(
      within(chainRegion)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(parallelChain.servers);
    expect(within(chainRegion).queryByRole('button')).not.toBeInTheDocument();

    const addServer = screen.getByRole('button', { name: 'Add server' });
    await waitFor(() => {
      expect(addServer).toBeEnabled();
    });
    await userEvent.click(addServer);
    await userEvent.fill(screen.getByRole('textbox', { name: 'Server name' }), 'new-dns');
    await userEvent.fill(screen.getByRole('textbox', { name: 'DNS server address' }), '192.0.2.20');
    await userEvent.click(screen.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(parse(ConfigDocumentStore.getState().draft ?? '')).toEqual({
        ...config,
        dns: {
          ...config.dns,
          servers: [...config.dns.servers, { type: 'tcp', tag: 'new-dns', server: '192.0.2.20' }],
        },
      });
    });
  });
});
