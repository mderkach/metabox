import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentState, findValue, readRuleSets, useConfigCurrent } from '@entities/Config';

import { RuleSetEditForm } from '../ui/RuleSetEditForm';

const URL_WITH_TOKEN = 'https://lists.example.com/private/ads.srs?token=s3cret';

const TEXT = `{
  "route": {
    "rule_set": [
      { "type": "local", "tag": "own", "path": "rule-sets/own.json" },
      {
        "type": "remote",
        // реклама
        "tag": "ads",
        "url": "${URL_WITH_TOKEN}",
        "update_interval": "1d",
        "http_client": "default"
      }
    ]
  }
}`;

const INDEX = 1;

function node(): Record<string, unknown> {
  const value: unknown = readRuleSets(TEXT)[INDEX];

  if (typeof value !== 'object' || value === null) {
    throw new Error('[TEST] в фикстуре нет сета');
  }

  return { ...value };
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

function changedLines(before: string, after: string): string[] {
  const lines = before.split('\n');

  return after.split('\n').filter((line, index) => line !== lines[index]);
}

function renderForm(onDone = vi.fn<() => void>()) {
  render(
    <RuleSetEditForm index={INDEX} node={node()} takenTags={['own', 'ads']} outbounds={['direct']} onDone={onDone} />
  );

  return onDone;
}

describe('rule set edit form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('hides the address after the host and reveals it with a button', async () => {
    const user = userEvent.setup();

    renderForm();

    const url = screen.getByRole('textbox', { name: 'Адрес скачивания' });

    expect(url).toHaveValue('https://lists.example.com/••••••');

    await user.click(screen.getByRole('button', { name: 'Показать Адрес скачивания' }));

    expect(url).toHaveValue(URL_WITH_TOKEN);
  });

  it('shows a public address without userinfo or query in full, editable at once', () => {
    const open = 'https://lists.example.com/rules/ads.srs';

    render(
      <RuleSetEditForm
        index={INDEX}
        node={{ type: 'remote', tag: 'ads', url: open }}
        takenTags={['own', 'ads']}
        outbounds={['direct']}
        onDone={vi.fn<() => void>()}
      />
    );

    const url = screen.getByRole('textbox', { name: 'Адрес скачивания' });

    expect(url).toHaveValue(open);
    expect(url).not.toHaveAttribute('readonly');
  });

  it('a tag edit goes into the draft as typed: one line changes, the full address and foreign fields remain', async () => {
    const user = userEvent.setup();

    renderForm();

    await user.clear(screen.getByLabelText('Имя'));
    await user.type(screen.getByLabelText('Имя'), 'ads-new');

    await waitFor(() => {
      expect(changedLines(TEXT, draft())).toEqual(['        "tag": "ads-new",']);
    });
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'url'])).toBe(URL_WITH_TOKEN);
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'http_client'])).toBe('default');
    expect(draft()).toContain('// реклама');
  });

  it('writes the new address in full', async () => {
    const user = userEvent.setup();

    renderForm();

    await user.click(screen.getByRole('button', { name: 'Показать Адрес скачивания' }));
    await user.clear(screen.getByRole('textbox', { name: 'Адрес скачивания' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Адрес скачивания' }),
      'https://cdn.example.com/a/ads.srs?key=k'
    );

    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX, 'url'])).toBe('https://cdn.example.com/a/ads.srs?key=k');
    });
  });

  it('does not write a tag taken by another rule set and says why', async () => {
    const user = userEvent.setup();

    renderForm();

    await user.clear(screen.getByLabelText('Имя'));
    await user.type(screen.getByLabelText('Имя'), 'own');

    expect(await screen.findByText('такое имя уже использует сет правил или подписка')).toBeInTheDocument();
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'tag'])).not.toBe('own');
  });

  it('a cleared address is not saved, not even on leaving the field', async () => {
    const user = userEvent.setup();

    renderForm();

    await user.click(screen.getByRole('button', { name: 'Показать Адрес скачивания' }));
    await user.clear(screen.getByRole('textbox', { name: 'Адрес скачивания' }));
    await user.tab();

    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('drops an explicit format the new address contradicts once focus leaves the form', async () => {
    const user = userEvent.setup();
    const own = 'https://lists.example.com/ads';

    ConfigDocumentState.getState().load(
      `{"route":{"rule_set":[{"type":"local","tag":"own","path":"p"},{"type":"remote","tag":"ads","format":"binary","url":"${own}"}]}}`
    );
    render(
      <RuleSetEditForm
        index={INDEX}
        node={{ type: 'remote', tag: 'ads', format: 'binary', url: own }}
        takenTags={['own', 'ads']}
        outbounds={['direct']}
        onDone={vi.fn<() => void>()}
      />
    );

    const url = screen.getByRole('textbox', { name: 'Адрес скачивания' });

    await user.clear(url);
    await user.type(url, 'https://lists.example.com/ads.json');
    await user.click(document.body);

    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX, 'url'])).toBe('https://lists.example.com/ads.json');
    });
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'format'])).toBeUndefined();
  });

  it('keeps an explicit format the address agrees with', async () => {
    const user = userEvent.setup();
    const own = 'https://lists.example.com/ads.srs';

    ConfigDocumentState.getState().load(
      `{"route":{"rule_set":[{"type":"local","tag":"own","path":"p"},{"type":"remote","tag":"ads","format":"binary","url":"${own}"}]}}`
    );
    render(
      <RuleSetEditForm
        index={INDEX}
        node={{ type: 'remote', tag: 'ads', format: 'binary', url: own }}
        takenTags={['own', 'ads']}
        outbounds={['direct']}
        onDone={vi.fn<() => void>()}
      />
    );

    await user.type(screen.getByLabelText('Имя'), '-2');
    await user.click(document.body);

    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX, 'tag'])).toBe('ads-2');
    });
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'format'])).toBe('binary');
  });

  it('"Done" closes the form', async () => {
    const user = userEvent.setup();
    const onDone = renderForm();

    await user.click(screen.getByRole('button', { name: 'Готово' }));

    expect(onDone).toHaveBeenCalledOnce();
  });
});

