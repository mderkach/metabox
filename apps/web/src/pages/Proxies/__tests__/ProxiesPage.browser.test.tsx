import { useSearch } from '@tanstack/react-router';
import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { configHandlers } from '@entities/Config/__tests__/Config.handlers';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { PROXY_ENDPOINT } from '@entities/Proxy';
import { proxyHandlers } from '@entities/Proxy/__tests__/Proxy.handlers';
import { ConfigApplyBar, type ConfigChangeLinkProps } from '@features/Config/ConfigApply';

import type { ProxiesLinks } from '../model/Proxies.links';
import { ProxiesPage } from '../ui/ProxiesPage';

function TestChangeLink({ onNavigate, children }: ConfigChangeLinkProps) {
  return (
    <a href='#change' onClick={onNavigate}>
      {children}
    </a>
  );
}

const TAG = 'reality-check';
const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const PUBLIC_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const REALITY_OUTBOUND = {
  type: 'vless',
  tag: TAG,
  server: 'proxy.example',
  server_port: 443,
  uuid: UUID,
  tls: {
    enabled: true,
    server_name: 'example.com',
    utls: { enabled: true, fingerprint: 'chrome' },
    reality: { enabled: true, public_key: PUBLIC_KEY },
  },
};

const LINKS: ProxiesLinks = {
  rules: (outbound) => ({ to: '/', search: { outbound } }),
  finalRoute: () => ({ to: '/' }),
  proxy: (highlight) => ({ to: '/', search: { highlight } }),
  ruleSet: (set) => ({ to: '/', search: { set } }),
  section: (section, node) => ({ to: '/', search: { section, ...(node === undefined ? {} : { node }) } }),
};

