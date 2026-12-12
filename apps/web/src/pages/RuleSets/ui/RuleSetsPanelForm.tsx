import { RuleSetCustomForm } from '@features/RuleSet/RuleSetCustom';
import { RuleSetAddForm, RuleSetEditForm } from '@features/RuleSet/RuleSetRemoteForm';

import { RULE_SET_FORM, type RuleSetEditorState, type RuleSetForm } from '../lib/RuleSets.lib';

export function RuleSetsPanelForm({
  editor,
  form,
  editing,
  onDone,
}: {
  editor: RuleSetEditorState;
  form: RuleSetForm;
  editing: number | null;
  onDone: () => void;
}) {
  if (form === RULE_SET_FORM.Custom) {
    return <RuleSetCustomForm takenTags={editor.takenTags} onDone={onDone} />;
  }

  if (form === RULE_SET_FORM.Catalog) {
    return (
      <RuleSetAddForm
        catalog={editor.catalog}
        takenTags={editor.remoteTakenTags}
        outbounds={editor.outbounds}
        httpClients={editor.httpClients}
        onDone={onDone}
      />
    );
  }

  const node: unknown = editing === null ? undefined : editor.nodes[editing];

  if (editing === null || typeof node !== 'object' || node === null) {
    return null;
  }

  return (
    <RuleSetEditForm
      key={editing}
      index={editing}
      node={{ ...node }}
      takenTags={editor.remoteTakenTags}
      outbounds={editor.outbounds}
      httpClients={editor.httpClients}
      onDone={onDone}
    />
  );
}
