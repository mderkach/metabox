import { createScanner, findNodeAtLocation, parseTree, type JSONPath, type Node, type ParseError } from 'jsonc-parser';
import type { z } from 'zod';

const TOKEN = {
  OpenBrace: 1,
  CloseBrace: 2,
  OpenBracket: 3,
  CloseBracket: 4,
  Comma: 5,
  Colon: 6,
  True: 8,
  False: 9,
  String: 10,
  Number: 11,
  LineComment: 12,
  BlockComment: 13,
  LineBreak: 14,
  Whitespace: 15,
  Unknown: 16,
  Eof: 17,
} as const;

const SCAN_ERROR = {
  UnexpectedEndOfString: 2,
} as const;

import { ConfigSchema, SECRET_FIELD_KEYS } from '@shared/api/generated';
import { lineOfOffset } from '@shared/lib/jsonc';
import { maskPrivateUrl, maskPrivateUrls } from '@shared/lib/maskPrivateUrl';
import { MASK, SECRET_MASK, type SecretMask } from '@shared/lib/secretMask';

import { CONFIG_SECTION } from './Config.model';
import {
  resolveArrayElementSchema,
  resolveObjectSchema,
  resolveSchemaAtPath,
  type ObjectDiscriminators,
} from './Config.schemaShape';

/**
 * Config keys whose values are credentials, as the fork schema names them; lower case. A
 * form hides such a field whole wherever the key sits, and the daemon masks MCP results by
 * the same catalogue.
 */
export const CONFIG_SECRET_KEYS: ReadonlySet<string> = new Set(SECRET_FIELD_KEYS);

export const MASK_REASON = {
  None: 'none',
  Secrets: 'secrets',
  UnknownFields: 'unknownFields',
  SyntaxError: 'syntaxError',
} as const;

export type MaskReason = (typeof MASK_REASON)[keyof typeof MASK_REASON];

export interface MaskedJsoncProjection {
  text: string;
  hasHiddenContent: boolean;
  reason: MaskReason;
  /** Start offsets in `text` of tokens replaced with mask placeholders. */
  maskedOffsets: ReadonlySet<number>;
}

export interface MaskPlaceholderIssue {
  line: number;
  offset: number;
  length: number;
  path: JSONPath;
}

const SECRET_KEY_SUFFIXES = ['key', 'password', 'secret', 'token', 'psk', 'passphrase', 'uuid'] as const;
const SECRET_EXACT_KEYS = new Set(['auth', 'auth_str', 'authorization', 'proxy-authorization']);
const HEADER_MAP_KEYS = new Set(['headers', 'extra_headers']);
const URL_FIELD_KEYS = new Set(['url', 'download_url']);
const STRUCTURAL_VISIBLE_KEYS = new Set(['type', 'tag']);
const REALITY_PATH_LEN = 3;
const REALITY_PARENT_OFFSET = 2;
const PAIR_LEN = 2;
const SPLIT_CAPTURE_STEP = 2;

