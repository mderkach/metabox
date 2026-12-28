import { worker } from './browser';

/**
 * Entry point of dev mode with mocks. The app does not import it statically,
 * and `src` has no references to this directory: the `metabox-mocks` plugin
 * replaces the entry point in `index.html` on the dev server only, so nothing
 * from the mocks can end up in the build by construction.
 */
const APP_ENTRY = '/src/app/main.tsx';

const load = window.__METABOX_CONNECTION_LOAD__;

if (load !== undefined) {
  const { installConnectionLoad } = await import('./connectionLoad');

  installConnectionLoad(load);
}

await worker.start({
  onUnhandledFrame: 'warn',
  serviceWorker: { url: '/mockServiceWorker.js' },
  quiet: true,
});

if (window.__METABOX_RENDER_FIXTURES__ === true) {
  const { installRenderProbeFixtures } = await import('./renderProbeFixtures');

  installRenderProbeFixtures(worker);
}

// The path is a string: a static import would pull the app into the mocks
// project, and with it the Node types, which is exactly the coupling this file
// exists to avoid.
await import(/* @vite-ignore */ APP_ENTRY);
