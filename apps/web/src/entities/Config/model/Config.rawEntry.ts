import type { JSONPath } from 'jsonc-parser';
import { useState } from 'react';

import { failureLine, parseJsonc } from '@shared/lib/jsonc';

import { findValue } from './Config.model';
import { diffNode } from './Config.patch';
import { selectConfigCurrent } from './Config.selectors';
import { ConfigDocumentState, ConfigDocumentStore } from './Config.store';

const JSON_INDENT = 2;

type RawEntryIssue = { kind: 'syntax'; line: number; reason: string } | { kind: 'conflict' };

interface RawEntryState {
  node: unknown;
  base: string | undefined;
  text: string;
  issue: RawEntryIssue | null;
  warning: string;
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

function readDraftEntry(path: JSONPath): unknown {
  return findValue(selectConfigCurrent(ConfigDocumentStore.getState()) ?? '', path);
}

export function useConfigRawEntry(
  path: JSONPath,
  node: unknown,
  check?: (entry: unknown) => readonly string[],
  preserveNodeText = false
) {
  const edit = ConfigDocumentState.use.edit();
  const editMany = ConfigDocumentState.use.editMany();
  const [entry, setEntry] = useState(() => entrySnapshot(node));

  if (entry.node !== node) {
    if (entry.issue === null && entry.base !== JSON.stringify(node)) {
      setEntry(entrySnapshot(node));
    } else {
      setEntry({ ...entry, node });
    }
  }

  function changeText(text: string, replace = false) {
    const { value, failure } = parseJsonc(text);

    if (failure !== null) {
      setEntry({
        ...entry,
        text,
        issue: { kind: 'syntax', line: failureLine(text, failure), reason: failure.text },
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

  function keepDraft() {
    setEntry(entrySnapshot(readDraftEntry(path)));
  }

  function replaceWithJson() {
    changeText(entry.text, true);
  }

  return {
    text: entry.text,
    syntax: entry.issue?.kind === 'syntax' ? entry.issue : null,
    conflict: entry.issue?.kind === 'conflict',
    warning: entry.warning,
    changeText,
    keepDraft,
    replaceWithJson,
  };
}
