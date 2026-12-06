import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ConfigDocumentState,
  CONFIG_SECTION,
  findValue,
  readSectionSettings,
  useConfigCurrent,
  type SettingsSection,
} from '@entities/Config';

import { ConfigSectionForm } from '../ui/ConfigSectionForm';

const TEXT = `{
  "dns": {
    "servers": [{ "type": "local", "tag": "local" }],
    // стратегия для всех серверов
    "strategy": "prefer_ipv4",
    "final": "local",
  },
  "route": {
    "rules": [{ "domain_suffix": ["example.com"], "outbound": "direct" }],
    "rule_set": [{ "type": "remote", "tag": "ads", "url": "https://example.com/ads.srs" }],
    "final": "direct",
    "auto_detect_interface": true,
    "default_mark": 255,
  },
}`;

function SettingsFromStore({ section }: { section: SettingsSection }) {
  const text = useConfigCurrent();
  const settings = useMemo(() => (text === null ? null : readSectionSettings(text, section)), [text, section]);

  return settings === null ? null : <ConfigSectionForm section={section} settings={settings} />;
}

function draft(): string {
  return ConfigDocumentState.getState().draft ?? '';
}

function changedLines(before: string, after: string): string[] {
  const lines = before.split('\n');

  return after.split('\n').filter((line, index) => line !== lines[index]);
}

describe('section scalars form', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(TEXT);
  });

  it('shows route scalars and does not show its lists', () => {
    render(<SettingsFromStore section={CONFIG_SECTION.Route} />);

    expect(screen.getByRole('textbox', { name: 'Выход по умолчанию' })).toHaveValue('direct');
    expect(screen.getByRole('switch', { name: 'Auto detect interface' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Default mark' })).toHaveValue('255');
    expect(screen.queryByText('rules')).not.toBeInTheDocument();
    expect(screen.queryByText('rule_set')).not.toBeInTheDocument();
  });

  it('a route.final edit changes one line and does not touch rules and rule sets', async () => {
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Route} />);
    await user.clear(screen.getByRole('textbox', { name: 'Выход по умолчанию' }));
    await user.type(screen.getByRole('textbox', { name: 'Выход по умолчанию' }), 'proxy');

    expect(changedLines(TEXT, draft())).toEqual(['    "final": "proxy",']);
    expect(findValue(draft(), ['route', 'rules', 0, 'outbound'])).toBe('direct');
    expect(findValue(draft(), ['route', 'rule_set', 0, 'tag'])).toBe('ads');
  });

  it('creates the dns section if it is not in the file', async () => {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load('{\n  "route": {}\n}');
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Dns} />);
    await user.click(screen.getByRole('button', { name: /^Ещё параметры/ }));
    await user.type(screen.getByRole('textbox', { name: 'DNS-сервер по умолчанию' }), 'local');

    await waitFor(() => {
      expect(findValue(draft(), ['dns', 'final'])).toBe('local');
    });
    expect(findValue(draft(), ['route'])).toEqual({});
  });
});

