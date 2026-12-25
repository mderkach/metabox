import { linkOptions } from '@tanstack/react-router';
import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { RULE_SET_LINKS } from '@test/ruleSetLinks';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentStore } from '@entities/Config';
import { CONFIG_FIXTURE } from '@entities/Config/__tests__/Config.fixture';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';
import { DATAPLANE_ENDPOINT } from '@entities/Dataplane';
import { DATAPLANE_FIXTURE } from '@entities/Dataplane/__tests__/Dataplane.fixture';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';
import { ConfigNodeAddDialogProvider } from '@features/Config/ConfigNodeAdd';

import type { SimpleRoutesLinks } from '../model/SimpleRoutes.links';
import { SimpleRoutesPage } from '../ui/SimpleRoutesPage';

const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const SERVER = 'simple-routes-server';
const LINK = `vless://${UUID}@server.example.invalid:443#${SERVER}`;

const LINKS: SimpleRoutesLinks = {
  self: '/config/simple',
  help: '/how-it-works',
  proxies: '/proxies',
  providers: linkOptions({ to: '/config/$section', params: { section: 'providers' } }),
  raw: () => linkOptions({ to: '/config/raw' }),
  rule: (rule) => linkOptions({ to: '/config', search: { rule } }),
  diagnostics: (search) => linkOptions({ to: '/diagnostics', search }),
};

function serveSimpleStand(config: unknown) {
  const text = JSON.stringify(config, null, 2);
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text, { headers: { ETag: '"simple-etag"' } })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE)),
    http.get(DATAPLANE_ENDPOINT.dataplane(), () => HttpResponse.json(DATAPLANE_FIXTURE)),
    ...createDeviceHandlers(),
    ...ruleSetHandlers
  );
}

function renderSimple(outbound?: string) {
  return renderWithRouter(
    () => (
      <ConfigNodeAddDialogProvider>
        <SimpleRoutesPage
          links={LINKS}
          outbound={outbound}
          referenceLink={RULE_SET_LINKS.reference}
          onOutboundChange={vi.fn<(next?: string) => void>()}
        />
      </ConfigNodeAddDialogProvider>
    ),
    { path: '/config/simple', initialEntry: '/config/simple' }
  );
}

