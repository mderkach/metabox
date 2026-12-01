import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  selectConfigCurrent,
  ConfigDocumentState,
  ConfigDocumentStore,
  findValue,
  ruleNodePath,
} from '@entities/Config';
import { checkRuleNode } from '@entities/Rule';
import { SHARED_NS } from '@shared/i18n';
import { failureLine, parseJsonc } from '@shared/lib/jsonc';
import { Alert, AlertDescription, AlertTitle, JsonTextarea } from '@shared/ui';

import { RULE_RAW_NS } from '../i18n/RuleRaw.namespace.generated';

/** Node indent: the same as in the config file on the device. */
const JSON_INDENT = 2;

/**
 * A rule node as text. Parsed JSON goes into the draft as it is typed; only a
 * parse error stops the write, a schema remark is a warning: `sing-box check`
 * decides validity.
 */
export function RuleRawEditor({ index, node }: { index: number; node: unknown }) {
  const { t } = useTranslation(RULE_RAW_NS);
  const edit = ConfigDocumentState.use.edit();
  const [text, setText] = useState(() => JSON.stringify(node, null, JSON_INDENT));
  const [prevNode, setPrevNode] = useState(node);
  const [failure, setFailure] = useState<{ line: number; reason: string } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const errorId = `rule-raw-${String(index)}-error`;
  const warningId = `rule-raw-${String(index)}-warning`;
  const describedBy =
    [failure !== null ? errorId : null, warning !== null ? warningId : null].filter(Boolean).join(' ') || undefined;

  // Sync external edits (e.g. from Form) when the text editor has no parse error.
  if (prevNode !== node) {
    setPrevNode(node);

    if (failure === null) {
      const { value: parsed, failure: currentFailure } = parseJsonc(text);

      if (currentFailure === null && JSON.stringify(parsed) !== JSON.stringify(node)) {
        setText(JSON.stringify(node, null, JSON_INDENT));
        setWarning(null);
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

    const issues = checkRuleNode(parsed);

    setWarning(issues.length === 0 ? null : issues.join('\n'));

    const path = ruleNodePath(index);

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
        id={`rule-raw-${String(index)}`}
        label={t('editor.label', { index })}
        value={text}
        invalid={failure !== null}
        describedBy={describedBy}
        onChange={onChange}
      />

      {/* Keeps its height while empty: the error comes and goes with typing. */}
      <p id={errorId} role='status' className='min-h-4 text-xs text-destructive'>
        {failure !== null && t('nodeEditor.notWritten', { ns: SHARED_NS, ...failure })}
      </p>

      {warning !== null && (
        <Alert id={warningId}>
          <AlertTitle>{t('unknownNode')}</AlertTitle>
          <AlertDescription>
            <pre className='font-mono text-xs whitespace-pre-wrap'>{warning}</pre>
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
