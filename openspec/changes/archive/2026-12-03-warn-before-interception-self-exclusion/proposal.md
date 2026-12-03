# Warn before an interception change excludes the current device

## Why

[Issue #369](https://github.com/mderkach/metabox/issues/369) asks the panel to show the warning required by AC-53 while the router owner can still cancel. Today the warning is available only in the daemon log after the owner has chosen Apply.

## What Changes

- Ask the daemon to assess the proposed interception scope against the current dataplane settings before starting the apply transaction.
- Show a warning in the existing review dialog when the current device would leave interception. Explain when the daemon cannot determine the impact. Show the same result on Devices and in Simple → Interception, with English and Russian copy. Use the same wording for the Interception switch and its confirmation.
- Keep the existing apply log, explicit confirmation and automatic rollback at the end of the confirmation window.

## Capabilities

### Modified Capabilities

- `devices` — call the per-device switch “Interception” in the existing device and subnet requirements.
- `dataplane` — extend AC-53, “Dataplane settings are applied with a confirmation window,” with a read-only assessment and the panel behavior before Apply.

## Impact

The daemon dataplane HTTP contract and the panel's device routing feature gain a preview step. The mock stand provides fixtures for the assessment and keeps the existing transaction controls.

## Out of scope

- Interception rule semantics, address and MAC list formats, DHCP and neighbor discovery, and assurance that the panel or the internet will remain reachable.
- A trusted reverse-proxy configuration or other new source of browser identity.
- Changes to the Devices layout, Simple's editable model restrictions, the configuration Apply flow, or the confirmation and rollback protocol.

## Open questions

None.