describe('dns.optimistic, a flag or an object', () => {
  const FLAG = `{
  "dns": {
    "servers": [{ "type": "local", "tag": "local" }],
    // отдавать устаревший ответ, пока идёт новый запрос
    "optimistic": true,
    "final": "local",
  },
}`;

  const OBJECT = `{
  "dns": {
    "optimistic": {
      // кэш дольше часа не отдаём
      "enabled": true,
      "timeout": "1h",
    },
    "final": "local",
  },
}`;

  function load(text: string) {
    ConfigDocumentState.getState().reset();
    ConfigDocumentState.getState().load(text);
  }

  it('edits without JSON: a detail turns the flag into the object in place', async () => {
    load(FLAG);
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Dns} />);

    expect(screen.getByRole('switch', { name: 'Optimistic' })).toBeChecked();
    expect(screen.queryByRole('textbox', { name: 'Optimistic' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Подробнее: Optimistic' }));

    expect(findValue(draft() || FLAG, ['dns', 'optimistic'])).toBe(true);

    await user.type(screen.getByRole('textbox', { name: 'Timeout' }), '1h');
    await user.tab();

    await waitFor(() => {
      expect(findValue(draft(), ['dns', 'optimistic'])).toEqual({ enabled: true, timeout: '1h' });
    });
    expect(draft()).toContain('// отдавать устаревший ответ, пока идёт новый запрос');
    expect(findValue(draft(), ['dns', 'final'])).toBe('local');
  });

  it('switching off over the open details writes the flag, not an object', async () => {
    load(FLAG);
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Dns} />);
    await user.click(screen.getByRole('button', { name: 'Подробнее: Optimistic' }));
    await user.click(screen.getByRole('switch', { name: 'Optimistic' }));

    await waitFor(() => {
      expect(changedLines(FLAG, draft())).toEqual(['    "optimistic": false,']);
    });
  });

  it('an object in the file opens with its details and is edited by keys, keeping its comment', async () => {
    load(OBJECT);
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Dns} />);

    expect(screen.getByRole('textbox', { name: 'Timeout' })).toHaveValue('1h');

    await user.click(screen.getByRole('switch', { name: 'Optimistic' }));

    await waitFor(() => {
      expect(changedLines(OBJECT, draft())).toEqual(['      "enabled": false,']);
    });

    await user.clear(screen.getByRole('textbox', { name: 'Timeout' }));
    await user.tab();

    await waitFor(() => {
      expect(findValue(draft(), ['dns', 'optimistic'])).toEqual({ enabled: false });
    });
    expect(draft()).toContain('// кэш дольше часа не отдаём');
  });

  it('a reset removes the key whatever its form', async () => {
    load(OBJECT);
    const user = userEvent.setup();

    render(<SettingsFromStore section={CONFIG_SECTION.Dns} />);
    await user.click(screen.getByRole('button', { name: 'Сбросить Optimistic' }));
    await user.tab();

    await waitFor(() => {
      expect(findValue(draft(), ['dns'])).toEqual({ final: 'local' });
    });
  });
});

describe('deprecated section options', () => {
  beforeEach(() => {
    ConfigDocumentState.getState().reset();
  });

  it('keeps an explicitly empty nested old value and removes it on request', async () => {
    const user = userEvent.setup();
    const path = ['experimental', 'clash_api'];
    ConfigDocumentState.getState().load(
      JSON.stringify({
        experimental: { clash_api: { cache_file: '', default_mode: 'rule' } },
      })
    );

    render(<SettingsFromStore section={CONFIG_SECTION.Experimental} />);

    expect(screen.getByRole('textbox', { name: 'Cache file' })).toHaveValue('');
    expect(screen.getByText('Устарело')).toBeInTheDocument();
    const mode = screen.getByRole('textbox', { name: 'Default mode' });
    await user.clear(mode);
    await user.type(mode, 'direct');
    await user.tab();

    expect(findValue(draft(), path)).toEqual({ cache_file: '', default_mode: 'direct' });

    await user.click(screen.getByRole('button', { name: 'Удалить «Cache file»' }));

    expect(findValue(draft(), path)).toEqual({ default_mode: 'direct' });
    expect(screen.queryByRole('textbox', { name: 'Cache file' })).not.toBeInTheDocument();
  });

  it('removes an explicitly empty deprecated object without touching its section', async () => {
    const user = userEvent.setup();
    ConfigDocumentState.getState().load(JSON.stringify({ route: { geoip: {}, final: 'direct' } }));

    render(<SettingsFromStore section={CONFIG_SECTION.Route} />);

    const final = screen.getByRole('textbox', { name: 'Выход по умолчанию' });
    await user.clear(final);
    await user.type(final, 'proxy');
    await user.tab();

    expect(findValue(draft(), ['route'])).toEqual({ geoip: {}, final: 'proxy' });

    await user.click(screen.getByRole('button', { name: 'Удалить «Geoip»' }));
    expect(findValue(draft(), ['route'])).toEqual({ final: 'proxy' });
  });
});