function serveProxiesStand() {
  worker.use(
    ...proxyHandlers,
    ...configHandlers,
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

describe('ProxiesPage inventory layout and REALITY recovery lifecycle', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('ru');
  });

  it('shows selection behavior, hides conversion actions on auto groups, and links server sources to groups and rules', async () => {
    await page.viewport(1280, 800);
    serveProxiesStand();

    function ProxiesWithSearch() {
      const search = useSearch({ strict: false });
      const highlight = typeof search.highlight === 'string' ? search.highlight : undefined;
      return <ProxiesPage links={LINKS} highlightedTag={highlight} />;
    }

    renderWithRouter(() => <ProxiesWithSearch />, {
      validateSearch: (raw) => ({
        highlight: typeof raw.highlight === 'string' ? raw.highlight : undefined,
        outbound: typeof raw.outbound === 'string' ? raw.outbound : undefined,
      }),
    });

    const selectorGroup = await screen.findByRole('group', { name: 'us-fallback' });
    expect(within(selectorGroup).getByText('You pick the active member here.')).toBeVisible();
    expect(within(selectorGroup).getByRole('button', { name: /^proxy/ })).toBeEnabled();

    const urlTestGroup = screen.getByRole('group', { name: 'proxy' });
    expect(within(urlTestGroup).getByText('Core picks a reachable member by latency automatically.')).toBeVisible();
    expect(within(urlTestGroup).queryByRole('button', { name: /^sub-eu\/eu-xhttp/ })).not.toBeInTheDocument();

    const highlightParentLink = await within(urlTestGroup).findByRole('link', {
      name: 'group us-fallback — highlight group',
    });
    highlightParentLink.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'us-fallback' })).toHaveAttribute('aria-current', 'location');
    });

    const moreBtn = within(urlTestGroup).queryByRole('button', { name: /more/i });
    if (moreBtn !== null) {
      await userEvent.click(moreBtn);
    }
    const rulesLink = within(urlTestGroup).getByRole('link', { name: '15 rules — open rules for proxy' });
    expect(rulesLink).toHaveAttribute('href', expect.stringContaining('outbound=proxy'));

    await userEvent.click(screen.getByRole('tab', { name: /Sources & subscriptions/ }));
    expect(await screen.findByRole('heading', { name: 'Added manually in config' })).toBeVisible();
    expect(screen.getByText('node-a-vless-reality')).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Highlight server sub-eu/eu-reality' })[0]).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'us-fallback via proxy — highlight group' })[0]).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Highlight server sub-nl/nl-reality' })[0]).toBeVisible();
  });

  it.each([320, 1280])(
    'keeps proxies group details and source inventory inside the viewport at %i px',
    async (width) => {
      await page.viewport(width, 812);
      serveProxiesStand();

      renderWithRouter(() => <ProxiesPage links={LINKS} />);

      await screen.findByRole('group', { name: 'us-fallback' });
      await document.fonts.ready;
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);

      for (const groupName of ['us-fallback', 'proxy', 'us']) {
        const groupEl = screen.getByRole('group', { name: groupName });
        expect(groupEl.scrollWidth - groupEl.clientWidth).toBe(0);
      }

      await userEvent.click(screen.getByRole('tab', { name: /Sources & subscriptions/ }));
      expect((await screen.findAllByRole('link', { name: 'Highlight server sub-eu/eu-reality' }))[0]).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    }
  );

  it('applies and restores a REALITY setting after distinct retest failures', async () => {
    await page.viewport(375, 812);

    let active = JSON.stringify({ outbounds: [REALITY_OUTBOUND] });
    let submitted = active;
    let revision = 0;
    let checks = 0;
    let transaction: { id: string; phase: string; window: number; sha256: string } | null = null;
    const appliedPayloads: unknown[] = [];
    const hash = (version: number) => version.toString(16).padStart(64, '0');

    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(active, { headers: { etag: `"${hash(revision)}"` } })),
      http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
      http.get(DAEMON_ENDPOINT.status(), () =>
        HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          ...(transaction === null ? {} : { transaction, transaction_href: `/api/apply/${transaction.id}` }),
        })
      ),
      http.post('/api/apply', async ({ request }) => {
        submitted = await request.text();
        appliedPayloads.push(JSON.parse(submitted));
        transaction = {
          id: `reality-${String(revision + 1)}`,
          phase: 'awaiting_confirm',
          window: 60_000_000_000,
          sha256: hash(revision + 1),
        };
        return HttpResponse.json(transaction, { status: 202 });
      }),
      http.get('/api/apply/:id', () => HttpResponse.json(transaction)),
      http.post('/api/apply/:id/confirm', () => {
        if (transaction === null) return HttpResponse.json({ code: 'nothing_to_confirm' }, { status: 409 });
        active = submitted;
        revision += 1;
        transaction = { ...transaction, phase: 'confirmed', window: 0 };
        return HttpResponse.json(transaction);
      }),
      http.get(PROXY_ENDPOINT.proxies(), () =>
        HttpResponse.json({
          proxies: { [TAG]: { name: TAG, type: 'VLESS', udp: true, history: [] } },
        })
      ),
      http.get(PROXY_ENDPOINT.providers(), () => HttpResponse.json({ providers: {} })),
      http.get(PROXY_ENDPOINT.outbounds(), () => HttpResponse.json({})),
      http.get(PROXY_ENDPOINT.latency(), () => HttpResponse.json({ servers: [] })),
      http.get(PROXY_ENDPOINT.proxyDelay(TAG), () => {
        checks += 1;
        return checks === 2
          ? HttpResponse.json({ code: 'clash_api_disabled', message: 'Core unavailable' }, { status: 503 })
          : HttpResponse.json({ message: 'An error occurred in the delay test' }, { status: 503 });
      })
    );

    renderWithRouter(() => (
      <>
        <ProxiesPage links={LINKS} />
        <ConfigApplyBar ChangeLink={TestChangeLink} onSpaceChange={vi.fn<(height: number) => void>()} />
      </>
    ));

    const checkBtn = await screen.findByRole('button', { name: 'Test the config outbounds' });
    await userEvent.click(checkBtn);

    const diagnosis = await screen.findByRole('button', { name: `Diagnostics for ${TAG}` });
    expect(diagnosis).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(diagnosis);

    await userEvent.click(await screen.findByRole('button', { name: 'Enable hybrid key exchange in draft' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    const summary = await screen.findByRole('dialog', { name: 'What goes to the device' });
    await userEvent.click(within(summary).getByRole('button', { name: 'Apply' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Link is alive, keep it' }));
    expect(appliedPayloads[0]).toEqual({
      outbounds: [
        {
          ...REALITY_OUTBOUND,
          tls: {
            ...REALITY_OUTBOUND.tls,
            reality: { ...REALITY_OUTBOUND.tls.reality, support_x25519mlkem768: true },
          },
        },
      ],
    });
    expect(await screen.findByText('Setting applied. Test this server again.')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Test server again' }));
    expect(await screen.findByText('The test could not run. Try again when the core is available.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Restore previous setting in draft' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Test server again' }));
    expect(
      await screen.findByText('Server did not respond after the change. The cause is still unknown.')
    ).toBeVisible();
    const restoreBtn = screen.getByRole('button', { name: 'Restore previous setting in draft' });
    expect(restoreBtn).toBeVisible();

    const statusBadge = screen.getByText('No response');
    const gap = diagnosis.getBoundingClientRect().x - statusBadge.getBoundingClientRect().right;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(12);

    await userEvent.click(restoreBtn);
    await userEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    const restoreSummary = await screen.findByRole('dialog', { name: 'What goes to the device' });
    await userEvent.click(within(restoreSummary).getByRole('button', { name: 'Apply' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Link is alive, keep it' }));

    await waitFor(() => {
      expect(revision).toBe(2);
      expect(appliedPayloads[1]).toEqual({ outbounds: [REALITY_OUTBOUND] });
    });
  });
});