function LiveRuleSetForm() {
  const text = useConfigCurrent();
  const current: unknown = readRuleSets(text ?? '')[INDEX];

  if (typeof current !== 'object' || current === null) throw new Error('Missing rule set');

  return (
    <RuleSetEditForm
      index={INDEX}
      node={{ ...current }}
      takenTags={['own', 'ads']}
      outbounds={['direct']}
      onDone={() => {}}
    />
  );
}

describe('rule set form document synchronization', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('discards form values with the draft and does not restore them on the next edit', async () => {
    const user = userEvent.setup();

    render(<LiveRuleSetForm />);
    await user.clear(screen.getByLabelText('Имя'));
    await user.type(screen.getByLabelText('Имя'), 'ads-new');
    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX, 'tag'])).toBe('ads-new');
    });

    act(() => {
      ConfigDocumentState.getState().discard();
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Имя')).toHaveValue('ads');
    });
    expect(screen.getByRole('button', { name: 'Ещё настройки' })).toHaveAttribute('aria-expanded', 'true');
    await user.clear(screen.getByLabelText('Интервал обновления'));
    await user.type(screen.getByLabelText('Интервал обновления'), '2d');
    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX, 'update_interval'])).toBe('2d');
    });
    expect(findValue(draft(), ['route', 'rule_set', INDEX, 'tag'])).toBe('ads');
  });

  it('pulls a replacement device node into the mounted form', async () => {
    render(<LiveRuleSetForm />);

    act(() => {
      ConfigDocumentState.getState().load(TEXT.replace('"tag": "ads"', '"tag": "fresh"'));
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Имя')).toHaveValue('fresh');
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });
});

