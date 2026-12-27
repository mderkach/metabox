import { CONFIG_NODE_ADD_NS } from '../src/features/Config/ConfigNodeAdd/i18n/ConfigNodeAdd.namespace.generated.ts';
import { CONFIG_NODE_FORM_NS } from '../src/features/Config/ConfigNodeForm/i18n/ConfigNodeForm.namespace.generated.ts';
import { SECTION_NS } from '../src/pages/Section/i18n/Section.namespace.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const TUIC_PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.tuic');
const NAIVE_PROFILE = translate(CONFIG_NODE_ADD_NS, 'guided.profiles.naive');
const ADD_TO_DRAFT = translate(CONFIG_NODE_ADD_NS, 'guided.stage');
const TUIC_UUID_ERROR = translate(CONFIG_NODE_FORM_NS, 'error.tuicUuid');
const CONNECTION = translate(CONFIG_NODE_FORM_NS, 'guided.connection');
const VIEWPORT = { width: 1440, height: 900 };

test(
  'adds a TUIC v5 outbound with UUID validation and required TLS',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await addPanel.getByRole('button', { name: TUIC_PROFILE, exact: true }).click();
    await addPanel.getByRole('textbox', { name: 'Name', exact: true }).fill('tuic-main');
    await addPanel.getByRole('textbox', { name: 'Server address', exact: true }).fill('tuic.example.com');
    await addPanel
      .getByRole('group', { name: CONNECTION, exact: true })
      .getByRole('spinbutton', { name: 'Port', exact: true })
      .fill('443');
    await addPanel.getByLabel('User UUID', { exact: true }).fill('invalid-uuid');
    await addPanel.getByLabel('Password', { exact: true }).fill('tuic-secret');
    await addPanel.getByRole('textbox', { name: 'Server name', exact: true }).fill('tuic.example.com');

    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(addPanel.getByText(TUIC_UUID_ERROR)).toBeVisible();
    await expect(applyBar.dirty).toBeHidden();

    await addPanel.getByLabel('User UUID', { exact: true }).fill('01234567-89ab-4cde-8123-456789abcdef');
    const alpn = addPanel.getByRole('textbox', { name: 'ALPN', exact: true });
    await alpn.fill('h3');
    await alpn.press('Enter');

    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    const { configText } = simpleRoutesPage;
    await expect
      .poll(async () => {
        const value: unknown = JSON.parse(await configText.inputValue());
        return value;
      })
      .toEqual({
        outbounds: [
          {
            type: 'tuic',
            tag: 'tuic-main',
            server: 'tuic.example.com',
            server_port: 443,
            uuid: '01234567-89ab-4cde-8123-456789abcdef',
            password: 'tuic-secret',
            tls: {
              enabled: true,
              server_name: 'tuic.example.com',
              alpn: 'h3',
            },
          },
        ],
      });
  }
);

test(
  'stages a Naive outbound with dynamic with_naive_outbound build-tag warning',
  { tag: E2E_TAG.Mock },
  async ({ page, sectionPage, simpleRoutesPage, applyBar }) => {
    await page.setViewportSize(VIEWPORT);
    await simpleRoutesPage.mockConfig({ outbounds: [] });
    await sectionPage.goto('outbounds');

    await page.getByRole('button', { name: translate(SECTION_NS, 'add.open'), exact: true }).click();
    const addPanel = sectionPage.panel(translate(SECTION_NS, 'add.title'));

    await addPanel.getByRole('button', { name: NAIVE_PROFILE, exact: true }).click();
    await expect(addPanel.getByText(/with_naive_outbound/).first()).toBeVisible();

    await addPanel.getByRole('textbox', { name: 'Name', exact: true }).fill('naive-main');
    await addPanel.getByRole('textbox', { name: 'Server address', exact: true }).fill('naive.example.com');
    await addPanel
      .getByRole('group', { name: CONNECTION, exact: true })
      .getByRole('spinbutton', { name: 'Port', exact: true })
      .fill('443');
    await addPanel.getByRole('textbox', { name: 'Username', exact: true }).fill('alice');
    await addPanel.getByLabel('Password', { exact: true }).fill('naive-secret');
    await addPanel.getByRole('textbox', { name: 'Server name', exact: true }).fill('naive.example.com');
    await addPanel.getByRole('switch', { name: 'Use QUIC (HTTP/3)', exact: true }).click();

    await addPanel.getByRole('button', { name: ADD_TO_DRAFT, exact: true }).click();
    await expect(applyBar.dirty).toBeVisible();

    await simpleRoutesPage.jsonView.click();
    await simpleRoutesPage.revealRawSecrets();
    const { configText } = simpleRoutesPage;
    await expect
      .poll(async () => {
        const value: unknown = JSON.parse(await configText.inputValue());
        return value;
      })
      .toEqual({
        outbounds: [
          {
            type: 'naive',
            tag: 'naive-main',
            server: 'naive.example.com',
            server_port: 443,
            username: 'alice',
            password: 'naive-secret',
            quic: true,
            tls: {
              enabled: true,
              server_name: 'naive.example.com',
            },
          },
        ],
      });
  }
);