const SHARE_URI_PREFIX = /^(vless|vmess|trojan|ss|ssr|hysteria|hysteria2|hy2|tuic|wireguard|anytls|naive\+https):\/\//i;
const COMMENT_SHARE_URI =
  /(vless|vmess|trojan|ss|ssr|hysteria|hysteria2|hy2|tuic|wireguard|anytls|naive\+https):\/\/[^\s"'<>]+/gi;
const COMMENT_CREDENTIAL =
  /(["']?)([a-zA-Z0-9_-]*(?:key|password|secret|token|psk|passphrase|uuid)|auth|auth_str|authorization|proxy-authorization|short_id|plugin_opts)\1(\s*[:=]\s*)(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s,;\r\n"']+))/gi;

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
  markMasked: boolean;
}

export function isSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (lower === 'public_key') return false;
  if (CONFIG_SECRET_KEYS.has(lower) || SECRET_EXACT_KEYS.has(lower)) return true;

  return SECRET_KEY_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function isRealityShortId(path: JSONPath): boolean {
  const len = path.length;

  return (
    len >= REALITY_PATH_LEN &&
    path[len - REALITY_PATH_LEN] === 'tls' &&
    path[len - REALITY_PARENT_OFFSET] === 'reality' &&
    path[len - 1] === 'short_id'
  );
}

function isProviderUrl(path: JSONPath): boolean {
  const last = path.at(-1);

  return path[0] === CONFIG_SECTION.Providers && typeof last === 'string' && last.toLowerCase() === 'url';
}

function maskUrlValue(value: string, mode: SecretMask): string | null {
  if (!URL.canParse(value)) return MASK;

  const url = new URL(value);
  if (url.host === '') return MASK;

  const credentials = `${url.username}${url.password}${url.search}${url.hash}`;
  const tail =
    mode === SECRET_MASK.UrlCredentials
      ? credentials
      : `${url.username}${url.password}${url.pathname === '/' ? '' : url.pathname}${url.search}${url.hash}`;

  return tail === '' ? null : `${url.protocol}//${url.host}/${MASK}`;
}

function maskShareOrCredentialString(value: string): string | null {
  const shareMatch = SHARE_URI_PREFIX.exec(value);
  if (shareMatch !== null) {
    const masked = `${shareMatch[1]}://${MASK}`;

    return value === masked ? null : masked;
  }

  if (/^https?:\/\//i.test(value)) {
    return maskUrlValue(value, SECRET_MASK.UrlCredentials);
  }

  return null;
}

function scrubCommentLine(line: string): string {
  const withoutShare = line.replace(COMMENT_SHARE_URI, (_, scheme: string) => `${scheme}://${MASK}`);
  const withoutUrls = maskPrivateUrls(withoutShare);

  return withoutUrls.replace(
    COMMENT_CREDENTIAL,
    (
      full: string,
      quote: string,
      key: string,
      separator: string,
      doubleQuoted: string | undefined,
      singleQuoted: string | undefined,
      bare: string | undefined
    ) => {
      if (key.toLowerCase() === 'public_key') return full;
      const raw = doubleQuoted ?? singleQuoted ?? bare ?? '';
      if (raw === '' || raw === MASK) return full;

      let masked = MASK;
      if (doubleQuoted !== undefined) masked = `"${MASK}"`;
      else if (singleQuoted !== undefined) masked = `'${MASK}'`;

      return `${quote}${key}${quote}${separator}${masked}`;
    }
  );
}

function scrubCommentText(comment: string): string {
  return comment
    .split(/(\r?\n)/)
    .map((part, index) => (index % SPLIT_CAPTURE_STEP === 1 ? part : scrubCommentLine(part)))
    .join('');
}

function extractObjectDiscriminators(node: Node): ObjectDiscriminators {
  const discriminators: ObjectDiscriminators = {};
  for (const prop of node.children ?? []) {
    if (prop.type !== 'property' || !prop.children || prop.children.length < PAIR_LEN) continue;
    const [keyNode, valueNode] = prop.children;
    if (typeof keyNode.value !== 'string' || valueNode.type !== 'string') continue;
    if (keyNode.value === 'type') discriminators.type = String(valueNode.value);
    else if (keyNode.value === 'action') discriminators.action = String(valueNode.value);
  }

  return discriminators;
}

function applyTextEdits(text: string, edits: TextEdit[]): { text: string; maskedOffsets: ReadonlySet<number> } {
  if (edits.length === 0) {
    return { text, maskedOffsets: new Set() };
  }

  edits.sort((a, b) => a.start - b.start);

  let result = '';
  let cursor = 0;
  const maskedOffsets = new Set<number>();

  for (const edit of edits) {
    if (edit.start < cursor) continue;
    result += text.slice(cursor, edit.start);
    if (edit.markMasked) {
      maskedOffsets.add(result.length);
    }
    result += edit.replacement;
    cursor = edit.end;
  }

  result += text.slice(cursor);

  return { text: result, maskedOffsets };
}

function parseJsonStringSlice(slice: string): string {
  try {
    const parsed: unknown = JSON.parse(slice);

    return typeof parsed === 'string' ? parsed : slice.slice(1, -1);
  } catch {
    return slice.slice(1, -1);
  }
}

function maskUnclosedString(slice: string): string {
  return slice
    .split(/(\r?\n)/)
    .map((part, index) => {
      if (index % SPLIT_CAPTURE_STEP === 1) return part;

      return index === 0 ? `"${MASK}` : MASK;
    })
    .join('');
}

function maskUnknownToken(slice: string): string {
  return slice
    .split(/(\r?\n)/)
    .map((part, index) => {
      if (index % SPLIT_CAPTURE_STEP === 1 || part.trim() === '') return part;

      return MASK;
    })
    .join('');
}

function maskBrokenJsonc(text: string): MaskedJsoncProjection {
  interface TokenInfo {
    kind: number;
    offset: number;
    length: number;
    error: number;
  }

  const scanner = createScanner(text, false);
  const tokens: TokenInfo[] = [];

  for (let kind: number = scanner.scan(); kind !== TOKEN.Eof; kind = scanner.scan()) {
    tokens.push({
      kind,
      offset: scanner.getTokenOffset(),
      length: scanner.getTokenLength(),
      error: scanner.getTokenError(),
    });
  }

  const edits: TextEdit[] = [];
  let lastPropertyKey: string | null = null;
  let afterColon = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const slice = text.slice(token.offset, token.offset + token.length);

    if (token.kind === TOKEN.LineComment || token.kind === TOKEN.BlockComment) {
      const scrubbed = scrubCommentText(slice);
      if (scrubbed !== slice) {
        edits.push({ start: token.offset, end: token.offset + token.length, replacement: scrubbed, markMasked: false });
      }
      continue;
    }

    if (token.kind === TOKEN.Whitespace || token.kind === TOKEN.LineBreak) {
      continue;
    }

    if (token.kind === TOKEN.Colon) {
      afterColon = true;
      continue;
    }

    if (
      token.kind === TOKEN.Comma ||
      token.kind === TOKEN.OpenBrace ||
      token.kind === TOKEN.CloseBrace ||
      token.kind === TOKEN.OpenBracket ||
      token.kind === TOKEN.CloseBracket
    ) {
      lastPropertyKey = null;
      afterColon = false;
      continue;
    }

    if (token.kind === TOKEN.String) {
      if (token.error === SCAN_ERROR.UnexpectedEndOfString) {
        edits.push({
          start: token.offset,
          end: token.offset + token.length,
          replacement: maskUnclosedString(slice),
          markMasked: true,
        });
        afterColon = false;
        continue;
      }

      let nextIndex = i + 1;
      while (
        nextIndex < tokens.length &&
        (tokens[nextIndex].kind === TOKEN.Whitespace ||
          tokens[nextIndex].kind === TOKEN.LineBreak ||
          tokens[nextIndex].kind === TOKEN.LineComment ||
          tokens[nextIndex].kind === TOKEN.BlockComment)
      ) {
        nextIndex += 1;
      }

      if (nextIndex < tokens.length && tokens[nextIndex].kind === TOKEN.Colon) {
        lastPropertyKey = parseJsonStringSlice(slice);
        afterColon = false;
        continue;
      }

      const parsed = parseJsonStringSlice(slice);

      if (parsed !== '') {
        const lowerKey = lastPropertyKey?.toLowerCase() ?? '';
        const masked = URL_FIELD_KEYS.has(lowerKey) && URL.canParse(parsed) ? maskPrivateUrl(parsed) : MASK;
        edits.push({
          start: token.offset,
          end: token.offset + token.length,
          replacement: JSON.stringify(masked),
          markMasked: true,
        });
      }
      afterColon = false;
      continue;
    }

    if (
      (token.kind === TOKEN.Number || token.kind === TOKEN.True || token.kind === TOKEN.False) &&
      afterColon &&
      lastPropertyKey !== null &&
      isSecretKey(lastPropertyKey)
    ) {
      edits.push({
        start: token.offset,
        end: token.offset + token.length,
        replacement: JSON.stringify(MASK),
        markMasked: true,
      });
      afterColon = false;
      continue;
    }

    if (token.kind === TOKEN.Unknown) {
      edits.push({
        start: token.offset,
        end: token.offset + token.length,
        replacement: maskUnknownToken(slice),
        markMasked: true,
      });
      afterColon = false;
      continue;
    }

    afterColon = false;
  }

  const applied = applyTextEdits(text, edits);

  return {
    text: applied.text,
    hasHiddenContent: true,
    reason: MASK_REASON.SyntaxError,
    maskedOffsets: applied.maskedOffsets,
  };
}

/**
 * Masks credentials, URLs, HTTP header maps, unknown vendor fields, credential-bearing
 * comments, and invalid JSONC in a 1:1 line-preserving projection.
 */
export function maskJsoncText(text: string, basePath: JSONPath = []): MaskedJsoncProjection {
  if (text.trim() === '') {
    return { text, hasHiddenContent: false, reason: MASK_REASON.None, maskedOffsets: new Set() };
  }

  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: true });

  if (errors.length > 0 || root === undefined) {
    return maskBrokenJsonc(text);
  }

  const edits: TextEdit[] = [];
  const state = { maskedBySecret: false, maskedByUnknown: false };

  const rootSchema = resolveSchemaAtPath(ConfigSchema, basePath);

  function recordStringMask(node: Node, masked: string, fromUnknown: boolean): void {
    edits.push({
      start: node.offset,
      end: node.offset + node.length,
      replacement: JSON.stringify(masked),
      markMasked: true,
    });
    if (fromUnknown) state.maskedByUnknown = true;
    else state.maskedBySecret = true;
  }

  function walk(
    node: Node,
    path: JSONPath,
    schema: z.core.$ZodType | null,
    inSecret: boolean,
    inHeaders: boolean,
    inUnknown: boolean
  ): void {
    if (node.type === 'object') {
      const lookup = inUnknown ? null : resolveObjectSchema(schema, extractObjectDiscriminators(node));

      for (const prop of node.children ?? []) {
        if (prop.type !== 'property' || !prop.children || prop.children.length < PAIR_LEN) continue;
        const [keyNode, valueNode] = prop.children;
        const key = String(keyNode.value);
        const lower = key.toLowerCase();
        const nextPath = [...path, key];

        const nextSecret = inSecret || isSecretKey(key) || lower === 'plugin_opts' || isRealityShortId(nextPath);
        const nextHeaders = inHeaders || (HEADER_MAP_KEYS.has(lower) && valueNode.type === 'object');

        let childSchema: z.core.$ZodType | null = null;
        let nextUnknown = inUnknown;

        if (!inUnknown) {
          if (lookup === null) {
            nextUnknown = !STRUCTURAL_VISIBLE_KEYS.has(key);
          } else if (lookup.open) {
            childSchema = lookup.property(key);
          } else {
            childSchema = lookup.property(key);
            if (childSchema === null && !STRUCTURAL_VISIBLE_KEYS.has(key)) {
              nextUnknown = true;
            }
          }
        } else if (STRUCTURAL_VISIBLE_KEYS.has(key)) {
          nextUnknown = false;
        }

        walk(valueNode, nextPath, childSchema, nextSecret, nextHeaders, nextUnknown);
      }

      return;
    }

    if (node.type === 'array') {
      const elementSchema = inUnknown ? null : resolveArrayElementSchema(schema);
      const children = node.children ?? [];
      for (let index = 0; index < children.length; index += 1) {
        walk(children[index], [...path, index], elementSchema, inSecret, inHeaders, inUnknown);
      }

      return;
    }

    if (node.type === 'string') {
      const value = String(node.value);
      if (value === '') return;

      if (inSecret || inHeaders) {
        recordStringMask(node, MASK, false);
        return;
      }

      const lastKey = path.at(-1);
      const lowerKey = typeof lastKey === 'string' ? lastKey.toLowerCase() : '';

      if (isProviderUrl(path)) {
        const masked = maskUrlValue(value, SECRET_MASK.AfterHost);
        if (masked !== null) recordStringMask(node, masked, false);
        return;
      }

      if (URL_FIELD_KEYS.has(lowerKey)) {
        const masked = maskUrlValue(value, SECRET_MASK.UrlCredentials);
        if (masked !== null) {
          recordStringMask(node, masked, false);
          return;
        }
      }

      const shareOrUrl = maskShareOrCredentialString(value);
      if (shareOrUrl !== null) {
        recordStringMask(node, shareOrUrl, false);
        return;
      }

      if (inUnknown) {
        recordStringMask(node, MASK, true);
      }

      return;
    }

    if (inSecret && (node.type === 'number' || node.type === 'boolean')) {
      recordStringMask(node, MASK, false);
    }
  }

  walk(root, basePath, rootSchema, false, false, false);

  const scanner = createScanner(text, false);
  for (let kind: number = scanner.scan(); kind !== TOKEN.Eof; kind = scanner.scan()) {
    if (kind !== TOKEN.LineComment && kind !== TOKEN.BlockComment) continue;
    const start = scanner.getTokenOffset();
    const end = start + scanner.getTokenLength();
    const raw = text.slice(start, end);
    const scrubbed = scrubCommentText(raw);
    if (scrubbed !== raw) {
      edits.push({ start, end, replacement: scrubbed, markMasked: false });
      state.maskedBySecret = true;
    }
  }

  const applied = applyTextEdits(text, edits);
  const hasHiddenContent = state.maskedBySecret || state.maskedByUnknown;
  let reason: MaskReason = MASK_REASON.None;
  if (state.maskedBySecret) reason = MASK_REASON.Secrets;
  else if (state.maskedByUnknown) reason = MASK_REASON.UnknownFields;

  return {
    text: applied.text,
    hasHiddenContent,
    reason,
    maskedOffsets: applied.maskedOffsets,
  };
}

