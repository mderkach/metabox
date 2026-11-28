import { describe, expect, it } from 'vitest';

import { toOverviewModeEffect } from '../model/Overview.mode';

describe('Overview routing mode effect', () => {
  const direct = { type: 'direct', tag: 'direct' };
  const proxy = { type: 'socks', tag: 'proxy' };
  const modeRule = { clash_mode: 'Direct', outbound: 'direct' };

  function effect(rules: Record<string, unknown>[], outbounds: Record<string, unknown>[] = [direct, proxy]) {
    return toOverviewModeEffect(JSON.stringify({ route: { rules }, outbounds }), 'direct');
  }

  it('recognizes a mode-only catchall after DNS and an earlier rule using the same outbound', () => {
    expect(
      effect([
        { action: 'sniff' },
        { protocol: 'dns', action: 'hijack-dns' },
        { domain: ['lan.example'], outbound: 'direct' },
        modeRule,
        { outbound: 'proxy' },
      ])
    ).toEqual({ kind: 'direct' });
  });

  it('shows a conditional route or a detoured outbound without claiming direct access', () => {
    expect(effect([{ ...modeRule, domain_suffix: ['example.com'] }])).toEqual({ kind: 'conditional' });
    expect(effect([modeRule], [{ ...direct, detour: proxy.tag }, proxy])).toEqual({
      kind: 'via',
      outbound: direct.tag,
    });
  });

  it('does not claim that a later mode rule takes precedence over existing rules', () => {
    expect(effect([{ domain: ['a.example'], outbound: 'proxy' }, modeRule])).toEqual({ kind: 'unknown' });
    expect(effect([{ outbound: 'proxy' }, modeRule])).toEqual({ kind: 'unknown' });
    expect(effect([{ action: 'hijack-dns' }, modeRule])).toEqual({ kind: 'unknown' });
  });
});
