import { describe, expect, it } from 'vitest';

import type { ConfigDocument } from '@entities/Config';

import { toSimpleRoutes } from '../model/SimpleRoutes.model';

type Outbounds = NonNullable<ConfigDocument['outbounds']>;

function outboundKeys(outbounds: Outbounds) {
  const config: ConfigDocument = { outbounds };
  return toSimpleRoutes(config, JSON.stringify(config), null).outboundEntries.map(({ key }) => key);
}

describe('Simple Routes outbound identity', () => {
  it('keeps keys attached to tagged outbounds when the list changes', () => {
    const direct = { type: 'direct', tag: 'direct' } as const;
    const office: Outbounds[number] = { type: 'selector', tag: 'office', outbounds: ['direct'] };
    const [directKey, officeKey] = outboundKeys([direct, office]);
    const other = { type: 'direct', tag: 'other' } as const;

    expect(outboundKeys([{ ...office, outbounds: ['other'] }, direct, other])).toEqual([
      officeKey,
      directKey,
      ...outboundKeys([other]),
    ]);
  });

  it('distinguishes duplicate and untagged imported outbounds', () => {
    const direct = { type: 'direct', tag: 'shared' } as const;
    const selector: Outbounds[number] = { type: 'selector', tag: 'shared', outbounds: ['direct'] };
    const untagged = { type: 'direct' } as const;
    const original = outboundKeys([direct, selector, untagged, untagged]);
    const [directKey, selectorKey, firstUntaggedKey, secondUntaggedKey] = original;

    expect(new Set(original).size).toBe(original.length);
    expect(outboundKeys([untagged, selector, direct, untagged])).toEqual([
      firstUntaggedKey,
      selectorKey,
      directKey,
      secondUntaggedKey,
    ]);
  });
});

describe('Simple Routes service check targets', () => {
  it('resolves unchanged and uniquely shifted rules against applied config, and marks edited or new rules as draft', () => {
    const appliedConfig: ConfigDocument = {
      route: {
        rule_set: [
          { type: 'local', tag: 'work', path: 'work.srs', format: 'binary' },
          { type: 'local', tag: 'media', path: 'media.srs', format: 'binary' },
        ],
        rules: [
          { action: 'sniff' },
          { rule_set: 'work', outbound: 'office' },
          { rule_set: 'media', outbound: 'proxy' },
        ],
      },
    };
    const draftConfig: ConfigDocument = {
      route: {
        rule_set: appliedConfig.route?.rule_set,
        rules: [
          { action: 'sniff' },
          { domain: ['added.example'], outbound: 'direct' },
          { rule_set: 'work', outbound: 'direct' },
          { rule_set: 'media', outbound: 'proxy' },
        ],
      },
    };

    const appliedText = JSON.stringify(appliedConfig, null, 2);
    const draftText = JSON.stringify(draftConfig, null, 2);
    const model = toSimpleRoutes(draftConfig, draftText, appliedText, '"rev-1"');

    expect(model.checkTargets).toEqual([
      null,
      null,
      { kind: 'draft', service: 'work' },
      { kind: 'applied', appliedIndex: 2, service: 'media', etag: '"rev-1"' },
    ]);
  });

  it('marks service rules as draft when appliedText is null', () => {
    const config: ConfigDocument = {
      route: {
        rule_set: [{ type: 'local', tag: 'work', path: 'work.srs', format: 'binary' }],
        rules: [{ rule_set: 'work', outbound: 'office' }],
      },
    };
    const text = JSON.stringify(config, null, 2);
    expect(toSimpleRoutes(config, text, null, null).checkTargets).toEqual([{ kind: 'draft', service: 'work' }]);
  });
});
