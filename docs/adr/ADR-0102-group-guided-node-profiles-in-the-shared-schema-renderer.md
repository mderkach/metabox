# ADR-0102. Group guided node profiles in the shared schema renderer

- Status: Accepted
- Date: 2026-12-06
- Deciders: repository owner

## Context and problem statement

The Outbounds editor can import a share link or add a node from a type preset. The generic form can edit the resulting VLESS node and already orders several REALITY fields. A user who receives individual connection values still has to find the right settings across the security and transport branches. In particular, the XHTTP transport belongs to a tagged union that the generic form presents as a JSON field. The first guided profile approved in [#266](https://github.com/mderkach/metabox/issues/266) is an outbound with VLESS, REALITY security, and XHTTP transport.

The [schema-renderer decision](./ADR-0035-render-node-forms-from-the-generated-schema.md) and [field-catalog decision](./ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md) already cover widget selection and field descriptions. The [text-editing decision](./ADR-0004-edit-config-text-in-place-on-the-client.md) governs writes to the configuration draft.

## Decision drivers

- Give a user with individual provider settings one place to enter the connection details and correct dependent errors.
- Keep the shared schema, validation, field help, and advanced controls available as the fork changes.
- Stage complete new nodes through the existing draft flow and preserve the authored values and comments of existing nodes across Form and JSON.
- Make a minimal new connection acceptable to the core version pinned for the installer and test bench.

## Considered options

1. **Extend the shared renderer with a profile-specific override.** Select the XHTTP schema branch, group the essential fields, and use the renderer for both staging and editing. A small profile model owns dependencies and creation defaults while the common form keeps validation, widgets, and editing behavior together. **Chosen.**
2. **Build a separate bespoke form.** A dedicated component would control each field and interaction directly. It would also need to map the result back to the same node, reconcile the generic advanced controls with its own state, and keep validation in step with the generated schema.
3. **Keep the type preset and generic editor.** This would preserve automatic coverage with little maintenance. A user would still have to stage a partial node and find the XHTTP settings inside a JSON field.

## Decision outcome

- In Routes → Editor → Outbounds, the named profile stages one node after validation. The shared renderer also groups recognized existing nodes with the same protocol, security, and transport. Other nodes continue through their existing form or JSON editor.
- The profile selects the generated XHTTP schema variant. Common widgets render Connection, REALITY, and XHTTP fields. The existing advanced editor exposes additional settings. Descriptions use the shared catalog, with the transport variant in the lookup so fields such as Host and path have help for XHTTP.
- The creation preset enables TLS, REALITY, and uTLS, selects the Chrome fingerprint, and sets the XHTTP transport. On sing-box-extended `v1.14.3-extended-2.7.3`, the decoder rejects omitted XHTTP padding before it can use the transport default. The new node therefore gets `x_padding_bytes: "100-1000"` for the main transport and, when present, the configured download branch. The user's valid explicit range takes precedence.
- Form and node JSON share the live configuration draft. The profile patches changed keys in the existing JSON with comments (JSONC), preserves untouched values, and keeps creation defaults out of edits to existing nodes. An explicit key removal in JSON is reflected when the user returns to Form.

## Consequences

### Positive

- The new-node and existing-node paths use the same labels, value controls, and advanced editor. Users can correct a validation error where it occurs and navigate to the affected field.
- A small form edit leaves provider-specific transport parameters and neighboring comments in the file, even when the main form does not display those settings.

### Negative

- The profile depends on the shape of the generated XHTTP branch and on the pinned decoder's handling of padding. A core upgrade needs a schema review and a repeat of the minimum-config check.
- New guided profiles need their own choice of essential fields, dependent checks, and fixtures.

### Neutral or deferred

- The remaining forms are tracked in [#266's follow-up list](https://github.com/mderkach/metabox/issues/266#issuecomment-7460770001) as issues #543–#554.
- The web share-link importer still omits XHTTP padding on the pinned core. The import path is tracked in [#555](https://github.com/mderkach/metabox/issues/555).

## Compatibility, migration and rollback

Existing configurations keep their authored shape and need no migration. The change uses the existing draft and Apply contract. Reverting the guided form restores the generic editor and type-based add flow. Nodes created by the guided form use the fork's existing configuration format and remain readable.

## Validation

- [The profile model](../../apps/web/src/features/Config/ConfigNodeForm/model/ConfigNodeForm.vlessXhttp.ts) selects and validates the profile and supplies its creation defaults. [The guided add panel](../../apps/web/src/pages/Section/ui/SectionPanelGuidedAdd.tsx) stages a complete node through the existing insert path.
- [The field catalog generator](../../tools/schemagen/fieldmetadata.go) and [field lookup](../../apps/web/src/features/Config/ConfigNodeForm/ui/ConfigNodeForm.labels.ts) scope transport descriptions. `make test-schemagen` checks that XHTTP Host and path descriptions stay separate from the shared transport metadata.
- [The node JSON editor](../../apps/web/src/entities/Config/model/Config.rawEntry.ts) applies leaf-level changes to the draft. [SectionGuidedProfiles.test.tsx](../../apps/web/src/pages/Section/__tests__/SectionGuidedProfiles.test.tsx), [SectionGuidedProfiles.browser.test.tsx](../../apps/web/src/pages/Section/__tests__/SectionGuidedProfiles.browser.test.tsx), and `pnpm --filter web test:e2e --project=chromium --workers=1 manualVlessXhttp.e2e.test.ts` exercise staging, dependent errors, and preservation of advanced settings and comments across Form and JSON.
- The [verification document](../Verification.md) records the minimum-config `sing-box check` on a disposable bench and the browser acceptance scenarios.

## Links

- [The config editor specification](../../openspec/specs/config-editor/spec.md)
- [The scope decision in #266](https://github.com/mderkach/metabox/issues/266#issuecomment-7460682468)
- [The pinned XHTTP decoder and padding default](https://github.com/shtorm-7/sing-box-extended/blob/v1.14.3-extended-2.7.3/option/v2ray_transport.go)
