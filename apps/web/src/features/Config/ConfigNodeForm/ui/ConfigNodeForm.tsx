import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';

import { nodeSchemaOf, type NodeRegistry } from '@entities/Config';

import { nodeOverrideOf, type ConfigNodeFormModel } from '../model';
import { NodeRegistryContext } from './ConfigNodeForm.context';
import { ConfigNodeFormBody } from './ConfigNodeFormBody';

/** Schema-driven node form with lossless leaf writes and optional type overrides. */
export function ConfigNodeForm({
  registry,
  path,
  node,
  builtTags = null,
}: {
  registry: NodeRegistry;
  path: JSONPath;
  node: ConfigNodeFormModel;
  builtTags?: readonly string[] | null;
}) {
  const type = typeof node.type === 'string' ? node.type : undefined;
  const schema = useMemo(() => (type === undefined ? null : nodeSchemaOf(registry, type)), [registry, type]);
  const override = type === undefined ? null : nodeOverrideOf(registry, type);

  if (schema === null || type === undefined) {
    return null;
  }

  return (
    <NodeRegistryContext value={registry}>
      <ConfigNodeFormBody
        schema={schema}
        override={override}
        path={path}
        node={node}
        builtTags={builtTags}
        registry={registry}
        type={type}
      />
    </NodeRegistryContext>
  );
}
