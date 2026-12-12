import type { JSONPath } from 'jsonc-parser';
import { useMemo, useState } from 'react';

import { failureLine, parseJsonc } from '@shared/lib/jsonc';

import { findValue } from './Config.model';
import { diffNode } from './Config.patch';
import { findIntroducedMaskPlaceholders, maskJsoncText } from './Config.secrets';
import { selectConfigCurrent } from './Config.selectors';
import { ConfigDocumentState, ConfigDocumentStore } from './Config.store';

const JSON_INDENT = 2;

type RawEntryIssue =
  | { kind: 'syntax'; line: number; reason: string }
  | { kind: 'placeholder'; line: number }
  | { kind: 'conflict' };

interface RawEntryState {
  node: unknown;
  base: string | undefined;
  text: string;
  issue: RawEntryIssue | null;
  warning: string;
}

interface MaskSessionState {
  pathKey: string;
  revision: number;
  active: boolean;
  revealed: boolean;
  everHidden: boolean;
}

function entrySnapshot(node: unknown): RawEntryState {
  return {
    node,
    base: JSON.stringify(node),
    text: node === undefined ? '{}' : JSON.stringify(node, null, JSON_INDENT),
    issue: null,
    warning: '',
  };
}

function parsePathKey(key: string): JSONPath {
  const parsed: unknown = JSON.parse(key);
  if (!Array.isArray(parsed)) return [];

  return parsed.filter((item): item is string | number => typeof item === 'string' || typeof item === 'number');
}

function readDraftEntry(path: JSONPath): unknown {
  return findValue(selectConfigCurrent(ConfigDocumentStore.getState()) ?? '', path);
}

export function useConfigRawEntry(
  path: JSONPath,
  node: unknown,
  check?: (entry: unknown) => readonly string[],
  preserveNodeText = false,
  active = true
) {
  const edit = ConfigDocumentState.use.edit();
  const editMany = ConfigDocumentState.use.editMany();
  const revision = ConfigDocumentState.use.revision();
  const pathKey = JSON.stringify(path);
  const [entry, setEntry] = useState(() => entrySnapshot(node));
  const [session, setSession] = useState<MaskSessionState>({
    pathKey,
    revision,
    active,
    revealed: false,
    everHidden: false,
  });

  if (entry.node !== node) {
    if (entry.issue === null && entry.base !== JSON.stringify(node)) {
      setEntry(entrySnapshot(node));
    } else {
      setEntry({ ...entry, node });
    }
  }

  if (session.pathKey !== pathKey || session.revision !== revision) {
    setSession({
      pathKey,
      revision,
      active,
      revealed: false,
      everHidden: false,
    });
  } else if (session.active !== active) {
    setSession({
      ...session,
      active,
      revealed: active ? session.revealed : false,
    });
  }

  const projection = useMemo(() => maskJsoncText(entry.text, parsePathKey(pathKey)), [entry.text, pathKey]);

  if (projection.hasHiddenContent && !session.everHidden) {
    setSession((prev) => (prev.everHidden ? prev : { ...prev, everHidden: true }));
  }

  const isMasked = !session.revealed && projection.hasHiddenContent;

  function applyText(text: string, replace = false) {
    const { value, failure } = parseJsonc(text);

    if (failure !== null) {
      setEntry({
        ...entry,
        text,
        issue: { kind: 'syntax', line: failureLine(text, failure), reason: failure.text },
      });

      return;
    }

    const placeholders = findIntroducedMaskPlaceholders(text, entry.base ?? '{}', path);
    if (placeholders.length > 0) {
      setEntry({
        ...entry,
        text,
        issue: { kind: 'placeholder', line: placeholders[0].line },
      });

      return;
    }

    const currentValue = readDraftEntry(path);
    const current = JSON.stringify(currentValue);
    const candidate = JSON.stringify(value);

    // The buffer can outlive several form edits, so compare with its last synchronized value.
    if (!replace && current !== entry.base && candidate !== current) {
      setEntry({ ...entry, text, issue: { kind: 'conflict' } });

      return;
    }

    setEntry({ ...entry, base: candidate, text, issue: null, warning: check?.(value).join('\n') ?? '' });

    if (candidate !== current) {
      if (preserveNodeText) editMany(diffNode(path, currentValue, value, true));
      else edit(path, value);
    }
  }

  function changeText(text: string, replace = false) {
    if (isMasked) {
      return;
    }

    if (!session.revealed) {
      setSession((prev) => (prev.revealed ? prev : { ...prev, revealed: true }));
    }

    applyText(text, replace);
  }

  function keepDraft() {
    setEntry(entrySnapshot(readDraftEntry(path)));
    setSession((prev) => ({ ...prev, revealed: false }));
  }

  function replaceWithJson() {
    applyText(entry.text, true);
  }

  function toggleReveal() {
    setSession((prev) => ({ ...prev, revealed: !prev.revealed }));
  }

  return {
    text: isMasked ? projection.text : entry.text,
    readOnly: isMasked,
    maskedOffsets: isMasked ? projection.maskedOffsets : undefined,
    maskReason: projection.reason,
    hasHiddenContent: projection.hasHiddenContent,
    showSecretBar: projection.hasHiddenContent || session.everHidden,
    toggleReveal,
    syntax: entry.issue?.kind === 'syntax' ? entry.issue : null,
    placeholderLine: entry.issue?.kind === 'placeholder' ? entry.issue.line : null,
    conflict: entry.issue?.kind === 'conflict',
    warning: entry.warning,
    changeText,
    keepDraft,
    replaceWithJson,
  };
}
