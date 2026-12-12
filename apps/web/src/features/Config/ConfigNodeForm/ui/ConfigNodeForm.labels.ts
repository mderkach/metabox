import { use } from 'react';

import { useConfigFieldMetadata } from '@entities/Config';

import { NodeFieldScopeContext } from './ConfigNodeForm.context';

export function useNodeFieldMetadata(name: string) {
  const { registry, type, prefix, transport } = use(NodeFieldScopeContext);

  const path = (prefix + name).replace(/\.\d+(?=\.|$)/g, '.*');
  const xhttp = transport === 'xhttp' && path.startsWith('transport.');

  return useConfigFieldMetadata(
    xhttp ? 'transport' : registry,
    xhttp ? transport : type,
    xhttp ? path.slice('transport.'.length) : path
  );
}