/**
 * Flags any secret, URL, header, or unknown field in `candidateText` containing the
 * `••••••` mask placeholder whose corresponding value in `baseText` did not already contain it.
 */
export function findIntroducedMaskPlaceholders(
  candidateText: string,
  baseText: string,
  basePath: JSONPath = []
): MaskPlaceholderIssue[] {
  if (!candidateText.includes(MASK)) return [];

  const candidateErrors: ParseError[] = [];
  const candidateRoot = parseTree(candidateText, candidateErrors, { allowTrailingComma: true });
  if (candidateRoot === undefined) return [];

  const baseErrors: ParseError[] = [];
  const baseRoot = parseTree(baseText, baseErrors, { allowTrailingComma: true });
  const rootSchema = resolveSchemaAtPath(ConfigSchema, basePath);
  const issues: MaskPlaceholderIssue[] = [];

  function walk(
    node: Node,
    localPath: JSONPath,
    schema: z.core.$ZodType | null,
    inSecret: boolean,
    inHeaders: boolean,
    inUnknown: boolean
  ): void {
    if (node.type === 'object') {
      const lookup = inUnknown ? null : resolveObjectSchema(schema, extractObjectDiscriminators(node));

      for (const prop of node.children ?? []) {
        if (prop.type !== 'property' || !prop.children || prop.children.length < PAIR_LEN) continue;
        const [keyNode, valueNode] = prop.children;
        const key = String(keyNode.value);
        const lower = key.toLowerCase();
        const nextLocal = [...localPath, key];
        const fullPath = [...basePath, ...nextLocal];

        const nextSecret = inSecret || isSecretKey(key) || lower === 'plugin_opts' || isRealityShortId(fullPath);
        const nextHeaders = inHeaders || (HEADER_MAP_KEYS.has(lower) && valueNode.type === 'object');

        let childSchema: z.core.$ZodType | null = null;
        let nextUnknown = inUnknown;

        if (!inUnknown) {
          if (lookup === null) {
            nextUnknown = !STRUCTURAL_VISIBLE_KEYS.has(key);
          } else if (lookup.open) {
            childSchema = lookup.property(key);
          } else {
            childSchema = lookup.property(key);
            if (childSchema === null && !STRUCTURAL_VISIBLE_KEYS.has(key)) {
              nextUnknown = true;
            }
          }
        } else if (STRUCTURAL_VISIBLE_KEYS.has(key)) {
          nextUnknown = false;
        }

        walk(valueNode, nextLocal, childSchema, nextSecret, nextHeaders, nextUnknown);
      }

      return;
    }

    if (node.type === 'array') {
      const elementSchema = inUnknown ? null : resolveArrayElementSchema(schema);
      const children = node.children ?? [];
      for (let index = 0; index < children.length; index += 1) {
        walk(children[index], [...localPath, index], elementSchema, inSecret, inHeaders, inUnknown);
      }

      return;
    }

    if (node.type === 'string') {
      const value = String(node.value);
      if (!value.includes(MASK)) return;

      const fullPath = [...basePath, ...localPath];
      const lastKey = fullPath.at(-1);
      const lowerKey = typeof lastKey === 'string' ? lastKey.toLowerCase() : '';
      const isSensitive =
        inSecret ||
        inHeaders ||
        inUnknown ||
        isProviderUrl(fullPath) ||
        URL_FIELD_KEYS.has(lowerKey) ||
        SHARE_URI_PREFIX.test(value) ||
        /^https?:\/\//i.test(value);

      if (!isSensitive) return;

      const baseNode = baseRoot === undefined ? undefined : findNodeAtLocation(baseRoot, localPath);
      const baseAlreadyMasked = baseNode?.type === 'string' && String(baseNode.value).includes(MASK);

      if (!baseAlreadyMasked) {
        issues.push({
          line: lineOfOffset(candidateText, node.offset),
          offset: node.offset,
          length: node.length,
          path: fullPath,
        });
      }
    }
  }

  walk(candidateRoot, [], rootSchema, false, false, false);

  return issues;
}

/** Masks a single scalar or URL setting value by its dot-separated config path (for summaries). */
export function maskSettingSummaryValue(path: string, value: unknown): unknown {
  if (typeof value !== 'string' || value === '') return value;

  const segments = path.split('.');
  const last = segments.at(-1) ?? '';
  const lowerLast = last.toLowerCase();

  if (
    segments.some((segment) => isSecretKey(segment) || segment.toLowerCase() === 'plugin_opts') ||
    isRealityShortId(segments) ||
    segments.some((segment) => HEADER_MAP_KEYS.has(segment.toLowerCase()))
  ) {
    return MASK;
  }

  if (segments[0] === CONFIG_SECTION.Providers && lowerLast === 'url') {
    return maskUrlValue(value, SECRET_MASK.AfterHost) ?? value;
  }

  if (URL_FIELD_KEYS.has(lowerLast)) {
    return maskUrlValue(value, SECRET_MASK.UrlCredentials) ?? value;
  }

  return maskShareOrCredentialString(value) ?? value;
}
