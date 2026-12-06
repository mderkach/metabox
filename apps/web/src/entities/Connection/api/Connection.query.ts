import { useEffect } from 'react';

import { useOutboundTypes } from '@entities/Config/@x/connection';

import { ConnectionStore } from '../model/Connection.store';

/** Register interest in the connection topic. The application shell owns the shared stream. */
export function useConnectionReader(enabled = true): void {
  useEffect(
    function countConnectionReader() {
      if (!enabled) return;

      const { addReader, removeReader } = ConnectionStore.getState();

      addReader();

      return removeReader;
    },
    [enabled]
  );
}

/** Outbound types are needed by screens that display connections and color their routes. */
export function useConnectionStream(): void {
  const outboundTypes = useOutboundTypes();

  useConnectionReader();

  useEffect(
    function loadOutboundTypes() {
      ConnectionStore.getState().setOutboundTypes(outboundTypes);
    },
    [outboundTypes]
  );
}
