# Design

## Design brief

- **User task.** An operator opens an existing config entry that still carries a deprecated setting (for example, a remote rule set with `download_detour`, a Hysteria node with `disable_mtu_discovery`, or an inbound with `tls.acme`), opens the `?` help next to the deprecated field to see what replaces it, and jumps straight to the replacement setting for that same entry without hunting through collapsed sections or losing their draft.
- **Content and hierarchy inside field help.** Keep the existing help popover structure from acceptance criterion `AC-133`: readable field title and close button, `JSON key` row (`download_detour`), localized description, optional `Platform` row, and the `Replacement` block at the bottom.
  - When a replacement target is reachable in the current editor, render the `Replacement` block even if the prose description already mentions the replacement key: show the `Replacement` label, the exact replacement JSON key in monospace (`<code translate="no">http_client</code>` or the leaf/relative key to add when JSON-only; readable target label plus key when helpful), and a single recognizable action control below it.
  - Copy uses sentence case and follows the panel glossary: curated action copy where the target represents a settings group (`Open HTTP client settings` / `Открыть настройки HTTP-клиента` for `download_detour` → `http_client`), and localized target-based copy elsewhere (`Open {{name}}` / `Перейти к полю «{{name}}»` for a form control; `Open {{name}} in JSON` / `Открыть «{{name}}» в JSON` when falling back to JSON without custom action text). Never use forbidden glossary terms in dictionaries.
  - Use a `<Button variant="outline" size="sm">` (`max-md:min-h-11` / `pointer-coarse:min-h-11` touch target, 3 px focus ring) for in-panel jumps (expanding disclosures or switching the active panel tab to `JSON`), and a visually underlined `<Link>` only if a root section card without a local `JSON` tab navigates to `/config/raw`. Both are recognizable as interactive before hover.
