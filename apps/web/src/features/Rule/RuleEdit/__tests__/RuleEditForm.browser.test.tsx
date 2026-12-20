import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { worker } from '@test/browserWorker';
import { renderWithQuery } from '@test/renderWithQuery';
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { ConfigDocumentState, findValue, readRuleNames } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { toRuleRowsFromNodes } from '@entities/Rule';

import { RuleEditForm } from '../ui/RuleEditForm';
import { CONFIG, DOCUMENT, draftRule, loadRule, RULE, RULE_SETS } from './RuleEditForm.fixture';

async function pick(trigger: HTMLElement, name: string): Promise<void> {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name }));
}

describe('rule edit form picked with the mouse', () => {
  beforeEach(() => {
    worker.use(...createDeviceHandlers());
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
  });

  it('an outbound change edits one line of the file, does not touch the rest of the rule', async () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const outbound = screen.getByRole('combobox', { name: 'Куда отправить' });

    await pick(outbound, 'direct');

    expect(within(outbound).getByText('direct')).toBeVisible();

    expect(findValue(ConfigDocumentState.getState().draft ?? '', ['route', 'rules', 0])).toEqual({
      rule_set: ['github'],
      outbound: 'direct',
    });
  });

  it('previews populated fields before cancelling or confirming a change from route to reject', async () => {
    const original = {
      rule_set: 'github',
      port: 443,
      outbound: 'proxy',
      override_port: 53,
      udp_disable_domain_unmapping: false,
    };
    const rule = loadRule(original);
    ConfigDocumentState.getState().edit(['log', 'level'], 'debug');
    const before = ConfigDocumentState.getState().draft;

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const action = screen.getByRole('combobox', { name: 'Что делать' });
    await pick(action, 'оборвать');

    const warning = await screen.findByRole('alert');
    expect(
      within(warning)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['Куда отправить', 'Порт назначения', 'IP в ответах UDP']);
    expect(within(action).getByText('направить через выход')).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBe(before);

    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(action).toHaveFocus();
    expect(within(action).getByText('направить через выход')).toBeVisible();
    expect(within(screen.getByRole('combobox', { name: 'Куда отправить' })).getByText('proxy')).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBe(before);

    await pick(action, 'оборвать');
    await userEvent.click(screen.getByRole('button', { name: 'Сменить действие' }));

    expect(screen.queryByRole('combobox', { name: 'Куда отправить' })).not.toBeInTheDocument();
    expect(draftRule()).toEqual({ rule_set: 'github', port: 443, action: 'reject' });
  });

  it('changes the action without a warning when no populated fields would be removed', async () => {
    const rule = loadRule({ rule_set: ['github'], action: 'sniff', sniffer: [] });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Что делать' }), 'оборвать');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(draftRule()).toEqual({ rule_set: ['github'], action: 'reject' });
  });

  it('removes the fields of the previous action: the schema branch of the new one does not have them', async () => {
    const rule = loadRule({
      rule_set: ['github'],
      action: 'reject',
      method: 'drop',
    });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Что делать' }), 'направить через выход');
    expect(within(await screen.findByRole('alert')).getByRole('listitem')).toHaveTextContent('Метод');
    await userEvent.click(screen.getByRole('button', { name: 'Сменить действие' }));
    await pick(screen.getByRole('combobox', { name: 'Куда отправить' }), 'proxy');

    expect(draftRule()).toEqual({
      rule_set: ['github'],
      action: 'route',
      outbound: 'proxy',
    });
  });

  it('previews fields added in JSON while an action change waits for a required outbound', async () => {
    const rule = loadRule({ rule_set: ['github'], action: 'reject' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const action = screen.getByRole('combobox', { name: 'Что делать' });
    await pick(action, 'направить через выход');
    ConfigDocumentState.getState().edit(['route', 'rules', 0, 'method'], 'drop');
    const before = ConfigDocumentState.getState().draft;

    await pick(screen.getByRole('combobox', { name: 'Куда отправить' }), 'proxy');

    expect(within(await screen.findByRole('alert')).getByRole('listitem')).toHaveTextContent('Метод');
    expect(within(action).getByText('оборвать')).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBe(before);

    await userEvent.click(screen.getByRole('button', { name: 'Сменить действие' }));

    expect(draftRule()).toEqual({ rule_set: ['github'], action: 'route', outbound: 'proxy' });
  });

  it('lists all populated sniffing fields when sniffing turns into rejecting', async () => {
    const rule = loadRule({
      rule_set: ['github'],
      action: 'sniff',
      sniffer: ['tls'],
      timeout: '1s',
    });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Что делать' }), 'оборвать');

    const warning = await screen.findByRole('alert');
    expect(
      within(warning)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['Sniffer', 'Timeout']);
    await userEvent.click(screen.getByRole('button', { name: 'Сменить действие' }));

    expect(draftRule()).toEqual({ rule_set: ['github'], action: 'reject' });
  });

  it('an added rule set lands in rule_set, the rest of the rule is untouched', async () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const sets = screen.getByRole('combobox', { name: 'Сеты правил' });

    await pick(sets, 'geoip-cn');
    await userEvent.keyboard('{Escape}');

    expect(within(sets).getByText('github, geoip-cn')).toBeVisible();

    expect(draftRule()).toEqual({
      rule_set: ['github', 'geoip-cn'],
      outbound: 'proxy',
    });
  });

  it('removing all rule sets deletes the field from the node instead of writing an empty list', async () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Сеты правил' }), 'github');
    await userEvent.keyboard('{Escape}');

    expect(draftRule()).toEqual({ outbound: 'proxy' });
  });

  it('an outbound edit does not rewrite rule_set written as a string', async () => {
    const rule = loadRule({ rule_set: 'github', outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(within(screen.getByRole('combobox', { name: 'Сеты правил' })).getByText('github')).toBeVisible();

    await pick(screen.getByRole('combobox', { name: 'Куда отправить' }), 'direct');

    expect(draftRule()).toEqual({ rule_set: 'github', outbound: 'direct' });
  });

  it('a rule set that is not in the document stays selected and is marked', async () => {
    const rule = loadRule({ rule_set: ['old-set'], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const sets = screen.getByRole('combobox', { name: 'Сеты правил' });

    expect(within(sets).getByText('old-set')).toBeVisible();

    await pick(sets, 'github');

    expect(screen.getByRole('option', { name: /old-set/ })).toHaveTextContent('old-setнет в документе');
    expect(screen.getByRole('option', { name: 'github' })).not.toHaveTextContent('нет в документе');
  });

  it('warns that a rule without rule sets and other conditions takes all traffic, but still writes it', async () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await pick(screen.getByRole('combobox', { name: 'Сеты правил' }), 'github');
    await userEvent.keyboard('{Escape}');

    expect(screen.getByRole('status')).toHaveTextContent(
      'Без условий правило заберёт весь трафик, и правила ниже не сработают.'
    );
    await waitFor(() => {
      expect(draftRule()).toEqual({ outbound: 'proxy' });
    });
  });

  it('for a rule with other conditions removing rule sets gives no warning', async () => {
    const rule = loadRule({
      rule_set: ['github'],
      port: 443,
      outbound: 'proxy',
    });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Сеты правил' }), 'github');
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('moves focus into a condition picked from the list', async () => {
    const rule = loadRule({ rule_set: ['github'], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Добавить условие' }), 'Домен с поддоменами');

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Домен с поддоменами' })).toHaveFocus();
    });
  });

  it('an added condition lands in the node as a list, does not touch the rest of the rule', async () => {
    const rule = loadRule({ rule_set: ['github'], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Добавить условие' }), 'Домен с поддоменами');
    await userEvent.type(
      screen.getByRole('combobox', { name: 'Домен с поддоменами' }),
      'youtube.com{Enter}googlevideo.com{Enter}'
    );

    expect(draftRule()).toEqual({
      rule_set: ['github'],
      outbound: 'proxy',
      domain_suffix: ['youtube.com', 'googlevideo.com'],
    });
  });

  it('a device picked from the suggestions lands in the condition as a source address and warns about a dynamic lease', async () => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
    worker.use(...createDeviceHandlers());

    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Добавить условие' }), 'Устройство или адрес источника');
    await userEvent.click(
      await within(await screen.findByRole('group', { name: 'Устройства' })).findByRole('option', {
        name: 'iphone-guest 192.168.1.120',
      })
    );

    expect(
      within(
        screen.getByRole('list', {
          name: 'Устройство или адрес источника: значения',
        })
      ).getByRole('listitem')
    ).toHaveTextContent('iphone-guest 192.168.1.120/32');
    // The local network around the picked device would add nothing to the rule.
    expect(screen.getByRole('group', { name: 'Устройства' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Сети' })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Устройства с динамической арендой' })).toHaveTextContent(
      'iphone-guest: аренда динамическая, адрес может смениться'
    );

    expect(draftRule()).toEqual({
      rule_set: ['github'],
      outbound: 'proxy',
      source_ip_cidr: ['192.168.1.120/32'],
    });
  });

  it('for a device with a static lease does not warn about an address change', async () => {
    worker.use(...createDeviceHandlers());

    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await pick(screen.getByRole('combobox', { name: 'Добавить условие' }), 'Устройство или адрес источника');
    await userEvent.click(
      await within(await screen.findByRole('group', { name: 'Устройства' })).findByRole('option', {
        name: 'Ноутбук 192.168.1.60',
      })
    );

    expect(
      within(
        screen.getByRole('list', {
          name: 'Устройство или адрес источника: значения',
        })
      ).getByRole('listitem')
    ).toHaveTextContent('Ноутбук 192.168.1.60/32');
    expect(screen.queryByRole('list', { name: 'Устройства с динамической арендой' })).not.toBeInTheDocument();
  });

  it('keeps an incomplete source address out of the draft and updates aria-describedby across highlight states', async () => {
    worker.use(...createDeviceHandlers());
    const rule = loadRule({ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const source = screen.getByRole('combobox', { name: 'Устройство или адрес источника' });

    await userEvent.type(source, '192.168.');

    const incompleteFooter = await screen.findByText(/только полное значение/);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(source).toHaveAttribute('aria-invalid', 'false');
    expect(source).toHaveAttribute('aria-describedby', incompleteFooter.id);
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.keyboard('{Enter}');

    expect(source).toHaveValue('192.168.');
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.keyboard('{ArrowDown}');

    const pickFooter = await screen.findByText(/Enter добавит/);

    expect(pickFooter).toHaveTextContent('Enter добавит 192.168.1.36/32 · Esc — закрыть список');
    expect(source).toHaveAttribute('aria-describedby', pickFooter.id);

    await userEvent.keyboard('{Enter}{Escape}');

    expect(
      within(
        screen.getByRole('list', {
          name: 'Устройство или адрес источника: значения',
        })
      ).getAllByRole('listitem')
    ).toHaveLength(2);

    await waitFor(() => {
      expect(draftRule()).toEqual({
        source_ip_cidr: ['192.168.1.100/32', '192.168.1.36/32'],
        outbound: 'direct',
      });
    });
  });

  it('adds a source device to a rule by picking it from the suggestions, hides networks around existing address, and removes picked option', async () => {
    worker.use(...createDeviceHandlers());
    const rule = loadRule({ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const source = screen.getByRole('combobox', { name: 'Устройство или адрес источника' });
    await userEvent.click(source);

    const listbox = await screen.findByRole('listbox', { name: 'Устройство или адрес источника: подсказки' });
    const devices = within(listbox).getByRole('group', { name: 'Устройства' });
    expect(within(listbox).queryByRole('group', { name: 'Сети' })).not.toBeInTheDocument();

    const guestOption = await within(devices).findByRole('option', { name: 'iphone-guest 192.168.1.120' });
    await userEvent.click(guestOption);
    await waitFor(() => {
      expect(within(listbox).queryByRole('option', { name: 'iphone-guest 192.168.1.120' })).not.toBeInTheDocument();
    });

    await userEvent.keyboard('{Escape}');
    expect(source).toHaveFocus();
    const chipTexts = within(screen.getByRole('list', { name: 'Устройство или адрес источника: значения' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(chipTexts).toEqual(['192.168.1.100/32', 'iphone-guest 192.168.1.120/32']);
    expect(draftRule()).toEqual({
      source_ip_cidr: ['192.168.1.100/32', '192.168.1.120/32'],
      outbound: 'direct',
    });
  });
});

it('takes a JSON edit of an outbound changed in the form earlier once focus left the form', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  worker.use(...createDeviceHandlers());

  /** As on the screen: the form gets its rule from the current document after every write. */
  function FormFromDraft() {
    const rule = toRuleRowsFromNodes([draftRule() ?? DOCUMENT.route.rules[0]]).at(0);

    return rule === undefined ? null : (
      <RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />
    );
  }

  loadRule({ rule_set: ['github'], outbound: 'proxy' });

  const { rerender } = render(
    <QueryClientProvider client={client}>
      <FormFromDraft />
    </QueryClientProvider>
  );
  const redraw = () => {
    rerender(
      <QueryClientProvider client={client}>
        <FormFromDraft />
      </QueryClientProvider>
    );
  };
  const outbound = screen.getByRole('combobox', { name: 'Куда отправить' });

  await pick(outbound, 'direct');
  redraw();
  await userEvent.click(document.body);

  ConfigDocumentState.getState().edit(['route', 'rules', 0, 'outbound'], 'proxy');
  redraw();

  await waitFor(() => {
    expect(within(outbound).getByText('proxy')).toBeVisible();
  });

  await userEvent.type(screen.getByRole('textbox', { name: 'Имя' }), 'Work');

  await waitFor(() => {
    expect(readRuleNames(ConfigDocumentState.getState().draft ?? '')).toEqual(['Work']);
  });
  expect(draftRule()).toEqual({ rule_set: ['github'], outbound: 'proxy' });
});
