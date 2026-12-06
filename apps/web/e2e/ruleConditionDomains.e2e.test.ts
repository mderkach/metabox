import { RULE_EDIT_NS } from '../src/features/Rule/RuleEdit/i18n/RuleEdit.namespace.generated.ts';
import type { ConnectionsSnapshotWire } from '../src/shared/api/daemon.generated.ts';
import { E2E_TAG, expect, test, translate } from './fixtures/index.ts';

const RULE_INDEX = 16;
const CONDITION = 'domain_suffix';
const VIDEO = 'video.cdn.example.org';
const AUDIO = 'audio.cdn.example.org';
const LIVE = 'live.cdn.example.org';
const LONG = 'media.international-delivery-international-delivery-singapore.cdn.example.org';
const BOUND = 50;
const EXTRA_HOSTS = 10;
const FIXTURE_START = Date.parse('2026-01-01T00:00:00Z');
const SNAPSHOT_STEP_MS = 1000;
const TOUCH_TARGET = 44;
const MIN_VISIBLE = 3;

const STREAM_FIXTURE = `(initial) => {
  let seq = 0;
  let snapshot = initial;
  const sources = new Set();
  const push = () => {
    const event = new MessageEvent('connections', {
      data: JSON.stringify({ topic: 'connections', seq: ++seq, data: snapshot }),
    });
    for (const source of sources) source.dispatchEvent(event);
  };
  globalThis.ruleDomainStream = {
    opens: 0,
    replace(next) { snapshot = next; push(); },
  };
  const Native = globalThis.EventSource;
  globalThis.EventSource = new Proxy(Native, {
    construct(target, args) {
      if (new URL(args[0], location.origin).pathname !== '/api/events') {
        return new target(...args);
      }
      const stream = new EventTarget();
      stream.readyState = Native.OPEN;
      stream.close = () => { stream.readyState = Native.CLOSED; sources.delete(stream); };
      sources.add(stream);
      globalThis.ruleDomainStream.opens++;
      setTimeout(() => { stream.dispatchEvent(new Event('open')); push(); });
      return stream;
    },
  });
}`;

const VISIBLE_OPTIONS = `(list) => {
  const popup = list.parentElement?.getBoundingClientRect();
  if (popup === undefined) return 0;
  return Array.from(list.querySelectorAll('[role=option]')).filter((item) => {
    const r = item.getBoundingClientRect();
    return r.height >= ${String(TOUCH_TARGET)} && r.top >= popup.top && r.bottom <= popup.bottom &&
      item.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }).length;
}`;

function snapshot(hosts: readonly string[]): ConnectionsSnapshotWire {
  return {
    connections: hosts.map((host, index) => ({
      id: host,
      host: `${host}:443`,
      network: 'tcp',
      source: '192.0.2.10',
      rule: '',
      action: 'route(direct)',
      final: true,
      chain: ['direct'],
      upload: 256,
      download: 512,
      started_at: new Date(FIXTURE_START - index * SNAPSHOT_STEP_MS).toISOString(),
    })),
    upload_total: 0,
    download_total: 0,
    memory: 0,
  };
}

const FILLED = snapshot([
  VIDEO,
  VIDEO.toUpperCase(),
  AUDIO,
  LONG,
  ...Array.from({ length: BOUND + EXTRA_HOSTS }, (_, index) => `host-${String(index)}.example.net`),
]);

for (const mode of ['desktop', 'phone'] as const) {
  test.describe(`domain suggestions on ${mode}`, () => {
    const phone = mode === 'phone';

    test.use({
      viewport: phone ? { width: 375, height: 812 } : { width: 1440, height: 900 },
      hasTouch: phone,
      isMobile: phone,
    });

    test(
      'opens one stream directly from the editor and suggests full hosts in both fields',
      { tag: E2E_TAG.Mock },
      async ({ page, configPage }) => {
        await page.addInitScript({ content: `(${STREAM_FIXTURE})(${JSON.stringify(FILLED)})` });
        await page.goto(`/config?rule=${String(RULE_INDEX)}`);
        const suffix = configPage.conditionField(CONDITION);
        const suggestions = configPage.conditionSuggestions(CONDITION);
        if (phone) await suffix.tap();
        else await suffix.click();

        await expect(suggestions.getByRole('option')).toHaveCount(BOUND);
        await expect(suggestions.getByRole('option', { name: VIDEO, exact: true })).toHaveCount(1);
        await expect(suggestions.getByRole('option', { name: LONG, exact: true })).toHaveCount(1);

        if (phone) {
          const listId = await suggestions.getAttribute('id');
          await expect
            .poll(async () =>
              page.evaluate<number>(`(${VISIBLE_OPTIONS})(document.getElementById(${JSON.stringify(listId)}))`)
            )
            .toBeGreaterThanOrEqual(MIN_VISIBLE);
        }

        await suffix.fill('video.cdn');
        await suffix.press('ArrowDown');
        const highlighted = await suffix.getAttribute('aria-activedescendant');
        expect(highlighted).toBeTruthy();
        await page.evaluate(`globalThis.ruleDomainStream.replace(${JSON.stringify(snapshot([LIVE, AUDIO]))})`);
        await expect(suffix).toHaveValue('video.cdn');
        await expect(suffix).toHaveAttribute('aria-activedescendant', highlighted ?? '');
        await expect(suggestions.getByRole('option', { name: VIDEO, exact: true })).toBeVisible();

        const video = suggestions.getByRole('option', { name: VIDEO, exact: true });
        if (phone) await video.tap();
        else await suffix.press('Enter');
        await expect(suggestions.getByRole('option', { name: VIDEO, exact: true })).toBeHidden();
        if (await suggestions.isVisible()) await suffix.press('Escape');
        await expect(configPage.conditionChips(CONDITION)).toContainText(VIDEO);

        const add = page.getByRole('combobox', { name: translate(RULE_EDIT_NS, 'field.conditions.add') });
        if (phone) await add.tap();
        else await add.press('ArrowDown');
        const domainOption = page.getByRole('option', {
          name: translate(RULE_EDIT_NS, 'condition.domain.label'),
          exact: true,
        });
        if (phone) await domainOption.tap();
        else await domainOption.click();
        const domain = configPage.conditionField('domain');
        const exact = configPage.conditionSuggestions('domain');
        const live = exact.getByRole('option', { name: LIVE, exact: true });
        await expect(async () => {
          await domain.blur();
          await domain.focus();
          await expect(live).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 10_000 });
        await expect(exact.getByRole('option', { name: VIDEO, exact: true })).toBeHidden();

        if (phone) await live.tap();
        else await live.click();
        if (await exact.isVisible()) await domain.press('Escape');
        await expect(configPage.conditionChips('domain')).toContainText(LIVE);
        expect(await page.evaluate<number>('globalThis.ruleDomainStream.opens')).toBe(1);
        expect(await page.evaluate<boolean>('document.documentElement.scrollWidth > window.innerWidth')).toBe(false);
        await expect(page.getByText(translate(RULE_EDIT_NS, 'field.conditions.domainHint')).first()).toBeVisible();
      }
    );
  });
}
