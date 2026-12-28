import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithQuery } from '@test/renderWithQuery';
import { server } from '@test/server';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { toRuleRowsFromNodes } from '@entities/Rule';

import { toRuleEditValues } from '../model/RuleEdit.model';
import type { RuleEditModel } from '../model/RuleEdit.schema';
import { RuleCatchAllWarning } from '../ui/RuleCatchAllWarning';
import { RuleEditForm } from '../ui/RuleEditForm';
import { RuleNameField } from '../ui/RuleNameField';
import { RuleOutboundField } from '../ui/RuleOutboundField';
import { RuleSetField } from '../ui/RuleSetField';
import { CONFIG, draftRule, loadRule, RULE, RULE_SETS } from './RuleEditForm.fixture';

describe('rule outbound form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
  });

  it('opens on the value from the config and writes nothing until a change', () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(screen.getByRole('combobox', { name: 'Куда отправить' })).toHaveTextContent('proxy');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});

describe('rule sets of a rule in the form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(CONFIG);
  });

  it('opens on the rule sets of the rule', () => {
    renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(screen.getByRole('combobox', { name: 'Сеты правил' })).toHaveTextContent('github');
  });

  it('a logical rule has no rule set field: its rule sets live in nested rules', () => {
    const rule = loadRule({
      type: 'logical',
      mode: 'and',
      rules: [{ rule_set: ['github'] }, { port: 443 }],
      outbound: 'proxy',
    });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(screen.getByRole('combobox', { name: 'Куда отправить' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Сеты правил' })).not.toBeInTheDocument();
  });
});

describe('rule conditions in the form', () => {
  beforeEach(() => {
    server.use(...createDeviceHandlers());
  });

  it('opens on the rule conditions, and a cleared condition removes the field', async () => {
    const user = userEvent.setup();
    const rule = loadRule({
      domain: ['a.example'],
      port: [443],
      outbound: 'proxy',
    });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    expect(within(screen.getByRole('list', { name: 'Порт: значения' })).getByText('443')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Убрать a.example' }));
    // An emptied field leaves the node when it is left, not while it is being typed in.
    await user.tab();

    await waitFor(() => {
      expect(draftRule()).toEqual({ port: [443], outbound: 'proxy' });
    });
  });

  it('a port that is not a number gives an error once committed and writes no edit', async () => {
    const user = userEvent.setup();
    const rule = loadRule({ port: [443], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const port = screen.getByRole('combobox', { name: 'Порт' });

    await user.type(port, 'https');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.type(port, ' {Escape}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Порт — число от 0 до 65535');

    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('distinguishes an incomplete source address from committed conditions across highlight states', async () => {
    const user = userEvent.setup();
    const rule = loadRule({ source_ip_cidr: ['192.168.1.100/32'], outbound: 'direct' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    const source = screen.getByRole('combobox', { name: 'Устройство или адрес источника' });

    await user.click(source);
    expect(source).toHaveAccessibleDescription(
      'Enter, запятая или пробел добавляют значение, вставленный список разбивается сам'
    );

    await user.type(source, '192.168.');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(source).toHaveAttribute('aria-invalid', 'false');
    expect(source).toHaveAccessibleDescription('Enter добавит только полное значение · ↓ — выбрать из списка');
    expect(screen.queryByText(/Enter добавит 192\.168\./)).not.toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.keyboard('{Enter}');

    expect(source).toHaveValue('192.168.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await user.keyboard('{ArrowDown}');

    expect(source).toHaveAccessibleDescription('Enter добавит 192.168.1.36/32 · Esc — закрыть список');

    await user.keyboard('{Enter}{Escape}');

    expect(source).toHaveValue('');
    expect(
      within(screen.getByRole('list', { name: 'Устройство или адрес источника: значения' })).getAllByRole('listitem')
    ).toHaveLength(2);
    expect(draftRule()).toEqual({
      source_ip_cidr: ['192.168.1.100/32', '192.168.1.36/32'],
      outbound: 'direct',
    });
  });

  it('marks a value that is not an address and names the error under the field', async () => {
    const user = userEvent.setup();
    const rule = loadRule({ ip_cidr: ['10.0.0.0/8'], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await user.type(screen.getByRole('textbox', { name: 'IP или подсеть' }), 'example.com ');

    const [subnet, word] = within(screen.getByRole('list', { name: 'IP или подсеть: значения' })).getAllByRole(
      'listitem'
    );

    expect(subnet).not.toHaveTextContent('ошибка');
    expect(word).toHaveTextContent('example.com, ошибка');
    expect(await screen.findByRole('alert')).toHaveTextContent('Адрес — это IP или подсеть');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('after removing all conditions, warns that the rule will take all traffic', async () => {
    const user = userEvent.setup();
    const rule = loadRule({ domain: ['a.example'], outbound: 'proxy' });

    renderWithQuery(<RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);

    await user.click(screen.getByRole('button', { name: 'Убрать a.example' }));

    expect(screen.getByRole('status')).toHaveTextContent('заберёт весь трафик');
  });
});

it('reveals a condition added through an external JSON edit without remounting', async () => {
  const rule = loadRule({ rule_set: ['github'], outbound: 'proxy' });
  server.use(...createDeviceHandlers());
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <RuleEditForm rule={rule} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />
    </QueryClientProvider>
  );
  const changed = toRuleRowsFromNodes([
    {
      rule_set: ['github'],
      outbound: 'proxy',
      domain_suffix: ['added.example'],
    },
  ]).at(0);

  if (changed === undefined) throw new Error('Missing changed rule');
  rerender(
    <QueryClientProvider client={client}>
      <RuleEditForm rule={changed} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />
    </QueryClientProvider>
  );

  expect(await screen.findByRole('combobox', { name: 'Домен с поддоменами' })).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Домен с поддоменами: значения' })).toHaveTextContent('added.example');
});

function RuleFieldIsolationHarness({
  onOutboundCommit,
  onRuleSetCommit,
  onCatchAllCommit,
}: {
  onOutboundCommit: () => void;
  onRuleSetCommit: () => void;
  onCatchAllCommit: () => void;
}) {
  const form = useForm<RuleEditModel>({
    defaultValues: toRuleEditValues(RULE),
    mode: 'onChange',
  });

  return (
    <FormProvider {...form}>
      <form>
        <RuleNameField placeholder='github → proxy' />
        <Profiler id='rule-outbound' onRender={onOutboundCommit}>
          <RuleOutboundField outbounds={['direct', 'proxy']} />
        </Profiler>
        <Profiler id='rule-set' onRender={onRuleSetCommit}>
          <RuleSetField ruleSets={RULE_SETS} initial={['github']} />
        </Profiler>
        <Profiler id='rule-catch-all' onRender={onCatchAllCommit}>
          <RuleCatchAllWarning />
        </Profiler>
      </form>
    </FormProvider>
  );
}

it('keeps sibling rule fields idle while typing into RuleNameField and writes the comment to the draft', async () => {
  server.use(...createDeviceHandlers());
  ConfigDocumentState.getState().reset();
  ConfigDocumentState.getState().load(CONFIG);
  const user = userEvent.setup();
  const onOutboundCommit = vi.fn<() => void>();
  const onRuleSetCommit = vi.fn<() => void>();
  const onCatchAllCommit = vi.fn<() => void>();

  const { unmount } = render(
    <RuleFieldIsolationHarness
      onOutboundCommit={onOutboundCommit}
      onRuleSetCommit={onRuleSetCommit}
      onCatchAllCommit={onCatchAllCommit}
    />
  );

  const outboundBaseline = onOutboundCommit.mock.calls.length;
  const ruleSetBaseline = onRuleSetCommit.mock.calls.length;
  const catchAllBaseline = onCatchAllCommit.mock.calls.length;

  await user.type(screen.getByRole('textbox', { name: 'Имя' }), 'GitHub traffic');

  expect(onOutboundCommit).toHaveBeenCalledTimes(outboundBaseline);
  expect(onRuleSetCommit).toHaveBeenCalledTimes(ruleSetBaseline);
  expect(onCatchAllCommit).toHaveBeenCalledTimes(catchAllBaseline);
  unmount();

  renderWithQuery(<RuleEditForm rule={RULE} outbounds={['direct', 'proxy']} ruleSets={RULE_SETS} />);
  await user.type(screen.getByRole('textbox', { name: 'Имя' }), 'GitHub traffic');

  await waitFor(() => {
    expect(ConfigDocumentState.getState().draft).toContain('// GitHub traffic');
  });
});
