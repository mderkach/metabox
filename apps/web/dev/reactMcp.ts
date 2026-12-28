import { register } from 'react-devtools-cdt-mcp';

import { assertDevProbeHookSlot, DEV_PROBE } from './hookGuard.ts';

assertDevProbeHookSlot(DEV_PROBE.ReactMcp);

const registration = register(window);

Object.assign(window, {
  __metaboxReactMcp: {
    registered: true,
    unregister: registration.unregister,
  },
});