- **States.**
  - _Form control target (set or unset)_: Activating the control closes the help popover, expands every enclosing advanced or object-group disclosure in normal flow, scrolls the target row into the center of the scroll container (clear of sticky headers and the floating Apply bar), and places keyboard focus on the target input, switch, select, or JSON-subfield textarea. Unset boolean, scalar, and group fields stay unset in the draft.
  - _JSON-only target, key absent_: In editors with `Form` and `JSON` tabs (including the remote rule-set edit panel, which gains `Form` | `JSON` tabs matching `ConfigNodeEditor` and `RulePanel`), activating the control closes the popover, switches to `JSON` for that same entry, focuses `JsonTextarea`, and places the caret inside the containing JSON object right after the deprecated property (or at the object's property insertion point) with zero characters written to the draft.
  - _JSON-only target, key present_: Switches to `JSON` for that same entry, focuses `JsonTextarea`, and selects the existing `"http_client"` (or target) property key scrolled to the middle of the editor.
  - _No usable target or read-only summary_: Removed options (`endpoint_independent_nat`, `gso`, `proxy_protocol`), cross-section migrations (`geosite`, `geoip`, inbound `domain_strategy`, outbound `override_address`), and `ConfigFieldHelp` triggers rendered in read-only summaries (`RuleTable`, `ConnectionsPage`, `ProxyGroupUsage`) show plain text guidance only — never a disabled button or dead link.
  - _Separate edit and removal_: After jumping and entering a replacement value in Form or JSON, returning to Form still shows the `Deprecated` badge and `Remove` button on the old field until the operator explicitly removes it (`AC-134`).
- **Review states.** Exercise on the mock stand at desktop (1280×800) and 375 px in English and Russian, in dark and light themes, with pointer and keyboard (`Enter`/`Space` on the replacement action, verifying focus does not snap back to the closed `?` trigger): (1) remote rule set with `download_detour` and unset `http_client`; (2) remote rule set with both `download_detour` and `http_client`; (3) Hysteria outbound with `disable_mtu_discovery` jumping to unset `disable_path_mtu_discovery` inside `Advanced`; (4) inbound with `tls.acme` jumping to `tls.certificate_provider` inside a collapsed `tls` group; (5) deprecated field with no replacement target (`gso` or `geosite`) showing plain guidance.

## Context

See [proposal.md](./proposal.md) and the [config-editor spec delta](./specs/config-editor/spec.md). Under Architecture Decision Record [ADR-0101](../../../docs/adr/ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md), `tools/schemagen` emits `FieldMetadata` into `apps/web/src/shared/api/fieldMetadata.generated.ts` and `apps/metaboxd/internal/mcp/fields.generated.go`, with `replacement?: string` scraped from fork Markdown or Go `Deprecated:` comments and overridden by `tools/schemagen/fieldnotes.json`.

Three codebase constraints shape the design:

1. **Bare replacement strings are not canonical entry paths.** Fork comments often name a sibling key rather than an entry-relative path (for example, `InboundTLSOptions.ACME` emits `replacement: "certificate_provider"`, whereas the node form field path is `"tls.certificate_provider"`), omit non-standard prose (`"migrated to domain resolver"`, `"merged to address"`, `"renamed to rule_set_ip_cidr_match_source"`), or share prose across structs where only one struct has a local replacement (`DialerOptions.domain_strategy` → `domain_resolver` versus `ListenOptions.domain_strategy` → routing rule `resolve` action).
2. **Collapsed form disclosures do not mount children.** `ConfigNodeFormAdvancedFields`, collapsible `ConfigNodeFormGroupField`, `ConfigNodeFormGuidedFields` (`Advanced` → `Other settings`), and `RuleSetRemoteExtraFields` render `{open && children}`. Furthermore, `ConfigFieldHelp` sets Base UI `PopoverContent` `finalFocus` to return focus to the `?` trigger on keyboard dismissal unless suppressed.
3. **Remote rule-set editing has no per-entry `JSON` tab.** `ConfigNodeEditor` and `RulePanel` wrap their form and `ConfigNodeRawEditor` / `RuleRawEditor` in `<Tabs>` (`Form` | `JSON`) kept mounted under React `<Activity>`, whereas `RuleSetsPanelForm` renders `RuleSetEditForm` alone and leaves `http_client` out of the form.

## Goals / Non-Goals

**Goals:**

- Validate and emit canonical, scope-relative replacement target paths in `tools/schemagen` so broken or cross-section targets never reach the UI as links.
- Support both schema-generated forms ([ADR-0035](../../../docs/adr/ADR-0035-render-node-forms-from-the-generated-schema.md)) and hand-written entry editors (`RuleSetEditForm`, `RulePanel`) through one editor-scoped navigation contract that prefers a mounted/registered form control and falls back to the entry's JSON editor ([ADR-0043](../../../docs/adr/ADR-0043-treat-manual-json-as-a-feature-and-split-save-from-apply.md)).
- Guarantee zero draft bytes or revision changes when following a replacement link.

**Non-Goals:**

- Mutating the read-only Model Context Protocol (MCP) `metabox_fields` wire schema ([ADR-0063](../../../docs/adr/ADR-0063-serve-mcp-agents-a-field-reference-generated-from-the-fork-schema.md)).
- Cross-screen wizards that create entries in a different top-level config section (`route.rule_set`, `route.rules`, `certificate_providers`) from a field's help popover.

## Decisions

### 1. Emit structured, schema-checked replacement targets from `tools/schemagen`

Extend the generator's manual and emitted metadata while keeping `replacement?: string` intact for MCP and display compatibility:

- **Manual layer (`tools/schemagen/fieldnotes.json`).** Allow declaration entries under `fields` (`<pkg>.<Struct>.<Field>`) to specify structured target metadata alongside `replacement`:
  - `target`: relative target path from the declaring struct (for example, `"http_client"` on `option.RemoteRuleSet.DownloadDetour`, `"domain_resolver"` on `option.DialerOptions.DomainStrategy`, `"address"` / `"route_address"` / `"route_exclude_address"` on `option.TunInboundOptions.*`, `"rule_set_ip_cidr_match_source"` on `option.RawDefaultDNSRule.RuleSetIPCIDRMatchSource` and `option.RawDefaultRule.RuleSetIPCIDRMatchSource`, and `"../cache_file.path"` / `"../cache_file.cache_id"` / `"../cache_file.store_fakeip"` / `"../cache_file.enabled"` on `option.ClashAPIOptions.*`), or `"-"` to suppress navigation when an auto-extracted token is not a single-entry replacement.
  - `targetAction` (optional `{ "en": "...", "ru": "..." }`): curated button copy when the target names a broader settings block, starting with `option.RemoteRuleSet.DownloadDetour` (`"Open HTTP client settings"` / `"Открыть настройки HTTP-клиента"`).
- **Path resolution and schema validation (`tools/schemagen/fieldmetadata.go`).** During `metadataPaths` for each variant or scope:
  1. Take `manual.Target` if set (stopping if `"-"`), otherwise fall back to `out.Replacement` when non-empty.
  2. Resolve the candidate relative to the deprecated field's parent path within the current scope (`dir + candidate`, normalizing leading `../` segments against `dir`).
  3. Accept the resolved `targetPath` **only** if `fields[targetPath]` exists in the same variant/scope walk, is not itself `Deprecated`, and (for `root` scope) shares the same top-level config key (`experimental.*`, `dns.*`, `route.*`, `ntp.*`).
  4. Emit `replacementTarget?: { readonly path: string; readonly action?: { readonly en?: string; readonly ru?: string } }` into `apps/web/src/shared/api/fieldMetadata.generated.ts` (comparing structural equality during variant common-metadata merging and deduplication). Keep `apps/metaboxd/internal/mcp/fields.go` and `fields.generated.go` on the existing `Replacement string` field.
  5. In `metadataSource.check()`, fail generation if any explicit `target` (other than `"-"`) or `targetAction` in `fieldnotes.json` fails to resolve in at least one schema scope where its Go declaration is visited.

_Alternatives considered:_

- _Resolve bare `replacement` strings in the frontend at runtime._ Rejected: `"certificate_provider"` on `tls.acme` does not know whether it is sibling `tls.certificate_provider` or root `certificate_providers`, `"domain_strategy"` cannot distinguish `DialerOptions` from `ListenOptions`, and fork updates could silently break targets without failing `make test-schemagen`.
- _Replace `replacement: string` with an object in both panel and MCP artifacts._ Rejected: alters the daemon MCP static graph without adding value for read-only MCP lookups.

### 2. Resolve Form vs JSON navigation through an editor-scoped context, and add `Form` | `JSON` tabs to rule-set editing

Introduce an optional `ConfigFieldTargetContext` provided by entry editors (`ConfigNodeEditor`, `ConfigSectionSettings`, `RuleSetsPanelForm`, and `RulePanel`) and consumed by `ConfigFieldHelp` (via `useConfigFieldMetadata` / `useNodeFieldMetadata`):

- **Context contract.** An entry editor exposes `resolveTarget(targetPath: string): { kind: 'form' | 'json'; open: () => void } | null` scoped to the entry currently open in that editor. Outside an entry editor (such as `RuleTable` rows, `ConnectionsPage` chips, or `ProxyGroupUsage`), the context is `null`, so `ConfigFieldHelp` omits the action control automatically.
- **Form control resolution (`ConfigNodeFormBody` and registered manual fields).**
  - In `ConfigNodeFormBody`, strip the section `prefix` (`""` for registry nodes, `"experimental."` / `"route."` / `"dns."` for section forms) from `targetPath` to obtain the form field name (for example, `"disable_path_mtu_discovery"`, `"tls.certificate_provider"`, or `"cache_file.cache_id"`).
  - If that name matches a visible node or group in `visibleNodeFields(plan, deprecated, configured)`, `resolveTarget` returns `{ kind: 'form', open }`.
  - Calling `open()` increments a non-persistent `revealRequest` (`{ name, id }`) in form context without touching React Hook Form values or `ConfigDocumentStore`. Every `ConfigNodeFormAdvancedFields` (matching `names`, including nested `Guided` → `Advanced` → `Other settings`) and collapsible `ConfigNodeFormGroupField` / `ConfigNodeFormBooleanGroupField` (where `name === target || target.startsWith(name + '.')`, opening `BooleanGroup` details without converting unset values to objects in the draft) sets `open = true`. After commit (`useLayoutEffect` / `requestAnimationFrame`), the form locates `[data-node-field="${name}"]` or `[data-node-group="${name}"]`, scrolls it with `scrollIntoView({ block: 'center' })`, and focuses its primary interactive control (`[id]` matched by label, group disclosure button, or first focusable input/button/textarea).
  - Hand-written forms (`RuleSetEditForm`) can optionally register form-handled target paths in the same context; any unregistered schema target (including `http_client` when unexposed in `RuleSetEditForm`, or non-form `http_client` shapes alongside [#554](https://github.com/mderkach/metabox/issues/554)) falls through to `{ kind: 'json', open }`.
- **Per-entry `JSON` tab in `RuleSetsPanelForm`.**
  - When `form === RULE_SET_FORM.Edit`, `RuleSetsPanelForm` renders `<Tabs>` (`Form` | `JSON`) keeping `RuleSetEditForm` and `ConfigNodeRawEditor` (`path={ruleSetNodePath(editing)}`, `preserveNodeText={true}`, `onReplace={resetForm}`) mounted under `<Activity>`, matching `ConfigNodeEditor` and `RulePanel`.
  - This keeps the operator inside the Rule Sets side panel or mobile sheet for that specific rule set while preserving comments and formatting on subsequent edits.
  - For `ConfigSectionSettings` (`route` and `dns` scalar cards, which have no local `JSON` tab), a JSON-only scalar target resolves to a route navigation (`<Link to="/config/raw">`) carrying the section reveal path.
- **Popover focus handoff (`ConfigFieldHelp`).** Track a `navigatingRef` flag when the replacement button is activated; pass `finalFocus={(interaction) => (navigatingRef.current ? false : interaction === 'keyboard' ? trigger.current : true)}` on `PopoverContent` (resetting the flag after close) so Base UI does not pull keyboard focus back to the `?` help button after `open()` focuses the target control or `JsonTextarea`.

_Alternatives considered:_

- _Jump from `RuleSetEditForm` to the full-config `/config/raw` screen._ Rejected: loses the operator's place in Rule Sets, forces scrolling a whole-router `config.json`, and diverges from `ConfigNodeEditor` and `RulePanel`, which both provide an in-panel `JSON` tab.
- _Pre-populate `"http_client": { "detour": "" }` in the draft when clicking “Open HTTP client settings”._ Rejected: mutates the draft and dirties the Apply diff on a pure navigation action, violating `AC-151`, `AC-134`, and `AC-2`.

### 3. Locate existing JSON keys or unset-object insertion sites with `jsonc-parser`

Add a pure helper `jsonTargetSelection(text: string, targetPath: JSONPath, sourcePath?: JSONPath): { offset: number; length: number } | null` in `apps/web/src/shared/lib/jsonc.ts` and expose an imperative `revealField(targetPath, sourcePath)` / `revealSelection` prop on `ConfigNodeRawEditor` and `JsonDraftEntry`:

1. Parse `text` with `parseTree(text, undefined, DIALECT)` so comments and trailing commas preserve exact character offsets.
2. **Target key present**: `findNodeAtLocation(tree, targetPath)` locates the target value node. When its parent is a `property` node with key child `keyNode = parent.children?.[0]`, return `{ offset: keyNode.offset, length: keyNode.length }` so `JsonTextareaHandle.select` highlights `"http_client"` and centers it vertically.
3. **Target key absent**: Walk prefixes of `targetPath` down to the deepest existing `object` node `container` in `tree` (for `['http_client']`, the rule-set root object). Compute a zero-length caret (`length: 0`) inside `container` without editing `text`:
   - If `sourcePath` is provided and resolves to a property directly inside `container` (for example, `"download_detour": "proxy"` in the same rule-set object), return `{ offset: sourceProperty.offset + sourceProperty.length, length: 0 }` (right after the deprecated property, before any trailing comma or newline).
   - Otherwise, if `container.children` is non-empty, return `{ offset: lastProp.offset + lastProp.length, length: 0 }`; if `container` is empty (`{}`), return `{ offset: container.offset + 1, length: 0 }`.
4. **Deferred execution across `<Activity>` tab switch**: Trigger `JsonTextareaHandle.select(range.offset, range.length)` in `useLayoutEffect` once `activeTab === 'raw'` is visible, ensuring `textarea.clientHeight` and `getComputedStyle(textarea).lineHeight` are non-zero when computing vertical centering.

## Risks / Trade-offs

- [Keyboard activation of the replacement action inside Base UI `Popover` is overridden by popover close focus restoration] → Suppress `PopoverContent` `finalFocus` when closing via the replacement action and assert active `document.activeElement` after keyboard `Enter`/`Space` in browser/end-to-end tests.
- [Calling `JsonTextareaHandle.select` while the `JSON` tab is still hidden under React `<Activity>` computes `scrollTop` from zero height] → Queue the pending JSON target request in editor state and execute `select` inside `useLayoutEffect` only after `activeTab === 'raw'` commits visible layout.
- [Opening `ConfigNodeFormBooleanGroupField` details on click normally calls `toBooleanGroupObject` and writes to form state] → Separate visual disclosure expansion from value conversion, or only target fields that exist without object synthesis, verifying in tests that `ConfigDocumentStore` text and revision remain identical before and after following any replacement link.
- [Parallel work on [#554](https://github.com/mderkach/metabox/issues/554) may expose basic `http_client` fields in `RuleSetEditForm`] → Because `resolveTarget` checks registered form controls before falling back to the rule set's `JSON` tab, `option.RemoteRuleSet.DownloadDetour` → `http_client` resolves in both states (focusing the form control when applicable, or jumping to JSON when `http_client` is JSON-only) without changing catalog metadata.
- [Panel visual or layout regressions at narrow widths when `ConfigFieldHelp` renders an action button and monospace key] → Follow [ADR-0078](../../../docs/adr/ADR-0078-gate-panel-design-with-the-impeccable-detector-a-brief-and-an-independent-critique.md): keep `wrap-anywhere` and `max-w-[calc(100vw-2rem)]` on `PopoverContent`, enforce 44 px coarse-pointer height, run `pnpm --filter web check:design`, stress-test long keys/translations at 320–375 px, and run an independent `impeccable critique`.

## Migration Plan

Regenerate and commit `apps/web/src/shared/api/fieldMetadata.generated.ts` and `apps/metaboxd/internal/mcp/fields.generated.go` via `make schema` in the same commit as `tools/schemagen` changes. Existing router configurations, drafts, and MCP clients require no migration. Reverting the generator and frontend commits restores static replacement labels in field help.