describe('deprecated rule-set download outbound', () => {
  const path = ['route', 'rule_set', INDEX, 'download_detour'];

  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('does not offer an absent old download outbound', async () => {
    const user = userEvent.setup();
    ConfigDocumentState.getState().load(TEXT);
    render(<LiveRuleSetForm />);

    await user.click(screen.getByRole('button', { name: 'Ещё настройки' }));

    expect(screen.queryByLabelText('Выход для скачивания')).not.toBeInTheDocument();
  });

  it('preserves an explicitly empty value and removes its key on request', async () => {
    const user = userEvent.setup();
    ConfigDocumentState.getState().load(TEXT.replace('"http_client": "default"', '"download_detour": ""'));
    render(<LiveRuleSetForm />);

    expect(screen.getByLabelText('Выход для скачивания')).toHaveValue('');
    expect(screen.getByText('Устарело')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Имя'), '-new');
    expect(findValue(draft(), path)).toBe('');

    await user.click(screen.getByRole('button', { name: 'Удалить «Выход для скачивания»' }));
    expect(findValue(draft(), path)).toBeUndefined();
    expect(screen.getByLabelText('Имя')).toHaveValue('ads-new');
    expect(screen.getByLabelText('Имя')).toHaveFocus();
    expect(screen.queryByLabelText('Выход для скачивания')).not.toBeInTheDocument();
  });

  it('reports specific URL errors, blocks http_client conflict with download_detour, and preserves inline http_client options', async () => {
    const user = userEvent.setup();
    const textWithInline = `{"route":{"rule_set":[{"type":"local","tag":"own","path":"p"},{"type":"remote","tag":"ads","url":"https://lists.example.com/ads.srs","format":"source","http_client":{"detour":"direct","connect_timeout":"5s"},"initial_path":"/etc/metabox/ads.srs"}]}}`;

    ConfigDocumentState.getState().load(textWithInline);
    render(
      <RuleSetEditForm
        index={INDEX}
        node={{
          type: 'remote',
          tag: 'ads',
          url: 'https://lists.example.com/ads.srs',
          format: 'source',
          http_client: { detour: 'direct', connect_timeout: '5s' },
          initial_path: '/etc/metabox/ads.srs',
        }}
        takenTags={['own', 'ads']}
        outbounds={['direct', 'proxy']}
        httpClients={['corp']}
        onDone={vi.fn<() => void>()}
      />
    );

    expect(screen.getByRole('button', { name: 'Ещё настройки' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Формат')).toBeInTheDocument();
    expect(screen.getByLabelText('HTTP-клиент')).toHaveValue('direct');
    expect(screen.getByLabelText('Начальный файл')).toHaveValue('/etc/metabox/ads.srs');

    const urlInput = screen.getByRole('textbox', { name: 'Адрес скачивания' });
    await user.clear(urlInput);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('без адреса скачивать нечего');
    });

    await user.type(urlInput, 'ftp://bad.example.com/list.srs');
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('адрес начинается с http:// или https://');
    });
  });

  it('prevents setting http_client while deprecated download_detour is still present', async () => {
    const user = userEvent.setup();
    ConfigDocumentState.getState().load(TEXT.replace('"http_client": "default"', '"download_detour": "direct"'));
    render(<LiveRuleSetForm />);

    const client = screen.getByLabelText('HTTP-клиент');
    await user.type(client, 'direct');
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('сначала удалите устаревшее поле download_detour');
    });
  });

  it('opens the collapsed HTTP client field from download_detour help without modifying the draft', async () => {
    const user = userEvent.setup();
    const source = `{"route":{"rule_set":[{"type":"local","tag":"own","path":"p"},{"type":"remote","tag":"ads","url":"https://lists.example.com/ads.srs","download_detour":"direct"}]}}`;

    ConfigDocumentState.getState().load(source);
    render(
      <RuleSetEditForm
        index={INDEX}
        node={{ type: 'remote', tag: 'ads', url: 'https://lists.example.com/ads.srs', download_detour: 'direct' }}
        takenTags={['own', 'ads']}
        outbounds={['direct']}
        onDone={vi.fn<() => void>()}
      />
    );

    expect(screen.queryByLabelText('HTTP-клиент')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Справка о поле «Выход для скачивания»' }));
    expect(await screen.findByText('http_client')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Открыть настройки HTTP-клиента' }));

    const client = await screen.findByLabelText('HTTP-клиент');

    await waitFor(() => {
      expect(client).toHaveFocus();
    });
    expect(ConfigDocumentState.getState().draft).toBeNull();
  });

  it('recovers from a URL scheme error and writes http_client detour to the draft', async () => {
    const user = userEvent.setup();
    const initial = `{"route":{"rule_set":[{"type":"local","tag":"own","path":"p"},{"type":"remote","tag":"custom-list","url":"https://lists.example.net/list.srs","update_interval":"12h"}]}}`;
    ConfigDocumentState.getState().load(initial);
    function ReactiveFormWithProxy() {
      const current = useConfigCurrent() ?? initial;
      const currentSet = readRuleSets(current)[INDEX];
      const record = typeof currentSet === 'object' && currentSet !== null ? { ...currentSet } : {};
      return (
        <RuleSetEditForm
          index={INDEX}
          node={record}
          takenTags={['own', 'custom-list']}
          outbounds={['direct', 'proxy']}
          onDone={vi.fn<() => void>()}
        />
      );
    }
    render(<ReactiveFormWithProxy />);

    expect(screen.getByRole('button', { name: 'Ещё настройки' })).toHaveAttribute('aria-expanded', 'true');
    const urlInput = screen.getByRole('textbox', { name: 'Адрес скачивания' });
    await user.clear(urlInput);
    await user.type(urlInput, 'ftp://invalid.example.net/list.srs');
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('адрес начинается с http:// или https://');
    });

    await user.clear(urlInput);
    await user.type(urlInput, 'https://lists.example.net/list.srs');
    const client = screen.getByLabelText('HTTP-клиент');
    await user.clear(client);
    await user.type(client, 'proxy');
    await user.tab();

    await waitFor(() => {
      expect(findValue(draft(), ['route', 'rule_set', INDEX])).toEqual({
        type: 'remote',
        tag: 'custom-list',
        url: 'https://lists.example.net/list.srs',
        update_interval: '12h',
        http_client: { detour: 'proxy' },
      });
    });
  });
});
