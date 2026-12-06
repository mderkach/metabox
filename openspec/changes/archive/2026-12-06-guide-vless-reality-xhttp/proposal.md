# Proposal

## Why

[Issue #266](https://github.com/mderkach/metabox/issues/266) covers people who receive connection settings as separate values. The editor can import a VLESS link and can generate a form for VLESS, but manual creation first inserts a template and leaves XHTTP settings in the generic editor.

## What Changes

- Add a guided add and edit form for a VLESS outbound with REALITY and XHTTP in Routes → Editor → Outbounds.
- Group the connection, REALITY, and XHTTP settings. Use the shared field catalog for descriptions and the existing schema editor for advanced settings.
- Stage creation as one node and preserve the existing node document when changing individual fields in Form or JSON.

## Capabilities

### Modified Capabilities

- `config-editor` adds the guided add and edit scenario for VLESS with REALITY and XHTTP under the existing renderer coverage.

## Impact

The outbound add flow, the node form and its existing Form / JSON editor, localized field help, and the mock stand regression checks.

## Out of scope

- Other VLESS transport and security combinations, Hysteria2, Naive, and the other candidates in #266. Each approved follow-up gets its own issue.
- Share-link parsing and server management from Simple or Proxies.
- The overall [novice redesign acceptance](https://github.com/mderkach/metabox/issues/395), [target hardware measurements](https://github.com/mderkach/metabox/issues/243), and release candidate.

## Approval

The owner approved VLESS with REALITY and XHTTP as the only guided profile in the first delivery. [Scope decision](https://github.com/mderkach/metabox/issues/266#issuecomment-7460682468)

## Open questions

None.
