import { worker } from '@test/browserWorker';
import { renderWithRouter } from '@test/renderWithRouter';
import { screen, waitFor, within } from '@testing-library/react';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CONFIG_ENDPOINT, ConfigDocumentState, findValue } from '@entities/Config';
import { CONFIG_FIXTURE } from '@entities/Config/__tests__/Config.fixture';
import { DAEMON_ENDPOINT } from '@entities/Daemon';
import { DAEMON_STATUS_FIXTURE } from '@entities/Daemon/__tests__/Daemon.fixture';

import { SectionNodes } from '../ui/SectionNodes';

/** A VLESS node from the text below: server, port and UUID are what the form will not save it without. */
const HK_01 = { type: 'vless', tag: 'hk-01', server: 'a.example', server_port: 443, uuid: 'REDACTED' };

const CONFIG_TEXT = `{
  // выходы
  "outbounds": [
    { "type": "direct", "tag": "direct" },
    { "type": "vless", "tag": "hk-01", "server": "a.example", "server_port": 443, "uuid": "REDACTED" },
  ],
}`;

function serveConfig(text: string) {
  worker.use(
    http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(text)),
    http.get(CONFIG_ENDPOINT.ruleSetFiles(), () => HttpResponse.json({ files: {}, etag: '"lists"' })),
    http.get(DAEMON_ENDPOINT.status(), () => HttpResponse.json(DAEMON_STATUS_FIXTURE))
  );
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

function OutboundsSection() {
  return <SectionNodes section='outbounds' />;
}

function ProvidersSection() {
  return <SectionNodes section='providers' />;
}

async function openAddPanel() {
  await userEvent.click(await screen.findByRole('button', { name: 'Добавить запись' }));
}

async function pick(trigger: HTMLElement, name: string | RegExp): Promise<void> {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole('option', { name }));
}

// The side panel is a column only on a wide screen; below that it is a sheet.
beforeEach(async () => {
  ConfigDocumentState.getState().reset();
  await page.viewport(1280, 900);
});

