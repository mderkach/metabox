import { renderWithQuery } from '@test/renderWithQuery';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_SECTION, ConfigDocumentStore } from '@entities/Config';
import { parseJsonc } from '@shared/lib/jsonc';
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@shared/ui';

import { ConfigNodeAddLink } from '../ui/ConfigNodeAddLink';

const UUID = '01234567-89ab-4cde-8123-456789abcdef';
const SERVER_TAG = 'simple-routes-server';
const SERVER_LINK = `vless://${UUID}@server.example.invalid:443#${SERVER_TAG}`;
const SUBSCRIPTION_HOST = 'subscription.example.invalid';
const SUBSCRIPTION_TOKEN = 'fake-subscription-token';
const SUBSCRIPTION_URL = `https://${SUBSCRIPTION_HOST}/list?token=${SUBSCRIPTION_TOKEN}`;
const EXISTING_SUB = 'existing-subscription';
const STAGED_SUB = 'new-subscription';
const RULE_SET_TAG = 'catalog';
const GROUP_TAG = 'proxy-group';
const USER_AGENT = 'ExampleClient/1.0';

function renderAddDialog(takenTags: readonly string[], onAdded = vi.fn<() => void>()) {
  return renderWithQuery(
    <Dialog open>
      <DialogContent showCloseButton={false} className='max-h-[calc(100dvh-2rem)] min-w-0 overflow-y-auto sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Add a server or subscription</DialogTitle>
          <DialogDescription className='sr-only'>Add a connection to the shared Routes draft.</DialogDescription>
        </DialogHeader>
        <ConfigNodeAddLink
          section={CONFIG_SECTION.Outbounds}
          takenTags={takenTags}
          onAdded={onAdded}
          cancel={<DialogClose render={<Button variant='ghost' />}>Cancel</DialogClose>}
          subscriptionFallback={<a href='/config/providers'>Add subscription in Editor</a>}
        />
      </DialogContent>
    </Dialog>
  );
}

async function pickSelectOption(trigger: HTMLElement, optionName: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name: optionName }));
}

function readParsedDraft(): unknown {
  const { value, failure } = parseJsonc(ConfigDocumentStore.getState().draft ?? '{}');
  expect(failure).toBeNull();
  return value;
}

