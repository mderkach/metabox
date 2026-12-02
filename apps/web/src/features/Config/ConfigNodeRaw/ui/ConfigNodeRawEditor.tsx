import type { JSONPath } from 'jsonc-parser';

import { useConfigRawEntry } from '@entities/Config';
import { JsonDraftEntry } from '@shared/ui';

export function ConfigNodeRawEditor({
  path,
  node,
  editorId,
  label,
  onReplace,
}: {
  path: JSONPath;
  node: unknown;
  editorId: string;
  label: string;
  onReplace?: () => void;
}) {
  const editor = useConfigRawEntry(path, node);

  return <JsonDraftEntry editor={editor} editorId={editorId} label={label} onReplace={onReplace} />;
}
