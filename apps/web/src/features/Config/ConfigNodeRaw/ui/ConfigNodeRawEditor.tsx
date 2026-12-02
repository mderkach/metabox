import type { JSONPath } from 'jsonc-parser';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { selectConfigCurrent, ConfigDocumentState, ConfigDocumentStore, findValue } from '@entities/Config';
import { SHARED_NS } from '@shared/i18n';
import { failureLine, parseJsonc } from '@shared/lib/jsonc';
import { JsonTextarea } from '@shared/ui';

/** Node indent: the same as in the config file on the device. */
const JSON_INDENT = 2;

function formatNode(node: unknown): string {
  return node === undefined ? '{}' : JSON.stringify(node, null, JSON_INDENT);
}

/**
 * Any config node as text. Parsed JSON goes into the draft as it is typed; only
 * a parse error stops the write: `sing-box check` decides validity. A node
 * missing at the path is created by the first parsed edit.
 */
export function ConfigNodeRawEditor({
  path,
  node,
  editorId,
  label,
}: {
  path: JSONPath;
  node: unknown;
  /** Field identifier: there are several nodes on the screen, so the id must be unique. */
  editorId: string;
  /** Accessible field name: the owner screen names the node. */
  label: string;
}) {
  const { t } = useTranslation(SHARED_NS);
  const edit = ConfigDocumentState.use.edit();
  const [text, setText] = useState(() => formatNode(node));
  const [prevNode, setPrevNode] = useState(node);
  const [failure, setFailure] = useState<{ line: number; reason: string } | null>(null);
  const errorId = `${editorId}-error`;
  const describedBy = failure !== null ? errorId : undefined;

  // Sync external edits (e.g. from Form) when the text editor has no parse error.
  if (prevNode !== node) {
    setPrevNode(node);

    if (failure === null) {
      const { value: parsed, failure: currentFailure } = parseJsonc(text);

      if (currentFailure === null && JSON.stringify(parsed) !== JSON.stringify(node)) {
        setText(formatNode(node));
      }
    }
  }

  const onChange = (next: string) => {
    setText(next);

    const { value: parsed, failure: parseFailure } = parseJsonc(next);

    if (parseFailure !== null) {
      setFailure({ line: failureLine(next, parseFailure), reason: parseFailure.text });

      return;
    }

    setFailure(null);

    if (
      JSON.stringify(parsed) !==
      JSON.stringify(findValue(selectConfigCurrent(ConfigDocumentStore.getState()) ?? '', path))
    ) {
      edit(path, parsed);
    }
  };

  return (
    <section className='flex flex-col gap-2'>
      <JsonTextarea
        id={editorId}
        label={label}
        value={text}
        invalid={failure !== null}
        describedBy={describedBy}
        onChange={onChange}
      />

      {/* Keeps its height while empty: the error comes and goes with typing. */}
      <p id={errorId} role='status' className='min-h-4 text-xs text-destructive'>
        {failure !== null && t('nodeEditor.notWritten', failure)}
      </p>
    </section>
  );
}
