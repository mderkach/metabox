import { use } from 'react';

import { useConfigFieldMetadata } from '@entities/Config';

import { NodeFieldScopeContext } from './ConfigNodeForm.context';

export function useNodeFieldMetadata(name: string) {
  const { registry, type, prefix, transport } = use(NodeFieldScopeContext);

  const path = (prefix + name).replace(/\.\d+(?=\.|$)/g, '.*');
  const isTransportPath = transport !== undefined && path.startsWith('transport.');

  return useConfigFieldMetadata(
    isTransportPath ? 'transport' : registry,
    isTransportPath ? transport : type,
    isTransportPath ? path.slice('transport.'.length) : path
  );
}