describe('ConfigNodeAddLink subscription and server link dialog interactions', () => {
  beforeEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('en');
  });

  afterEach(async () => {
    ConfigDocumentStore.getState().reset();
    await i18next.changeLanguage('ru');
  });

  it('stages a second subscription at the same URL, rejects applied and staged tag conflicts, and fits a 375 px dialog', async () => {
    await page.viewport(375, 812);
    const originalSubscription = {
      type: 'remote',
      tag: EXISTING_SUB,
      url: SUBSCRIPTION_URL,
      user_agent: USER_AGENT,
      update_interval: '15m',
    };
    const populated = {
      providers: [originalSubscription],
      outbounds: [{ type: 'selector', tag: GROUP_TAG, providers: [EXISTING_SUB] }],
      route: {
        rule_set: [
          { type: 'remote', tag: RULE_SET_TAG, format: 'binary', url: 'https://rules.example.invalid/catalog.srs' },
        ],
      },
    };
    ConfigDocumentStore.getState().load(JSON.stringify(populated, null, 2), '"etag-1"');

    const onAdded = vi.fn<() => void>();
    const { unmount } = renderAddDialog([EXISTING_SUB, GROUP_TAG, RULE_SET_TAG], onAdded);

    const dialogElement = await screen.findByRole('dialog', { name: 'Add a server or subscription' });
    const dialog = within(dialogElement);
    const linkInput = dialog.getByLabelText('Paste a link');
    await userEvent.fill(linkInput, SUBSCRIPTION_URL);

    expect(
      await dialog.findByText(
        'This subscription link has not been checked. The router will fetch it when you apply the draft.'
      )
    ).toBeVisible();
    expect(dialog.queryByText(new RegExp(SUBSCRIPTION_TOKEN))).not.toBeInTheDocument();
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    const submit = dialog.getByRole('button', { name: 'Add to draft' });
    await waitFor(() => {
      const inputBox = linkInput.getBoundingClientRect();
      const cancelBox = cancel.getBoundingClientRect();
      const submitBox = submit.getBoundingClientRect();
      expect(Math.abs(cancelBox.width - inputBox.width)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(submitBox.width - inputBox.width)).toBeLessThanOrEqual(1.5);
      expect(submitBox.y).toBeGreaterThan(cancelBox.y + cancelBox.height);
    });
    expect(dialogElement.scrollWidth).toBeLessThanOrEqual(dialogElement.clientWidth);

    const tagInput = dialog.getByRole('textbox', { name: 'Subscription name' });
    const groupSelect = dialog.getByRole('combobox', { name: 'Group' });
    const agentSelect = dialog.getByRole('combobox', { name: 'User-Agent' });

    await userEvent.fill(tagInput, RULE_SET_TAG);
    await pickSelectOption(groupSelect, GROUP_TAG);
    await userEvent.click(dialog.getByRole('radio', { name: 'Custom' }));
    const intervalAmount = dialog.getByRole('spinbutton', { name: 'Amount' });
    await userEvent.fill(intervalAmount, '2');
    await pickSelectOption(dialog.getByRole('combobox', { name: 'Unit' }), 'Days');
    await pickSelectOption(agentSelect, 'Chrome');
    const agentValue = dialog.getByRole('textbox', { name: 'User-Agent header' });
    expect(agentValue.getAttribute('value') ?? '').toMatch(/Chrome\//);
    await userEvent.fill(agentValue, USER_AGENT);

    const helpButton = dialog.getByRole('button', { name: 'About User-Agent' });
    helpButton.scrollIntoView({ block: 'nearest' });
    const agentRectBefore = agentSelect.getBoundingClientRect().y;
    helpButton.focus();
    await userEvent.keyboard('{Enter}');
    expect(
      await screen.findByText(/The core sends this HTTP header when the router fetches the subscription/)
    ).toBeVisible();
    expect(Math.round(agentSelect.getBoundingClientRect().y)).toBe(Math.round(agentRectBefore));

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(
        screen.queryByText(/The core sends this HTTP header when the router fetches the subscription/)
      ).not.toBeInTheDocument();
    });
    expect(dialogElement).toBeVisible();
    expect(helpButton).toHaveFocus();

    await userEvent.click(submit);
    expect(
      await dialog.findByText('This name is already used by a subscription, rule set, or endpoint.')
    ).toBeVisible();
    expect(tagInput).toHaveAttribute('aria-invalid', 'true');
    expect(linkInput).toHaveValue(SUBSCRIPTION_URL);
    expect(within(groupSelect).getByText(GROUP_TAG)).toBeVisible();
    expect(intervalAmount).toHaveValue(2);
    expect(agentValue).toHaveValue(USER_AGENT);
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    await userEvent.fill(tagInput, STAGED_SUB);
    await userEvent.click(submit);
    expect(onAdded).toHaveBeenCalledOnce();
    expect(readParsedDraft()).toEqual({
      providers: [originalSubscription, { ...originalSubscription, tag: STAGED_SUB, update_interval: '2d' }],
      outbounds: [{ type: 'selector', tag: GROUP_TAG, providers: [EXISTING_SUB, STAGED_SUB] }],
      route: populated.route,
    });

    unmount();

    renderAddDialog([EXISTING_SUB, GROUP_TAG, RULE_SET_TAG, STAGED_SUB]);
    const reopened = within(await screen.findByRole('dialog', { name: 'Add a server or subscription' }));
    await userEvent.fill(reopened.getByLabelText('Paste a link'), SUBSCRIPTION_URL);
    await userEvent.fill(reopened.getByRole('textbox', { name: 'Subscription name' }), STAGED_SUB);
    await userEvent.click(reopened.getByRole('button', { name: 'Add to draft' }));
    expect(
      await reopened.findByText('This name is already used by a subscription, rule set, or endpoint.')
    ).toBeVisible();
  });

  it('rejects applied and staged server duplicates, previews omitted parameters without secrets, and creates a new group', async () => {
    await page.viewport(375, 812);
    const appliedServer = {
      type: 'vless',
      tag: 'existing-server',
      server: 'server.example.invalid',
      server_port: 443,
      uuid: UUID,
    };
    const existingGroup = 'manual-proxies';
    ConfigDocumentStore.getState().load(
      JSON.stringify(
        {
          outbounds: [
            appliedServer,
            { type: 'selector', tag: existingGroup, outbounds: [appliedServer.tag] },
            { type: 'direct', tag: 'direct' },
          ],
        },
        null,
        2
      ),
      '"etag-2"'
    );

    const onAdded = vi.fn<() => void>();
    const { unmount } = renderAddDialog([appliedServer.tag, existingGroup, 'direct'], onAdded);

    const dialogElement = await screen.findByRole('dialog', { name: 'Add a server or subscription' });
    const dialog = within(dialogElement);
    const linkInput = dialog.getByLabelText('Paste a link');
    const submit = () => dialog.getByRole('button', { name: 'Add to draft' });

    await userEvent.fill(linkInput, SERVER_LINK.replace('#', '?spx=private-omitted-value#'));
    expect(
      await dialog.findByText(
        'A server with these settings is already in the configuration or draft. Paste a different link or cancel.'
      )
    ).toBeVisible();
    expect(dialog.queryByText('These parameters will be skipped when you add the server: spx')).not.toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(dialog.queryByText(new RegExp(UUID))).not.toBeInTheDocument();
    expect(ConfigDocumentStore.getState().draft).toBeNull();

    const differentPortLink = SERVER_LINK.replace(':443#', ':8443?spx=private-omitted-value#');
    await userEvent.fill(linkInput, differentPortLink);
    expect(await dialog.findByText('server.example.invalid:8443')).toBeVisible();
    expect(dialog.getByText('These parameters will be skipped when you add the server: spx')).toBeVisible();
    expect(dialog.queryByText(/private-omitted-value|01234567-89ab/)).not.toBeInTheDocument();

    const groupSelect = dialog.getByRole('combobox', { name: 'Group' });
    expect(groupSelect).toHaveAccessibleDescription(
      'Optional. A group combines servers. Configure routing rules for it separately.'
    );
    await userEvent.click(groupSelect);
    expect(await screen.findByRole('option', { name: existingGroup })).toBeVisible();
    expect(screen.queryByRole('option', { name: 'direct' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Create a manual-choice group' }));

    const newGroupName = await dialog.findByRole('textbox', { name: 'Group name' });
    await userEvent.fill(newGroupName, 'created-group');
    expect(dialogElement.scrollWidth).toBeLessThanOrEqual(dialogElement.clientWidth);

    await userEvent.click(submit());
    expect(onAdded).toHaveBeenCalledOnce();
    expect(readParsedDraft()).toEqual({
      outbounds: [
        appliedServer,
        { type: 'selector', tag: existingGroup, outbounds: [appliedServer.tag] },
        { type: 'direct', tag: 'direct' },
        {
          type: 'vless',
          tag: SERVER_TAG,
          server: 'server.example.invalid',
          server_port: 8443,
          uuid: UUID,
        },
        { type: 'selector', tag: 'created-group', outbounds: [SERVER_TAG] },
      ],
    });

    unmount();

    renderAddDialog([appliedServer.tag, existingGroup, 'direct', SERVER_TAG, 'created-group']);
    const reopened = within(await screen.findByRole('dialog', { name: 'Add a server or subscription' }));
    await userEvent.fill(
      reopened.getByLabelText('Paste a link'),
      differentPortLink.replace(SERVER_TAG, 'renamed-server')
    );
    expect(
      await reopened.findByText(
        'A server with these settings is already in the configuration or draft. Paste a different link or cancel.'
      )
    ).toBeVisible();
    expect(reopened.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
  });
});
