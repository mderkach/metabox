let reloadHandler: () => void = function reloadWindow() {
  window.location.reload();
};

/** Reloads the current route so the browser picks up the new daemon's hashed bundle while preserving session and URL. */
export function reloadPanelForNewBuild(): void {
  reloadHandler();
}

/** Replaces the reload implementation in unit tests so jsdom does not throw on `window.location.reload`. */
export function setPanelReloadHandler(handler: () => void): () => void {
  const previous = reloadHandler;
  reloadHandler = handler;

  return function restorePanelReloadHandler() {
    reloadHandler = previous;
  };
}
