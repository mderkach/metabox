import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';

import { nodeSchemaOf, VLESS_XHTTP_SCHEMA, type NodeRegistry } from '@entities/Config';

import { nodeOverrideOf, type ConfigNodeFormModel } from '../model';
import { isVlessRealityXhttp, vlessXhttpOverride } from '../model/ConfigNodeForm.vlessXhttp';
import { NodeRegistryContext } from './ConfigNodeForm.context';
import { ConfigNodeFormBody, type ConfigNodeCreation } from './ConfigNodeFormBody';

/** Schema-driven node form with lossless leaf writes and optional type overrides. */
export function ConfigNodeForm({
  registry,
  path,
  node,
  builtTags = null,
  creation,
}: {
  registry: NodeRegistry;
  path?: JSONPath;
  node: ConfigNodeFormModel;
  builtTags?: readonly string[] | null;
  creation?: ConfigNodeCreation;
}) {
  const type = typeof node.type === 'string' ? node.type : undefined;
  const guided = VLESS_XHTTP_SCHEMA !== null && isVlessRealityXhttp(registry, node);
  const creating = creation !== undefined;
  const schema = useMemo(() => {
    if (guided) return VLESS_XHTTP_SCHEMA;

    return type === undefined ? null : nodeSchemaOf(registry, type);
  }, [guided, registry, type]);
  const override = useMemo(() => {
    if (guided) return vlessXhttpOverride(creating);

    return type === undefined ? null : nodeOverrideOf(registry, type);
  }, [creating, guided, registry, type]);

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
        guided={guided}
        creation={creation}
      />
    </NodeRegistryContext>
  );
}
