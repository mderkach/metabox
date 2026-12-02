import { linkOptions, useLocation, useNavigate } from '@tanstack/react-router';
import { renderWithRouter } from '@test/renderWithRouter';
import { RULE_SET_LINKS } from '@test/ruleSetLinks';
import { server } from '@test/server';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConfigDocumentStore, selectConfigCurrent, type ConfigDocument } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { ruleSetHandlers } from '@entities/RuleSet/__tests__/RuleSet.handlers';

import { SIMPLE_ROUTES_NS } from '../i18n/SimpleRoutes.namespace.generated';
import { toSimpleRoutes } from '../model/SimpleRoutes.model';
import { SimpleRoutesRules } from '../ui/SimpleRoutesRules';

const SET = { type: 'local', tag: 'work', path: 'work.srs', format: 'binary' } as const;

function renderService(
  ruleSets: NonNullable<NonNullable<ConfigDocument['route']>['rule_set']>,
  options?: { appliedConfig?: ConfigDocument | null; appliedEtag?: string | null; initialEntry?: string }
) {
  const config: ConfigDocument = {
    route: {
      rule_set: ruleSets,
      rules: [
        { action: 'sniff' },
        { type: 'logical', mode: 'or', rules: [{ rule_set: 'work' }, { rule_set: 'work' }], outbound: 'elsewhere' },
        { rule_set: 'work', outbound: 'office' },
      ],
    },
    dns: {
      rules: [
        { domain: 'other.example', server: 'local' },
        { rule_set: 'work', server: 'remote' },
      ],
    },
  };
  const text = JSON.stringify(config, null, 2);
  let appliedText: string | null = text;
  if (options?.appliedConfig === null) {
    appliedText = null;
  } else if (options?.appliedConfig !== undefined) {
    appliedText = JSON.stringify(options.appliedConfig, null, 2);
  }
  const appliedEtag = options?.appliedEtag === undefined ? '"applied-etag"' : options.appliedEtag;
  ConfigDocumentStore.getState().load(appliedText ?? text, appliedEtag);
  if (appliedText !== null && appliedText !== text) {
    ConfigDocumentStore.getState().replace(text);
  }

  function RulesScreen() {
    const search = useLocation({ select: ({ searchStr }) => searchStr });
    const navigate = useNavigate();
    const outbound = new URLSearchParams(search).get('outbound') ?? undefined;

    return (
      <SimpleRoutesRules
        links={{
          self: '/config/simple',
          rule: (rule) => linkOptions({ to: '/config', search: { rule } }),
          diagnostics: (diagSearch) => linkOptions({ to: '/diagnostics', search: diagSearch }),
        }}
        referenceLink={RULE_SET_LINKS.reference}
        onOutboundChange={(value) => void navigate({ to: '/config/simple', search: { outbound: value } })}
        model={toSimpleRoutes(config, text, appliedText, appliedEtag)}
        text={text}
        outbound={outbound}
      />
    );
  }

  renderWithRouter(RulesScreen, {
    path: '/config/simple',
    initialEntry: options?.initialEntry ?? '/config/simple?outbound=office',
  });

  return text;
}

