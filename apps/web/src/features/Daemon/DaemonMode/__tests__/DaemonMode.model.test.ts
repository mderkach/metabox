import i18next from 'i18next';
import { describe, expect, it } from 'vitest';

import { SHARED_NS } from '@shared/i18n';

import {
  hasClashModeRules,
  resolveDefaultClashMode,
  toClashModeEffect,
  toClashModeTarget,
} from '../model/DaemonMode.model';
import { toClashModeLabels } from '../ui/DaemonMode.labels';

describe('DaemonMode model', () => {
  const direct = { type: 'direct', tag: 'direct' };
  const proxy = { type: 'selector', tag: 'proxy' };
  const office = { type: 'vless', tag: 'office' };
  const modeRule = { clash_mode: 'Direct', outbound: 'direct' };

  function config(
    rules: Record<string, unknown>[],
    outbounds: Record<string, unknown>[] = [direct, proxy, office],
    extra: Record<string, unknown> = {}
  ) {
    return JSON.stringify({ route: { rules }, outbounds, ...extra });
  }

  it('detects clash_mode rules in route rules, DNS rules, and nested logical rules', () => {
    expect(hasClashModeRules(config([{ domain: ['a.example'], outbound: 'proxy' }]))).toBe(false);
    expect(hasClashModeRules(config([modeRule]))).toBe(true);
    expect(
      hasClashModeRules(config([{ type: 'logical', mode: 'and', rules: [{ clash_mode: 'Work' }], outbound: 'office' }]))
    ).toBe(true);
    expect(
      hasClashModeRules(config([], [direct], { dns: { rules: [{ clash_mode: 'Direct', server: 'dns-direct' }] } }))
    ).toBe(true);
    expect(
      hasClashModeRules(
        config([], [direct], {
          dns: { rules: [{ type: 'logical', mode: 'or', rules: [{ clash_mode: 'SafeDns' }], server: 'dns-remote' }] },
        })
      )
    ).toBe(true);
  });

  it('resolves the default mode from experimental.clash_api.default_mode or falls back to Rule', () => {
    expect(resolveDefaultClashMode(config([modeRule]), ['Rule', 'Direct'])).toBe('Rule');
    expect(
      resolveDefaultClashMode(config([modeRule], [direct], { experimental: { clash_api: { default_mode: '' } } }), [
        'Rule',
        'Direct',
      ])
    ).toBe('Rule');
    expect(
      resolveDefaultClashMode(
        config([modeRule], [direct], { experimental: { clash_api: { default_mode: 'office' } } }),
        ['Rule', 'Office', 'Direct']
      )
    ).toBe('Office');
    expect(
      resolveDefaultClashMode(config([modeRule], [direct], { experimental: { clash_api: { default_mode: 42 } } }), [
        'Rule',
        'Direct',
      ])
    ).toBeNull();
  });

  it('recognizes a mode-only catchall after DNS and an earlier rule using the same outbound', () => {
    expect(
      toClashModeEffect(
        config([
          { action: 'sniff' },
          { protocol: 'dns', action: 'hijack-dns' },
          { domain: ['lan.example'], outbound: 'direct' },
          modeRule,
          { outbound: 'proxy' },
        ]),
        'direct'
      )
    ).toEqual({ kind: 'direct' });
  });

  it('shows a conditional route or a detoured outbound without claiming direct access', () => {
    expect(toClashModeEffect(config([{ ...modeRule, domain_suffix: ['example.com'] }]), 'direct')).toEqual({
      kind: 'conditional',
    });
    expect(toClashModeEffect(config([modeRule], [{ ...direct, detour: proxy.tag }, proxy]), 'direct')).toEqual({
      kind: 'via',
      outbound: direct.tag,
    });
  });

  it('does not claim that a later mode rule takes precedence over existing rules', () => {
    expect(toClashModeEffect(config([{ domain: ['a.example'], outbound: 'proxy' }, modeRule]), 'direct')).toEqual({
      kind: 'unknown',
    });
    expect(toClashModeEffect(config([{ outbound: 'proxy' }, modeRule]), 'direct')).toEqual({ kind: 'unknown' });
    expect(toClashModeEffect(config([{ action: 'hijack-dns' }, modeRule]), 'direct')).toEqual({ kind: 'unknown' });
  });

  it('labels each mode by where its rules lead and keeps the name when no single outbound applies', () => {
    const text = config([
      { domain: ['lan.example'], outbound: 'direct' },
      { clash_mode: 'Direct', outbound: 'direct' },
      { clash_mode: 'Global', outbound: 'proxy' },
      { clash_mode: 'Mixed', domain_suffix: ['a.example'], outbound: 'proxy' },
      { clash_mode: 'Mixed', domain_suffix: ['b.example'], outbound: 'office' },
      { clash_mode: 'Work', domain_suffix: ['corp.example'], outbound: 'office' },
    ]);

    expect(toClashModeTarget(text, 'Rule')).toEqual({ kind: 'rules' });
    expect(toClashModeTarget(text, 'Direct')).toEqual({ kind: 'allDirect' });
    expect(toClashModeTarget(text, 'Global')).toEqual({ kind: 'allProxy', outbound: 'proxy' });
    expect(toClashModeTarget(text, 'Work')).toEqual({ kind: 'conditionalProxy', outbound: 'office' });
    expect(toClashModeTarget(text, 'Mixed')).toEqual({ kind: 'named' });

    const tRu = i18next.getFixedT('ru', SHARED_NS);
    const ruLabels = toClashModeLabels(tRu, ['Rule', 'Global', 'Direct', 'Work', 'Mixed'], text);
    expect(ruLabels.get('Rule')).toBe('по правилам');
    expect(ruLabels.get('Direct')).toBe('весь трафик напрямую');
    expect(ruLabels.get('Global')).toBe('весь трафик через прокси «proxy»');
    expect(ruLabels.get('Work')).toBe('Work · через прокси «office»');
    expect(ruLabels.get('Mixed')).toBe('Mixed');

    const tEn = i18next.getFixedT('en', SHARED_NS);
    const enLabels = toClashModeLabels(tEn, ['Rule', 'Global', 'Direct', 'Mixed'], text);
    expect(enLabels.get('Rule')).toBe('by rules');
    expect(enLabels.get('Direct')).toBe('everything direct');
    expect(enLabels.get('Global')).toBe('everything through proxy “proxy”');
    expect(enLabels.get('Mixed')).toBe('Mixed');
  });

  it('disambiguates two different modes that route unconditionally to the same outbound', () => {
    const text = config([
      { clash_mode: 'Global', outbound: 'proxy' },
      { clash_mode: 'Alt', outbound: 'proxy' },
    ]);
    const tRu = i18next.getFixedT('ru', SHARED_NS);
    const labels = toClashModeLabels(tRu, ['Rule', 'Global', 'Alt'], text);

    expect(labels.get('Global')).toBe('Global · весь трафик через прокси «proxy»');
    expect(labels.get('Alt')).toBe('Alt · весь трафик через прокси «proxy»');
  });
});