describe('SimpleRoutesPage popovers, starter triggers and Check route links', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('ru');
  });

  it('DNS help popover and How routes work disclosure preserve the draft and surrounding layout', async () => {
    await page.viewport(1280, 800);
    serveSimpleStand(CONFIG_FIXTURE);
    renderSimple('direct');

    const outbounds = await screen.findByRole('region', { name: 'Outbounds' });
    const addFromOutbounds = within(outbounds).getByRole('button', { name: 'Server or subscription' });
    await userEvent.click(addFromOutbounds);

    const dialog = await screen.findByRole('dialog', { name: 'Add a server or subscription' });
    await userEvent.fill(within(dialog).getByLabelText('Paste a link'), LINK);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to draft' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add a server or subscription' })).not.toBeInTheDocument();
    });
    expect(addFromOutbounds).toHaveFocus();
    expect(ConfigDocumentStore.getState().draft).not.toBeNull();

    const dns = screen.getByRole('region', { name: 'DNS' });
    const dnsHelpTrigger = within(dns).getByRole('button', { name: 'Help about DNS' });
    dnsHelpTrigger.scrollIntoView({ block: 'nearest' });
    const outboundsTopBefore = Math.round(outbounds.getBoundingClientRect().y);

    dnsHelpTrigger.focus();
    await userEvent.keyboard('{Enter}');
    const dnsHelpPopup = await screen.findByRole('dialog', { name: 'Help about DNS' });
    expect(dnsHelpPopup).toHaveAccessibleDescription('A DNS resolver translates a site name into an IP address.');
    expect(Math.round(outbounds.getBoundingClientRect().y)).toBe(outboundsTopBefore);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Help about DNS' })).not.toBeInTheDocument();
    });
    expect(dnsHelpTrigger).toHaveFocus();

    const routeHelpToggle = screen.getByText('How routes work');
    routeHelpToggle.scrollIntoView({ block: 'nearest' });
    const interception = screen.getByRole('region', { name: 'Interception' });
    const interceptionBefore = Math.round(interception.getBoundingClientRect().y);
    await userEvent.click(routeHelpToggle);

    const examplesLink = await screen.findByRole('link', {
      name: 'See how outbounds, servers and groups work in real connections',
    });
    expect(examplesLink).toHaveAttribute('href', '/how-it-works');
    expect(Math.round(interception.getBoundingClientRect().y)).toBeGreaterThan(interceptionBefore);

    await userEvent.click(routeHelpToggle);
    await waitFor(() => {
      expect(examplesLink).not.toBeVisible();
    });
    expect(within(outbounds).getByText(SERVER)).toBeVisible();
    expect(ConfigDocumentStore.getState().draft).not.toBeNull();
  });

  it('the empty Simple view opens the same focused server dialog from both actions, links HTTP subscriptions to providers, and shifts focus after staging', async () => {
    await page.viewport(375, 812);
    serveSimpleStand({});
    renderSimple();

    const starter = await screen.findByRole('region', { name: 'First steps' });
    const outbounds = screen.getByRole('region', { name: 'Outbounds' });
    const dns = screen.getByRole('region', { name: 'DNS' });
    const interception = screen.getByRole('region', { name: 'Interception' });
    const rules = screen.getByRole('region', { name: 'Rules' });

    expect(
      await within(interception).findByText('Interception is configured for listed devices and subnets.')
    ).toBeVisible();
    await userEvent.click(within(interception).getByText('Interception settings'));
    expect(within(interception).getByText(/No inbounds in the config/)).toBeVisible();
    await userEvent.click(within(dns).getByText('DNS settings'));
    expect(within(dns).getByText(/No default resolver specified in the config/)).toBeVisible();
    expect(within(dns).getByText(/No resolvers in the config/)).toBeVisible();
    expect(within(outbounds).getByText('No outbounds in the config')).toBeVisible();
    expect(within(rules).getByText('Choose a service to set up its route.')).toBeVisible();
    expect(within(rules).getByRole('button', { name: 'Find another…' })).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    const addFromStarter = within(starter).getByRole('button', { name: 'Server or subscription' });
    const addFromOutbounds = within(outbounds).getByRole('button', { name: 'Server or subscription' });

    for (const trigger of [addFromStarter, addFromOutbounds]) {
      await userEvent.click(trigger);
      const dialogElement = await screen.findByRole('dialog', { name: 'Add a server or subscription' });
      const linkInput = within(dialogElement).getByLabelText('Paste a link');
      await waitFor(() => {
        expect(linkInput).toHaveFocus();
      });
      expect(dialogElement.scrollWidth).toBeLessThanOrEqual(dialogElement.clientWidth);
      await userEvent.fill(linkInput, LINK);
      await userEvent.click(within(dialogElement).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Add a server or subscription' })).not.toBeInTheDocument();
      });
      expect(trigger).toHaveFocus();
      expect(ConfigDocumentStore.getState().draft).toBeNull();
    }

    await userEvent.click(addFromStarter);
    const httpDialog = within(await screen.findByRole('dialog', { name: 'Add a server or subscription' }));
    await userEvent.fill(httpDialog.getByLabelText('Paste a link'), 'http://subscription.example.invalid/list');
    const providersLink = await httpDialog.findByRole('link', { name: 'Add subscription in Editor' });
    expect(providersLink).toHaveAttribute('href', '/config/providers');
    await userEvent.click(httpDialog.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(addFromStarter);
    const stageDialog = within(await screen.findByRole('dialog', { name: 'Add a server or subscription' }));
    await userEvent.fill(stageDialog.getByLabelText('Paste a link'), LINK);
    await userEvent.click(stageDialog.getByRole('button', { name: 'Add to draft' }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'First steps' })).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Add a server or subscription' })).not.toBeInTheDocument();
      expect(addFromOutbounds).toHaveFocus();
    });
    expect(within(outbounds).getByText(SERVER)).toBeVisible();
    expect(within(outbounds).getByRole('link', { name: 'Go to service suggestions' })).toBeVisible();
  });

  it('shows applied Check route links and draft-only Check route hint popovers without overflow at 375 px', async () => {
    await page.viewport(375, 812);
    serveSimpleStand(CONFIG_FIXTURE);
    renderSimple();

    const rules = await screen.findByRole('region', { name: 'Rules' });
    const googleCheckLink = await within(rules).findByRole('link', { name: 'Check route for google-ip' });
    expect(googleCheckLink).toHaveAttribute('href', expect.stringContaining('/diagnostics'));
    expect(within(googleCheckLink).getByText('Check route')).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

    const appliedText = ConfigDocumentStore.getState().applied ?? '';
    const modifiedDraft = appliedText.replace(
      '"rule_set": [\n          "google-ip"\n        ],\n        "outbound": "alt-fallback"',
      '"rule_set": [\n          "google-ip"\n        ],\n        "outbound": "direct"'
    );
    ConfigDocumentStore.getState().replace(modifiedDraft);

    const draftButton = await within(rules).findByRole('button', {
      name: 'Check route unavailable for google-ip: rule is not applied yet',
    });
    expect(within(rules).getByRole('link', { name: 'Check route for gemini' })).toBeVisible();

    await userEvent.click(draftButton);
    expect(await screen.findByText('This rule has unapplied draft changes. Apply them before checking.')).toBeVisible();
  });
});
