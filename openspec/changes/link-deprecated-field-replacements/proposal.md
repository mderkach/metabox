# Link deprecated field help to replacement settings

## Why

Contextual help on a deprecated configuration field already names its replacement setting ([#263](https://github.com/mderkach/metabox/issues/263)), such as `http_client` on a remote rule set with `download_detour` or `disable_path_mtu_discovery` on a Hysteria node with `disable_mtu_discovery`. The operator still has to hunt for that setting across collapsed groups, advanced disclosures, or the entry's JSON view. [Issue #541](https://github.com/mderkach/metabox/issues/541) adds direct navigation from the deprecated field's help to its replacement setting on the same config entry without altering the draft.

## What Changes

- Emit validated, entry-relative replacement target metadata from `tools/schemagen` and `tools/schemagen/fieldnotes.json` into the panel field catalog when a deprecated field maps to a single non-deprecated setting on the same config entry or section.
- Add an actionable control inside contextual field help for a deprecated field when the active entry editor can open its replacement setting:
  - When the active form exposes a control for the replacement path, following the action closes the help popover, expands any collapsed group or advanced disclosure along the path, and focuses that control for the same config entry, even when the replacement field is unset.
  - When the replacement setting is editable only in JSON for that entry (including `http_client` on a remote rule set while the rule-set form leaves it to JSON, exposed through `Form` and `JSON` tabs in the rule-set edit panel), following the action switches to the JSON view for that entry or section, focuses the editor at the replacement key if present or at an insertion site inside the containing JSON object if unset, and names the exact JSON key to add in the help.
  - When a deprecated field has no single-entry replacement target (such as a removed option or a setting migrated to another config section) or is shown outside an entry editor, show plain text guidance with no dead or disabled link.
- Preserve the draft untouched when following a replacement link: configuring the replacement and removing the deprecated key remain separate user actions.

## Capabilities

### Modified Capabilities

- `config-editor`: adds acceptance criterion `AC-151` for navigating from a deprecated field's contextual help to its replacement form control or JSON location on the same config entry while keeping the draft unchanged.

## Impact

`tools/schemagen` (`fieldmetadata.go`, `fieldnotes.json`) and its generated catalog (`apps/web/src/shared/api/fieldMetadata.generated.ts`, `apps/metaboxd/internal/mcp/fields.generated.go`), contextual field help (`apps/web/src/shared/ui/ConfigFieldHelp.tsx`), schema and section node editors (`ConfigNodeForm`, `ConfigNodeEditor`, `ConfigSectionSettings`), the remote rule-set edit panel (`RuleSetsPanelForm`, `RuleSetEditForm`, `ConfigNodeRawEditor`), JSON path range helpers (`apps/web/src/shared/lib/jsonc.ts`), and their unit, browser, and end-to-end verification scenarios. Existing config files and the read-only Model Context Protocol (MCP) field reference response format require no migration.

## Out of scope

- Automatic migration that copies or rewrites a deprecated field's value into its replacement or deletes the old key on navigation; edits remain explicit operator actions under acceptance criterion `AC-134`.
- Adding dedicated form fields for settings currently left to JSON; manual form review and download option controls for remote rule sets belong to [#554](https://github.com/mderkach/metabox/issues/554) (once a replacement setting gains a form control, the same replacement target metadata resolves to that control).
- Multi-section migrations where a deprecated option was replaced by entries in a different config section or rule action (for example, `geosite` and `geoip` moving to `route.rule_set`, or inbound `domain_strategy` and outbound `override_address` moving to routing rule actions), which retain plain text guidance.
- Guided manual profile forms for other outbound, inbound, and endpoint types ([#543](https://github.com/mderkach/metabox/issues/543)–[#553](https://github.com/mderkach/metabox/issues/553)).

## Open questions

None.
