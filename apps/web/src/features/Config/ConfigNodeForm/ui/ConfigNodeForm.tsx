import type { JSONPath } from 'jsonc-parser';
import { useMemo } from 'react';

import { nodeSchemaOf, type NodeRegistry } from '@entities/Config';

import { nodeOverrideOf, type ConfigNodeFormModel } from '../model';
import { matchGuidedProfile, type GuidedProfile } from '../model/ConfigNodeForm.guided';
import { NodeRegistryContext } from './ConfigNodeForm.context';
import { ConfigNodeFormBody, type ConfigNodeCreation } from './ConfigNodeFormBody';

/** Schema-driven node form with lossless leaf writes and optional type overrides. */
export function ConfigNodeForm({
  registry,
  path,
  node,
  builtTags = null,
  guidedProfile: explicitProfile,
  creation,
}: {
  registry: NodeRegistry;
  path?: JSONPath;
  node: ConfigNodeFormModel;
  builtTags?: readonly string[] | null;
  guidedProfile?: GuidedProfile | null;
  creation?: ConfigNodeCreation;
}) {
  const type = typeof node.type === 'string' ? node.type : undefined;
  const guidedProfile = useMemo(
    () => (explicitProfile !== undefined ? explicitProfile : matchGuidedProfile(registry, node)),
    [explicitProfile, registry, node]
  );
  const creating = creation !== undefined;
  const schema = useMemo(() => {
    if (guidedProfile !== null) return guidedProfile.schema();

    return type === undefined ? null : nodeSchemaOf(registry, type);
  }, [guidedProfile, registry, type]);
  const override = useMemo(() => {
    if (guidedProfile !== null) return guidedProfile.override(creating);

    return type === undefined ? null : nodeOverrideOf(registry, type);
  }, [creating, guidedProfile, registry, type]);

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
        guidedProfile={guidedProfile}
        creation={creation}
      />
    </NodeRegistryContext>
  );
}
