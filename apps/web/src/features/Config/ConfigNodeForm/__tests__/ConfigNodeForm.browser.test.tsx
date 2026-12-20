import { render, screen, waitFor, within } from '@testing-library/react';
import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { ConfigDocumentState, findValue, NODE_REGISTRY, useConfigCurrent, type NodeRegistry } from '@entities/Config';
import { isRecord } from '@shared/lib/isRecord';

import { ConfigNodeForm } from '../ui/ConfigNodeForm';
import DEPRECATED_FIXTURE from './deprecated-fields.json';

const TEXT = `{
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    {
      "type": "vmess",
      "tag": "hk-01",
      "server": "a.example",
      "server_port": 443,
      "domain_strategy": "ipv4_only",
    },
  ],
}`;

const VMESS: JSONPath = ['outbounds', 1];

/** The node is read from the store as on the screen: the form sees every text edit. */
function NodeFromStore({ registry, path }: { registry: NodeRegistry; path: JSONPath }) {
  const text = useConfigCurrent();
  const node = useMemo(() => (text === null ? undefined : findValue(text, path)), [text, path]);

  return isRecord(node) ? <ConfigNodeForm registry={registry} path={path} node={node} /> : null;
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

async function pick(trigger: HTMLElement, name: string): Promise<void> {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name }));
}

describe('node form picked with the mouse', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('an enum value is chosen from the schema, the empty item clears the key', async () => {
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={VMESS} />);
    await pick(screen.getByRole('combobox', { name: 'Domain strategy' }), 'prefer_ipv4');

    await waitFor(() => {
      expect(findValue(draft(), [...VMESS, 'domain_strategy'])).toBe('prefer_ipv4');
    });

    await pick(screen.getByRole('combobox', { name: 'Domain strategy' }), 'не задано');

    await waitFor(() => {
      expect(findValue(draft(), VMESS)).not.toHaveProperty('domain_strategy');
    });
  });

  it('keyboard activation of a replacement action hands focus to the unset control instead of returning to the help trigger', async () => {
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={VMESS} />);

    const helpTrigger = screen.getByRole('button', { name: 'Справка о поле «Domain strategy»' });
    helpTrigger.focus();
    await userEvent.keyboard('{Enter}');

    const action = await screen.findByRole('button', { name: 'Перейти к полю «Domain resolver»' });
    action.focus();
    await userEvent.keyboard('{Enter}');

    const replacementControl = await screen.findByRole('textbox', { name: 'Domain resolver' });

    await waitFor(() => {
      expect(replacementControl).toHaveFocus();
    });
    expect(helpTrigger).not.toHaveFocus();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('long legacy help stays inside a 375 px viewport with the key, replacement action, and keyboard focus return', async () => {
    await page.viewport(375, 812);
    ConfigDocumentState.getState().load(JSON.stringify(DEPRECATED_FIXTURE, null, 2));

    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={['outbounds', 0]} />);

    expect(screen.queryByText('recv_window_conn')).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: /Справка.*Окно приёма/ });
    button.focus();
    await userEvent.keyboard(' ');

    const help = await screen.findByRole('dialog', { name: /Окно приёма/ });
    expect(within(help).getByText('Ключ в JSON')).toBeVisible();
    expect(within(help).getByText('recv_window_conn')).toBeVisible();
    expect(within(help).getByText('stream_receive_window')).toBeVisible();
    expect(within(help).getByRole('button', { name: 'Перейти к полю «Stream receive window»' })).toBeVisible();

    const box = help.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(375);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Окно приёма/ })).not.toBeInTheDocument();
    });
    expect(button).toHaveFocus();
  });

  it('configured legacy fields survive Form edits, and replacement toggle stays separate from legacy removal while preserving comments', async () => {
    await page.viewport(1440, 900);
    const commentedLegacy = `{
  "outbounds": [
    {
      "type": "hysteria",
      "tag": "legacy-hysteria",
      "server": "192.0.2.10",
      "server_port": 443,
      "recv_window_conn": 0,
      "disable_mtu_discovery": false,
      // keep neighbour comment
      "up_mbps": 20,
      "down_mbps": 50,
      "auth_str": "example",
      "tls": { "enabled": true, "server_name": "hysteria.example" }
    }
  ]
}`;
    ConfigDocumentState.getState().load(commentedLegacy);
    render(<NodeFromStore registry={NODE_REGISTRY.Outbound} path={['outbounds', 0]} />);

    expect(screen.getAllByText('Устарело')).toHaveLength(2);
    const port = screen.getByRole('spinbutton', { name: 'Порт' });
    await userEvent.fill(port, '8443');
    await userEvent.tab();

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 0, 'server_port'])).toBe(8443);
    });
    expect(findValue(draft(), ['outbounds', 0, 'recv_window_conn'])).toBe(0);
    expect(findValue(draft(), ['outbounds', 0, 'disable_mtu_discovery'])).toBe(false);

    const helpTrigger = screen.getByRole('button', { name: /Справка.*Отключить определение MTU/ });
    helpTrigger.focus();
    await userEvent.keyboard('{Enter}');
    const help = await screen.findByRole('dialog', { name: /Отключить определение MTU/ });
    expect(within(help).getByText('disable_path_mtu_discovery')).toBeVisible();
    await userEvent.click(within(help).getByRole('button', { name: /Перейти к полю «Disable path mtu discovery»/ }));

    const replacementSwitch = await screen.findByRole('switch', { name: 'Disable path mtu discovery' });
    await waitFor(() => {
      expect(replacementSwitch).toHaveFocus();
    });
    await userEvent.click(replacementSwitch);

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 0, 'disable_path_mtu_discovery'])).toBe(true);
    });
    expect(findValue(draft(), ['outbounds', 0, 'disable_mtu_discovery'])).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: /Удалить «Отключить определение MTU»/ }));
    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 0])).not.toHaveProperty('disable_mtu_discovery');
    });
    expect(findValue(draft(), ['outbounds', 0, 'disable_path_mtu_discovery'])).toBe(true);
    expect(draft()).toContain('// keep neighbour comment');
  });
});
