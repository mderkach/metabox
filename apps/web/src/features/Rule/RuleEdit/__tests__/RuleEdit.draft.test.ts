import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigDocumentStore, readRules, selectConfigCurrent, selectConfigStale } from '@entities/Config';
import { toRuleRowsFromNodes } from '@entities/Rule';

import { toRuleEditValues, writeRuleEdit } from '../model/RuleEdit.model';
import { RULE_ACTION, RuleEditAdapterSchema } from '../model/RuleEdit.schema';
import { loadRule } from './RuleEditForm.fixture';

function confirmReject() {
  const rule = loadRule({ domain: ['example.com'], outbound: 'proxy' });
  const document = ConfigDocumentStore.getState();
  const priorDraft = document.applied?.replace(
    '"outbound": "proxy"',
    '// Keep this comment\n        "outbound": "proxy"'
  );
  if (priorDraft === undefined) throw new Error('Expected a config before editing');

  document.replace(priorDraft);
  document.edit(['log', 'level'], 'debug');
  const before = ConfigDocumentStore.getState().draft;
  const values = { ...toRuleEditValues(rule), action: RULE_ACTION.Reject };
  const onRemoval = vi.fn<(undo: () => boolean) => void>();

  writeRuleEdit(rule.index, RuleEditAdapterSchema.parse(values), values, true, { onActionFieldsRemoved: onRemoval });

  const undo = onRemoval.mock.calls.at(0)?.[0];
  if (undo === undefined) throw new Error('Expected the destructive edit to offer Undo');

  return { before, undo };
}

describe('rule draft publications', () => {
  afterEach(() => {
    ConfigDocumentStore.getState().reset();
  });

  it('publishes the new action and removal of the previous outbound together', () => {
    const rule = loadRule({ domain: ['example.com'], outbound: 'proxy' });
    const values = { ...toRuleEditValues(rule), action: RULE_ACTION.Reject, outbound: '' };
    const published: unknown[] = [];
    const unsubscribe = ConfigDocumentStore.subscribe((state) => {
      published.push(readRules(selectConfigCurrent(state) ?? '')[0]);
    });
    try {
      writeRuleEdit(rule.index, RuleEditAdapterSchema.parse(values), values, true);
      expect(published).toEqual([{ domain: ['example.com'], action: 'reject' }]);
    } finally {
      unsubscribe();
    }
  });

  it('undo restores exact rule text and keeps earlier draft edits', () => {
    const { before, undo } = confirmReject();

    expect(ConfigDocumentStore.getState().draft).not.toBe(before);
    expect(undo()).toBe(true);
    expect(ConfigDocumentStore.getState().draft).toBe(before);
  });

  it.each([false, true])('undo restores the draft and its base after a return to applied text (stale: %s)', (stale) => {
    loadRule({ domain: ['example.com'], action: 'reject' });
    const document = ConfigDocumentStore.getState();
    const applied = document.applied;
    if (applied === null) throw new Error('Expected an applied reject rule');

    const before = applied.replace('"action": "reject"', '"action": "route",\n        "outbound": "proxy"');
    if (stale) document.load(before.replace('"outbound": "proxy"', '"outbound": "direct"'));
    document.replace(before);
    if (stale) document.load(applied);
    const base = ConfigDocumentStore.getState().draftBase;

    const rule = toRuleRowsFromNodes(readRules(before)).at(0);
    if (rule === undefined) throw new Error('Expected a route rule in the draft');

    const values = { ...toRuleEditValues(rule), action: RULE_ACTION.Reject };
    const onRemoval = vi.fn<(undo: () => boolean) => void>();

    writeRuleEdit(rule.index, RuleEditAdapterSchema.parse(values), values, true, { onActionFieldsRemoved: onRemoval });

    expect(ConfigDocumentStore.getState().draft).toBeNull();
    expect(onRemoval.mock.calls.at(0)?.[0]()).toBe(true);
    expect(ConfigDocumentStore.getState()).toMatchObject({ draft: before, draftBase: base });
    expect(selectConfigStale(ConfigDocumentStore.getState())).toBe(stale);
  });

  it('undo cannot overwrite a later config edit', () => {
    const { undo } = confirmReject();
    ConfigDocumentStore.getState().edit(['log', 'level'], 'info');
    const later = ConfigDocumentStore.getState().draft;

    expect(undo()).toBe(false);
    expect(ConfigDocumentStore.getState().draft).toBe(later);
  });
});
