import { use } from 'react';

import { useConfigFieldMetadata } from '@entities/Config';

import { NodeFieldScopeContext } from './ConfigNodeForm.context';

export function useNodeFieldMetadata(name: string) {
  const { registry, type, prefix } = use(NodeFieldScopeContext);

  return useConfigFieldMetadata(registry, type, prefix + name);
}
