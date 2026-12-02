import { renderWithRouter } from '@test/renderWithRouter';
import { server } from '@test/server';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState, readRules } from '@entities/Config';
import { createDeviceHandlers } from '@entities/Device/__tests__/Device.handlers';
import { toRuleRowsFromNodes } from '@entities/Rule';

import { RulePanel } from '../ui/RulePanel';

const COMMENT_HEADER = '// keep unrelated config comment\n';
const UNRELATED_OUTBOUND = { tag: 'direct', type: 'direct' };

/** One rule in an otherwise minimal document: the row is built by the same adapter as on the screen. */
function loadRule(rule: object, extra = ''): { node: unknown; row: ReturnType<typeof toRuleRowsFromNodes>[number] } {
  const text = `${extra}${JSON.stringify({ outbounds: [UNRELATED_OUTBOUND], route: { rules: [rule] } }, null, 2)}`;

  ConfigDocumentState.getState().reset();
  ConfigDocumentState.getState().load(text);

  const nodes = readRules(text);
  const row = toRuleRowsFromNodes(nodes).at(0);

  if (row === undefined) {
    throw new Error('Правило не разобралось');
  }

  return { node: nodes[0], row };
}

function renderPanel(rule: object, extra = '') {
  const loaded = loadRule(rule, extra);

  return renderWithRouter(() => {
    const draft = ConfigDocumentState.use.draft();
    const applied = ConfigDocumentState.use.applied();
    const current = draft ?? applied ?? '';
    const nodes = readRules(current);
    const rows = toRuleRowsFromNodes(nodes);
    const row = rows.at(0) ?? loaded.row;
    const node = nodes.at(0) ?? loaded.node;

    return (
      <RulePanel
        inline
        rule={row}
        node={node}
        recognized={row.recognized}
        outbounds={['direct', 'proxy']}
        ruleSets={[]}
        onClose={vi.fn<() => void>()}
      />
    );
  });
}

describe('RulePanel', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    server.use(...createDeviceHandlers());
  });

  it('opens a rule with an action the form does not edit as JSON and says why', async () => {
    renderPanel({ domain: ['example.com'], action: 'resolve', server: 'local' });

    expect(await screen.findByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText('Действие «resolve» недоступно в форме. Редактируйте правило на вкладке JSON.')
    ).toBeInTheDocument();
  });

  it('opens a rule with its own action in the form', async () => {
    renderPanel({ domain: ['example.com'], action: 'reject' });

    expect(await screen.findByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText(/недоступно в форме/)).not.toBeInTheDocument();
  });

  it('links to the same rule in the whole-config editor', async () => {
    renderPanel({ domain: ['example.com'], outbound: 'direct' });

    const link = await screen.findByRole('link', { name: 'В общем конфиге' });

    expect(link).toHaveAttribute('href', '/config/raw?rule=1');
  });

  it('syncs Form and JSON over one draft rule without applying or touching unrelated config text', async () => {
    const user = userEvent.setup();
    let appliedCalls = 0;

    server.use(
      http.post('/api/config/apply', () => {
        appliedCalls += 1;

        return new Response(null, { status: 204 });
      })
    );

    renderPanel({ domain: ['example.com'], outbound: 'direct' }, COMMENT_HEADER);

    const nameInput = await screen.findByLabelText('Имя');

    await user.type(nameInput, 'Work');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('// Work\n');
    });

    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Правило 1 текстом' });

    await user.clear(jsonInput);
    await user.type(jsonInput, '{{ "domain": [["example.org"], "outbound": "proxy" }');

    await waitFor(() => {
      expect(ConfigDocumentState.getState().draft).toContain('"example.org"');
    });

    await user.click(screen.getByRole('tab', { name: 'Форма' }));

    expect(screen.getAllByText('example.org').length).toBeGreaterThanOrEqual(2);
    expect(ConfigDocumentState.getState().draft).toContain(COMMENT_HEADER);
    expect(appliedCalls).toBe(0);
  });

  it('preserves invalid JSON input and its validation association across tab switches', async () => {
    const user = userEvent.setup();

    renderPanel({ domain: ['example.com'], outbound: 'direct' });

    await user.click(await screen.findByRole('tab', { name: 'JSON' }));

    const jsonInput = screen.getByRole('textbox', { name: 'Правило 1 текстом' });

    await user.clear(jsonInput);
    await user.type(jsonInput, '{{ "domain": ');

    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    expect(jsonInput).toHaveAccessibleDescription(/В черновик не записано/);

    await user.click(screen.getByRole('tab', { name: 'Форма' }));
    await user.click(screen.getByRole('tab', { name: 'JSON' }));

    expect(jsonInput).toHaveValue('{ "domain": ');
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    expect(jsonInput).toHaveAccessibleDescription(/В черновик не записано/);
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('switches between Form and JSON with arrow keys while keeping the inactive panel mounted and hidden', async () => {
    const user = userEvent.setup();

    renderPanel({ domain: ['example.com'], outbound: 'direct' });

    const formTab = await screen.findByRole('tab', { name: 'Форма' });
    const jsonTab = screen.getByRole('tab', { name: 'JSON' });
    const nameInput = screen.getByLabelText('Имя');

    await user.type(nameInput, 'Office');
    await user.click(formTab);
    await user.keyboard('{ArrowRight}');
    expect(jsonTab).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(jsonTab).toHaveAttribute('aria-selected', 'true');
    const jsonInput = screen.getByRole('textbox', { name: 'Правило 1 текстом' });

    expect(jsonInput).toHaveValue(JSON.stringify({ domain: ['example.com'], outbound: 'direct' }, null, 2));
    expect(screen.getByLabelText('Имя', { selector: 'input' })).not.toBeVisible();

    await user.clear(jsonInput);
    await user.type(jsonInput, '{{ "domain": ');
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');

    await user.click(jsonTab);
    await user.keyboard('{ArrowLeft}');
    expect(formTab).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(formTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Имя')).toHaveValue('Office');
    expect(screen.getByRole('textbox', { name: 'Правило 1 текстом', hidden: true })).toHaveValue('{ "domain": ');
  });
});
