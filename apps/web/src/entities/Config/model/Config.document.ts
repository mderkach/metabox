import type { UseQueryResult } from '@tanstack/react-query';
import { useCallback, useDeferredValue, useEffect } from 'react';

import {
  parseConfig,
  useConfig,
  useConfigFile,
  useConfigLists,
  type ConfigIssue,
  type ParsedConfig,
} from '../api/Config.query';
import { useConfigDirty, useConfigCurrent } from './Config.hooks';
import type { ConfigDocument } from './Config.model';
import { ConfigDocumentState } from './Config.store';

const PARSED_DRAFTS = 2;

/** Parsed drafts by text; insertion order is access order. */
const parsedDrafts = new Map<string, ParsedConfig>();

/**
 * Two-slot module-level LRU keyed by raw text so layout and screen share one parse per edit.
 * Two slots prevent `useDeferredValue` interruptions from evicting the currently displayed parse.
 */
function parseDraft(text: string): ParsedConfig {
  const remembered = parsedDrafts.get(text);
  const parsed = remembered ?? parseConfig(text);

  // Access moves the entry to the end: a text not needed for a long time is evicted.
  parsedDrafts.delete(text);
  parsedDrafts.set(text, parsed);

  if (parsedDrafts.size > PARSED_DRAFTS) {
    const [oldest] = parsedDrafts.keys();

    parsedDrafts.delete(oldest);
  }

  return parsed;
}

export interface ConfigDocumentView {
  isPending: boolean;
  /**
   * Request for the file from the device. Its flags are the screen states: a
   * failure here yields an empty document, and by emptiness it cannot be told
   * from a config without rules.
   */
  query: UseQueryResult<ParsedConfig>;
  /**
   * Parsed view of the active text (`null` when rejected by the schema; never falls back to applied).
   * Deferred by one frame behind `text` while typing.
   */
  config: ConfigDocument | null;
  /** Its own text: nodes are read from here so those the schema did not accept stay visible. */
  text: string | null;
  /** File text from the device, without edits: the draft is compared against it. */
  appliedText: string | null;
  /** Schema remarks on the shown document; they lag together with `config`. */
  issues: ConfigIssue[];
  /** The schema did not accept the file from the device: forms are not built from it, the text is edited. */
  notParsed: boolean;
  /**
   * Counter of document updates that did not come from the user. The text
   * editor uses it to understand that its content is stale.
   */
  revision: number;
  isDirty: boolean;
}

export interface ConfigLoad {
  /**
   * A request Apply waits on ended in a failure: the store will not get its file until a retry. The
   * list files count only while the draft changes any.
   */
  failed: boolean;
  retry: () => void;
}

/**
 * Loads only the device file into the store, for a screen that edits the config
 * text and never touches list files. Off, the request stays idle.
 */
export function useConfigFileLoad(enabled: boolean) {
  const file = useConfigFile(enabled);
  const load = ConfigDocumentState.use.load();
  const applied = file.data?.text ?? null;
  const etag = file.data?.etag ?? null;

  useEffect(
    function loadDocument() {
      if (applied !== null) load(applied, etag);
    },
    [applied, etag, load]
  );

  return file;
}

/**
 * Loads the device file and the list files into the store: the draft is
 * compared with them, and Apply takes their fingerprints for `If-Match` and
 * `lists_base`. Off, both requests stay idle.
 */
export function useConfigLoad(enabled: boolean): ConfigLoad {
  const file = useConfigFileLoad(enabled);
  const lists = useConfigLists(enabled);
  const loadLists = ConfigDocumentState.use.loadLists();
  const listsDraft = ConfigDocumentState.use.listsDraft();
  const listFiles = lists.data?.files;
  const listsEtag = lists.data?.etag ?? null;

  // List files go into the store the same way as the config text: apply takes
  // both the file changes and the set base from it.
  useEffect(
    function loadListFiles() {
      if (listFiles !== undefined) loadLists(listFiles, listsEtag);
    },
    [listFiles, listsEtag, loadLists]
  );

  const refetchFile = file.refetch;
  const refetchLists = lists.refetch;
  const fileFailed = file.isError;
  const listsFailed = lists.isError && Object.keys(listsDraft).length > 0;
  const retry = useCallback(() => {
    if (fileFailed) void refetchFile();
    if (listsFailed) void refetchLists();
  }, [fileFailed, listsFailed, refetchFile, refetchLists]);

  return { failed: fileFailed || listsFailed, retry };
}

/**
 * Combines the config query, draft store and deferred JSONC/schema parsing for the config section.
 * Raw `text`, `isDirty` and `revision` update synchronously so typing never blocks on parsing.
 */
export function useConfigDocument(): ConfigDocumentView {
  const config = useConfig();
  const draft = ConfigDocumentState.use.draft();
  const revision = ConfigDocumentState.use.revision();
  const isDirty = useConfigDirty();
  const current = useConfigCurrent();
  const applied = config.data?.text ?? null;

  useConfigLoad(true);

  const parsedDraft = useDeferredValue(draft);
  const shown = (parsedDraft === null ? null : parseDraft(parsedDraft)) ?? config.data ?? null;

  return {
    isPending: config.isPending,
    query: config,
    config: shown?.config ?? null,
    text: current ?? applied,
    appliedText: applied,
    issues: shown?.issues ?? [],
    notParsed: config.data?.config === null,
    revision,
    isDirty,
  };
}