describe('SimpleRoutesRules', () => {
  beforeEach(() => {
    ConfigDocumentStore.getState().reset();
    server.use(...createDeviceHandlers(), ...ruleSetHandlers);
  });

  it('announces the filtered count and returns focus to the outbound control after clearing', async () => {
    const user = userEvent.setup();
    renderService([SET]);

    const rules = within(await screen.findByRole('region', { name: 'Правила' }));
    expect(rules.getByRole('status')).toHaveTextContent('Показано 1 из 3');
    const filter = rules.getByRole('combobox', { name: 'Фильтр по выходу' });
    expect(filter).toHaveAccessibleDescription('office');

    await user.click(rules.getByRole('button', { name: 'Сбросить фильтр' }));

    expect(await rules.findByText('3 правила')).toBeInTheDocument();
    expect(filter).toHaveFocus();
    expect(filter).toHaveAccessibleDescription('Все выходы');
  });

  it('shows references outside the outbound filter and counts a nested rule only once', async () => {
    const user = userEvent.setup();
    const text = renderService([SET]);
    const service = await screen.findByRole('button', { name: 'work' });

    expect(screen.getByText('3.')).toBeInTheDocument();
    expect(screen.queryByText('2.')).not.toBeInTheDocument();
    await user.click(service);
    expect(service).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/work\.srs/u)).toBeVisible();
    const rules = within(screen.getByRole('region', { name: 'Правила' }));
    const links = rules.getAllByRole('link', { name: 'Правило 2' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/config?rule=2', '/config/dnsRules?node=2']);
    expect(rules.getByRole('link', { name: 'Правило 3' })).toHaveAttribute('href', '/config?rule=3');

    await user.click(service);
    expect(service).toHaveAttribute('aria-expanded', 'false');
    expect(rules.queryByRole('link', { name: 'Правило 3' })).not.toBeInTheDocument();
    expect(selectConfigCurrent(ConfigDocumentStore.getState())).toBe(text);
  });

  it.each([
    { source: 'missing', definitions: [] },
    { source: 'ambiguous', definitions: [SET, { ...SET, path: 'other.srs' }] },
  ])('keeps actual references visible when the source is $source', async ({ definitions }) => {
    const user = userEvent.setup();
    renderService(definitions);
    await user.click(await screen.findByRole('button', { name: 'work' }));

    expect(screen.getByText(i18next.t('list.sourceUnavailable', { ns: SIMPLE_ROUTES_NS }))).toBeVisible();
    expect(screen.queryByText(/work\.srs|other\.srs/u)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Правило 3' })).toHaveAttribute('href', '/config?rule=3');
  });

  it('links applied service rules to Diagnostics in both views and shows tooltip', async () => {
    const user = userEvent.setup();
    renderService([SET], { initialEntry: '/config/simple' });

    const rules = within(await screen.findByRole('region', { name: 'Правила' }));
    const [firstLink, secondLink] = rules.getAllByRole('link', { name: 'Проверить маршрут для work' });
    expect(firstLink).toHaveAttribute('href', expect.stringContaining('/diagnostics?rule=3&service=work'));
    expect(secondLink).toHaveAttribute('href', expect.stringContaining('/diagnostics?rule=2&service=work'));

    await user.hover(firstLink);
    expect(await screen.findByText('Проверить маршрут', { selector: '[data-slot=tooltip-content]' })).toBeVisible();

    await user.click(rules.getByRole('button', { name: 'По порядку срабатывания' }));
    const [orderedFirst, orderedSecond] = rules.getAllByRole('link', { name: 'Проверить маршрут для work' });
    expect(orderedFirst).toHaveAttribute('href', expect.stringContaining('/diagnostics?rule=2&service=work'));
    expect(orderedSecond).toHaveAttribute('href', expect.stringContaining('/diagnostics?rule=3&service=work'));
  });

  it('explains unapplied draft service rules in a popover instead of linking to applied Diagnostics', async () => {
    const user = userEvent.setup();
    renderService([SET], {
      appliedConfig: { route: { rule_set: [SET], rules: [{ action: 'sniff' }] } },
    });

    const rules = within(await screen.findByRole('region', { name: 'Правила' }));
    expect(rules.queryByRole('link', { name: /Проверить маршрут/u })).not.toBeInTheDocument();
    const draftButton = rules.getByRole('button', {
      name: 'Проверка маршрута для work недоступна: правило ещё не применено',
    });
    rules.getByRole('button', { name: 'work' }).focus();
    await user.tab();
    expect(draftButton).toHaveFocus();
    await user.click(draftButton);
    expect(
      await screen.findByText(/Правило изменено или добавлено в черновике/u, {
        selector: '[data-slot=popover-content]',
      })
    ).toBeVisible();
  });
});
