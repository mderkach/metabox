import { useSyncExternalStore } from 'react';
import { z } from 'zod';

export const RAW_EDITOR_INDENT = {
  Auto: 'auto',
  Two: '2',
  Four: '4',
  Tab: 'tab',
} as const;

export type RawEditorIndentMode = (typeof RAW_EDITOR_INDENT)[keyof typeof RAW_EDITOR_INDENT];

export const RAW_EDITOR_INDENT_STORAGE_KEY = 'metabox.rawEditor.indent';

const StoredIndentSchema = z.enum([
  RAW_EDITOR_INDENT.Auto,
  RAW_EDITOR_INDENT.Two,
  RAW_EDITOR_INDENT.Four,
  RAW_EDITOR_INDENT.Tab,
]);

const listeners = new Set<() => void>();
let fallbackMode: RawEditorIndentMode = RAW_EDITOR_INDENT.Auto;
let storageWriteFailed = false;

/** Reads the browser's raw JSON indent preference, falling back to `'auto'` on invalid or unavailable storage. */
export function readRawEditorIndent(): RawEditorIndentMode {
  try {
    const raw = globalThis.localStorage.getItem(RAW_EDITOR_INDENT_STORAGE_KEY);

    if (raw === null) {
      return storageWriteFailed ? fallbackMode : RAW_EDITOR_INDENT.Auto;
    }

    const parsed = StoredIndentSchema.safeParse(raw);

    return parsed.success ? parsed.data : RAW_EDITOR_INDENT.Auto;
  } catch {
    return fallbackMode;
  }
}

function writeRawEditorIndent(mode: RawEditorIndentMode): void {
  try {
    globalThis.localStorage.setItem(RAW_EDITOR_INDENT_STORAGE_KEY, mode);
    storageWriteFailed = false;
  } catch {
    storageWriteFailed = true;
  }
}

function subscribeRawEditorIndent(listener: () => void): () => void {
  listeners.add(listener);

  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key === RAW_EDITOR_INDENT_STORAGE_KEY) {
      listener();
    }
  }

  globalThis.addEventListener('storage', onStorage);

  return function unsubscribeRawEditorIndent() {
    listeners.delete(listener);
    globalThis.removeEventListener('storage', onStorage);
  };
}

function getServerSnapshot(): RawEditorIndentMode {
  return RAW_EDITOR_INDENT.Auto;
}

/** Updates the browser's raw JSON indent preference and notifies all mounted raw editors. */
export function setRawEditorIndent(mode: RawEditorIndentMode): void {
  fallbackMode = mode;
  writeRawEditorIndent(mode);

  for (const listener of listeners) {
    listener();
  }
}

/** Resets in-memory fallback state for tests that simulate unavailable storage. */
export function resetRawEditorIndentFallback(): void {
  fallbackMode = RAW_EDITOR_INDENT.Auto;
  storageWriteFailed = false;
}

/** Shared raw JSON editor indent mode synchronized across mounted editors and browser tabs. */
export function useRawEditorIndent(): {
  mode: RawEditorIndentMode;
  setMode: (mode: RawEditorIndentMode) => void;
} {
  const mode = useSyncExternalStore(subscribeRawEditorIndent, readRawEditorIndent, getServerSnapshot);

  return { mode, setMode: setRawEditorIndent };
}