describe('section screen picked with the mouse', () => {
  it('adds a direct outbound with a tag: the node goes to the end of the section, the comment is intact', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(OutboundsSection);

    await openAddPanel();

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await pick(panel.getByRole('combobox', { name: 'Тип' }), /^direct/);
    await userEvent.type(panel.getByRole('textbox', { name: 'Тег' }), 'direct-2');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 2])).toEqual({ type: 'direct', tag: 'direct-2' });
    });
    expect(draft()).toContain('// выходы');
    expect(findValue(draft(), ['outbounds', 1])).toEqual(HK_01);
    expect(await screen.findByRole('complementary', { name: 'direct-2' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Новая запись' })).not.toBeInTheDocument();
    });
  });

  it('VLESS is added from the override preset: TLS with uTLS and Reality are already on', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(OutboundsSection);

    await openAddPanel();

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await pick(panel.getByRole('combobox', { name: 'Тип' }), /^vless/);
    await userEvent.type(panel.getByRole('textbox', { name: 'Тег' }), 'vless-out');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 2])).toEqual({
        type: 'vless',
        tag: 'vless-out',
        tls: { enabled: true, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true } },
      });
    });
  });

  it('rejects a tag taken by another node and writes nothing', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(OutboundsSection);

    await openAddPanel();

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await pick(panel.getByRole('combobox', { name: 'Тип' }), /^direct/);
    await userEvent.type(panel.getByRole('textbox', { name: 'Тег' }), 'hk-01');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    expect(await panel.findByRole('alert')).toHaveTextContent('Тег уже занят другой записью');
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('a type outside the binary build is marked in the choice, but is chosen and added', async () => {
    let statusServed = false;

    worker.use(
      http.get(CONFIG_ENDPOINT.config(), () => HttpResponse.text(CONFIG_TEXT)),
      http.get(DAEMON_ENDPOINT.status(), () => {
        statusServed = true;

        return HttpResponse.json({
          ...DAEMON_STATUS_FIXTURE,
          core: { ...DAEMON_STATUS_FIXTURE.core, build: { tags: ['with_utls'] } },
        });
      })
    );

    renderWithRouter(OutboundsSection);

    await userEvent.click(await screen.findByRole('button', { name: 'Добавить запись' }));
    await waitFor(() => {
      expect(statusServed).toBe(true);
    });

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await pick(panel.getByRole('combobox', { name: 'Тип' }), /^hysteria2/);

    expect(panel.getByText(/нет этого типа \(with_quic\)/)).toBeInTheDocument();

    await userEvent.type(panel.getByRole('textbox', { name: 'Тег' }), 'hy2');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['outbounds', 2])).toEqual({ type: 'hysteria2', tag: 'hy2' });
    });
  });

  it('keeps subscription fields and rejects a tag already used by a rule set', async () => {
    serveConfig('{"route":{"rule_set":[{"type":"remote","tag":"catalog"}]}}');

    renderWithRouter(ProvidersSection);
    await openAddPanel();

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));
    const tag = panel.getByRole('textbox', { name: 'Тег' });

    await pick(panel.getByRole('combobox', { name: 'Тип' }), 'remote');
    await userEvent.type(tag, 'catalog');
    await userEvent.tab();
    expect(await panel.findByRole('alert')).toHaveTextContent('Тег уже занят другой записью');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    expect(tag).toHaveValue('catalog');
    expect(tag).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => {
      expect(tag).toHaveFocus();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();

    await userEvent.clear(tag);
    await userEvent.type(tag, 'sub');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['providers', 0])).toEqual({ type: 'remote', tag: 'sub' });
    });
  });

  it('an empty section with a registry adds the first node and creates the array', async () => {
    serveConfig(CONFIG_TEXT);

    renderWithRouter(ProvidersSection);

    await openAddPanel();

    const panel = within(screen.getByRole('complementary', { name: 'Новая запись' }));

    await pick(panel.getByRole('combobox', { name: 'Тип' }), 'inline');
    await userEvent.type(panel.getByRole('textbox', { name: 'Тег' }), 'own');
    await userEvent.click(panel.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(findValue(draft(), ['providers'])).toEqual([{ type: 'inline', tag: 'own' }]);
    });
    expect(draft()).toContain('// выходы');
  });

  it.each([
    { width: 375, theme: 'dark' },
    { width: 768, theme: 'light' },
  ] as const)('the node panel opens as a sheet that holds the form at $width px ($theme)', async ({ width, theme }) => {
    const nodeTag = 'node-a-vless-reality';
    const sheetCorpus = JSON.stringify({ outbounds: CONFIG_FIXTURE.outbounds?.slice(0, 1) ?? [] }, null, 2);
    await page.viewport(width, 812);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    await i18next.changeLanguage('en');
    serveConfig(sheetCorpus);

    try {
      renderWithRouter(OutboundsSection);

      const opener = await screen.findByRole('button', { name: nodeTag });
      opener.focus();
      await userEvent.keyboard('{Enter}');

      const sheetElement = await screen.findByRole('dialog', { name: nodeTag });
      const sheet = within(sheetElement);
      const heading = sheet.getByRole('heading', { name: nodeTag });
      await waitFor(() => {
        expect(heading).toHaveFocus();
      });
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);

      await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
      expect(sheetElement.matches(':focus-within')).toBe(true);

      await userEvent.click(sheet.getByRole('button', { name: /Advanced settings/ }));
      await userEvent.click(sheet.getByRole('button', { name: /Other settings/ }));

      const sheetBox = sheetElement.getBoundingClientRect();
      const curveButtons = within(sheet.getByRole('group', { name: 'Curve preferences' })).getAllByRole('button');
      const lastCurveBox = curveButtons.at(-1)?.getBoundingClientRect();
      expect(lastCurveBox !== undefined && lastCurveBox.right <= sheetBox.right + 1).toBe(true);

      const serverField = () => sheet.getByRole('textbox', { name: 'Server address' });
      await userEvent.clear(serverField());
      await userEvent.tab();
      expect(await sheet.findByText('Required field')).toBeVisible();

      await userEvent.fill(serverField(), 'node-b.example.invalid');
      await userEvent.tab();
      await waitFor(() => {
        expect(sheet.queryByText('Required field')).not.toBeInTheDocument();
      });

      const formTab = () => sheet.getByRole('tab', { name: 'Form' });
      const jsonTab = () => sheet.getByRole('tab', { name: 'JSON' });
      const snapRect = (element: HTMLElement) => {
        const box = element.getBoundingClientRect();
        return {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      };
      const readGeometry = () => [snapRect(sheetElement), snapRect(heading), snapRect(formTab())];

      await Promise.allSettled(document.getAnimations().map(async (animation) => animation.finished));
      formTab().focus();
      const initialGeometry = readGeometry();

      await userEvent.keyboard('{ArrowRight}{Enter}');
      const jsonEditor = await sheet.findByRole<HTMLTextAreaElement>('textbox', { name: `Node ${nodeTag} as text` });
      if (jsonEditor.hasAttribute('readonly')) {
        await userEvent.click(sheet.getByRole('button', { name: 'Show secrets' }));
      }
      await userEvent.fill(jsonEditor, JSON.stringify({ type: 'vless', tag: nodeTag }));
      expect(jsonEditor).not.toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => {
        expect(readGeometry()).toEqual(initialGeometry);
      });

      jsonTab().focus();
      await userEvent.keyboard('{ArrowLeft}{Enter}');
      expect(formTab()).toHaveFocus();
      await waitFor(() => {
        expect(formTab()).toHaveAttribute('aria-selected', 'true');
      });
      expect(await sheet.findByRole('textbox', { name: 'Server address' })).toHaveValue('');
      await waitFor(() => {
        expect(readGeometry()).toEqual(initialGeometry);
      });

      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: nodeTag })).not.toBeInTheDocument();
      });
      expect(opener).toHaveFocus();
    } finally {
      document.documentElement.classList.remove('dark');
      await i18next.changeLanguage('ru');
    }
  });

  it('desktop add action stays reachable while editing a node at 1280 px', async () => {
    await page.viewport(1280, 800);
    serveConfig(CONFIG_TEXT);

    renderWithRouter(OutboundsSection);

    await userEvent.click(await screen.findByRole('button', { name: 'hk-01' }));
    expect(await screen.findByRole('complementary', { name: 'hk-01' })).toBeVisible();

    await openAddPanel();
    expect(await screen.findByRole('complementary', { name: 'Новая запись' })).toBeVisible();
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});
