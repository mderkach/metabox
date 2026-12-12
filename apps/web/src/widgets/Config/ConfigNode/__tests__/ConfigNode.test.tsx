import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConfigDocumentState, CONFIG_SECTION, findValue } from '@entities/Config';

import { ConfigNode } from '../ui/ConfigNode';

const VLESS = { type: 'vless', tag: 'hk-01', server: 'a.example' };

function LiveOutboundNode() {
  const draft = ConfigDocumentState.use.draft();
  const applied = ConfigDocumentState.use.applied();
  const node = findValue(draft ?? applied ?? '', ['outbounds', 0]) ?? VLESS;

  return <ConfigNode section={CONFIG_SECTION.Outbounds} node={node} name='hk-01' />;
}

describe('section node', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [VLESS] }, null, 2));
  });

  it('a recognized node opens with a schema form', () => {
    render(<ConfigNode section={CONFIG_SECTION.Outbounds} node={VLESS} name='hk-01' />);

    expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('a.example');
    expect(screen.queryByText('только текстом')).not.toBeInTheDocument();
  });

  it('what was typed in the form survives a switch to JSON and back', async () => {
    const user = userEvent.setup();

    render(<ConfigNode section={CONFIG_SECTION.Outbounds} node={VLESS} name='hk-01' />);

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.type(server, 'b.example');
    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    expect(screen.getByRole('textbox', { name: 'Запись hk-01 текстом' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Адрес сервера' })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: 'Форма' }));

    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('b.example');
  });

  it('syncs Form and JSON over the draft node without clearing unrelated fields', async () => {
    const user = userEvent.setup();

    render(<LiveOutboundNode />);

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.type(server, 'b.example');

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
        ...VLESS,
        server: 'b.example',
      });
    });

    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Запись hk-01 текстом' });

    expect(jsonInput).toHaveValue(JSON.stringify({ ...VLESS, server: 'b.example' }, null, 2));

    await user.clear(jsonInput);
    await user.type(jsonInput, JSON.stringify({ ...VLESS, server: 'c.example' }).replaceAll('{', '{{'));

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
        ...VLESS,
        server: 'c.example',
      });
    });

    await user.click(screen.getByRole('tab', { name: 'Форма' }));

    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('c.example');
  });

  it('clears a server removed in JSON and saves only the new address typed in the form', async () => {
    const user = userEvent.setup();
    const withoutServer = { type: VLESS.type, tag: VLESS.tag };

    render(<LiveOutboundNode />);

    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue(VLESS.server);
    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Запись hk-01 текстом' });

    await user.clear(jsonInput);
    await user.type(jsonInput, JSON.stringify(withoutServer).replaceAll('{', '{{'));

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual(withoutServer);
    });

    await user.click(screen.getByRole('tab', { name: 'Форма' }));

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    expect(server).toHaveValue('');
    await user.type(server, 'new.example');
    await user.tab();

    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
      ...withoutServer,
      server: 'new.example',
    });
  });

  it('keeps an unfinished port edit when JSON removes the TLS group', async () => {
    const user = userEvent.setup();
    const initial = { ...VLESS, server_port: 443, tls: { enabled: true, server_name: 'tls.example' } };
    const withoutTls = { ...VLESS, server_port: initial.server_port };

    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [initial] }));
    render(<LiveOutboundNode />);

    const port = screen.getByRole('spinbutton', { name: 'Порт' });
    const serverName = screen.getByRole('textbox', { name: 'Имя сервера' });

    expect(serverName).toHaveValue(initial.tls.server_name);
    await user.clear(port);
    await user.type(port, '99999');
    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Запись hk-01 текстом' });

    await user.clear(jsonInput);
    await user.type(jsonInput, JSON.stringify(withoutTls).replaceAll('{', '{{'));

    await waitFor(() => {
      expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual(withoutTls);
    });

    await user.click(screen.getByRole('tab', { name: 'Форма' }));
    expect(port).toHaveValue(99999);
    expect(serverName).toHaveValue('');

    await user.clear(port);
    await user.type(port, '8443');
    await user.tab();

    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
      ...withoutTls,
      server_port: 8443,
    });
  });

  it('writes the first address for a node opened without a server', async () => {
    const user = userEvent.setup();
    const withoutServer = { type: VLESS.type, tag: VLESS.tag };

    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [withoutServer] }));
    render(<LiveOutboundNode />);

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    expect(server).toHaveValue('');
    await user.type(server, 'first.example');
    await user.tab();

    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
      ...withoutServer,
      server: 'first.example',
    });
  });

  it('preserves invalid JSON input and its validation association across tab switches', async () => {
    const user = userEvent.setup();

    render(<LiveOutboundNode />);

    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Запись hk-01 текстом' });

    await user.clear(jsonInput);
    await user.type(jsonInput, '{{ "type": "vless", ');

    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    expect(jsonInput).toHaveAccessibleDescription(/В черновик не записано/);

    await user.click(screen.getByRole('tab', { name: 'Форма' }));

    expect(screen.getByRole('textbox', { name: 'Запись hk-01 текстом', hidden: true })).toHaveValue(
      '{ "type": "••••••", '
    );

    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    expect(jsonInput).toHaveAttribute('readonly');
    expect(jsonInput).toHaveValue('{ "type": "••••••", ');
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    expect(jsonInput).toHaveAccessibleDescription(/В черновик не записано/);

    await user.click(screen.getByRole('button', { name: 'Показать секреты' }));

    expect(jsonInput).not.toHaveAttribute('readonly');
    expect(jsonInput).toHaveValue('{ "type": "vless", ');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('switches Form and JSON with arrow keys while keeping form state intact', async () => {
    const user = userEvent.setup();

    render(<LiveOutboundNode />);

    const server = screen.getByRole('textbox', { name: 'Адрес сервера' });

    await user.clear(server);
    await user.type(server, 'kbd.example');

    const formTab = screen.getByRole('tab', { name: 'Форма' });
    const jsonTab = screen.getByRole('tab', { name: 'JSON' });

    await user.click(formTab);
    await user.keyboard('{ArrowRight}');
    expect(jsonTab).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(jsonTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Запись hk-01 текстом' })).toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(formTab).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(formTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Адрес сервера' })).toHaveValue('kbd.example');
  });

  it('a type changed as text gets a new form: fields typed under the old type do not go into the node', async () => {
    const user = userEvent.setup();
    const direct = { type: 'direct', tag: 'hk-01' };
    const { rerender } = render(<ConfigNode section={CONFIG_SECTION.Outbounds} node={VLESS} name='hk-01' />);

    await user.type(screen.getByRole('spinbutton', { name: 'Порт' }), '99999');

    act(() => {
      ConfigDocumentState.getState().replace(JSON.stringify({ outbounds: [direct] }, null, 2));
    });
    rerender(<ConfigNode section={CONFIG_SECTION.Outbounds} node={direct} name='hk-01' />);

    expect(screen.queryByRole('spinbutton', { name: 'Порт' })).not.toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Имя' }), '-b');

    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['outbounds', 0])).toEqual({
      type: 'direct',
      tag: 'hk-01-b',
    });
  });

  it('a node with a field the schema does not know is marked and opened as text, the form is disabled', () => {
    const node = { ...VLESS, vendor_option: true };

    render(<ConfigNode section={CONFIG_SECTION.Outbounds} node={node} name='hk-01' />);

    expect(screen.getByText('только текстом')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Запись hk-01 текстом' })).toHaveValue(JSON.stringify(node, null, 2));
  });

  it('the api service opens with the form of its override', () => {
    const node = { type: 'api', tag: 'api', listen: '127.0.0.1', listen_port: 9091 };

    render(<ConfigNode section={CONFIG_SECTION.Services} node={node} name='api' />);

    expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Порт прослушивания' })).toHaveValue(9091);
  });

  it('the experimental section opens with a form that hides the clash_api secret', async () => {
    const user = userEvent.setup();
    const node = { clash_api: { external_controller: '127.0.0.1:9090', secret: 's3cr3t' } };

    render(<ConfigNode section={CONFIG_SECTION.Experimental} node={node} name='experimental' />);

    expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('textbox', { name: 'Запись experimental текстом' })).not.toBeInTheDocument();

    const secret = screen.getByLabelText('Секрет');

    expect(secret).toHaveAttribute('type', 'password');
    expect(secret).toHaveValue('s3cr3t');

    await user.click(screen.getByRole('button', { name: 'Показать Секрет' }));

    expect(secret).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    const rawBox = screen.getByRole('textbox', { name: 'Запись experimental текстом' });
    expect(rawBox).toHaveAttribute('readonly');
    expect(rawBox).toHaveValue(
      JSON.stringify({ clash_api: { external_controller: '127.0.0.1:9090', secret: '••••••' } }, null, 2)
    );

    await user.click(screen.getByRole('button', { name: 'Показать секреты' }));
    expect(rawBox).toHaveValue(JSON.stringify(node, null, 2));

    await user.click(screen.getByRole('tab', { name: 'Форма' }));
    expect(screen.getByLabelText('Секрет')).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(rawBox).toHaveAttribute('readonly');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('blocks writing a pasted mask placeholder into the draft when editing revealed JSON', async () => {
    const user = userEvent.setup();
    const node = { type: 'vless', tag: 'hk-01', server: 'edge.example', server_port: 443, uuid: 'real-uuid' };

    ConfigDocumentState.getState().load(JSON.stringify({ outbounds: [node] }, null, 2));
    render(<ConfigNode section={CONFIG_SECTION.Outbounds} node={node} name='hk-01' />);

    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const rawBox = screen.getByRole('textbox', { name: 'Запись hk-01 текстом' });
    expect(rawBox).toHaveAttribute('readonly');
    expect(rawBox).toHaveValue(JSON.stringify({ ...node, uuid: '••••••' }, null, 2));

    await user.click(screen.getByRole('button', { name: 'Показать секреты' }));
    expect(rawBox).not.toHaveAttribute('readonly');

    await user.clear(rawBox);
    await user.paste(JSON.stringify({ ...node, uuid: '••••••' }, null, 2));

    expect(rawBox).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/маска •••••• не может заменить значение/)).toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('an experimental section with a key the schema does not know opens as text', () => {
    const node = { vendor_api: { enabled: true } };

    render(<ConfigNode section={CONFIG_SECTION.Experimental} node={node} name='experimental' />);

    expect(screen.getByText('только текстом')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('textbox', { name: 'Запись experimental текстом' })).toBeInTheDocument();
  });

  it('any other service is edited only as text: services have no auto forms', () => {
    render(
      <ConfigNode
        section={CONFIG_SECTION.Services}

        node={{ type: 'resolved', tag: 'resolved' }}
        name='resolved'
      />
    );

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Запись resolved текстом' })).toBeInTheDocument();
  });

  it.each([
    [CONFIG_SECTION.Log, { level: 'info' }],
    [CONFIG_SECTION.DnsRules, { domain: ['a.example'], server: 'local' }],
  ])('section %s without a registry is edited only as text', (section, node) => {
    render(<ConfigNode section={section} node={node} name={section} />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('только текстом')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: `Запись ${section} текстом` })).toBeInTheDocument();
  });
});
