// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RAW_EDITOR_INDENT,
  RAW_EDITOR_INDENT_STORAGE_KEY,
  readRawEditorIndent,
  resetRawEditorIndentFallback,
  setRawEditorIndent,
  useRawEditorIndent,
} from '../rawIndent';

describe('raw editor indent preference', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    resetRawEditorIndentFallback();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to auto without writing to storage on read', () => {
    const { result } = renderHook(useRawEditorIndent);

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Auto);
    expect(globalThis.localStorage.getItem(RAW_EDITOR_INDENT_STORAGE_KEY)).toBeNull();
  });

  it('persists explicit mode selections and synchronizes mounted hooks', () => {
    const first = renderHook(useRawEditorIndent);
    const second = renderHook(useRawEditorIndent);

    act(() => {
      first.result.current.setMode(RAW_EDITOR_INDENT.Four);
    });

    expect(first.result.current.mode).toBe(RAW_EDITOR_INDENT.Four);
    expect(second.result.current.mode).toBe(RAW_EDITOR_INDENT.Four);
    expect(globalThis.localStorage.getItem(RAW_EDITOR_INDENT_STORAGE_KEY)).toBe('4');

    act(() => {
      second.result.current.setMode(RAW_EDITOR_INDENT.Tab);
    });

    expect(first.result.current.mode).toBe(RAW_EDITOR_INDENT.Tab);
    expect(globalThis.localStorage.getItem(RAW_EDITOR_INDENT_STORAGE_KEY)).toBe('tab');
  });

  it('falls back to auto when storage holds an unrecognized value', () => {
    globalThis.localStorage.setItem(RAW_EDITOR_INDENT_STORAGE_KEY, '8');

    expect(readRawEditorIndent()).toBe(RAW_EDITOR_INDENT.Auto);
  });

  it('falls back gracefully when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    const { result } = renderHook(useRawEditorIndent);

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Auto);

    act(() => {
      result.current.setMode(RAW_EDITOR_INDENT.Two);
    });

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Two);
  });

  it('reacts to cross-tab storage events', () => {
    const { result } = renderHook(useRawEditorIndent);

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Auto);

    act(() => {
      globalThis.localStorage.setItem(RAW_EDITOR_INDENT_STORAGE_KEY, RAW_EDITOR_INDENT.Tab);
      globalThis.dispatchEvent(new StorageEvent('storage', { key: RAW_EDITOR_INDENT_STORAGE_KEY }));
    });

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Tab);

    act(() => {
      setRawEditorIndent(RAW_EDITOR_INDENT.Auto);
    });

    expect(result.current.mode).toBe(RAW_EDITOR_INDENT.Auto);
  });
});
