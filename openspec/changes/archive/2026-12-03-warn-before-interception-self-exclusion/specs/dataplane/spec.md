## MODIFIED Requirements

### Requirement: AC-53 Dataplane settings are applied with a confirmation window

Changing the access control list (ACL) or dataplane DNS settings SHALL go through model validation, a write to OpenWrt's settings (UCI), service reload, a confirmation window, and automatic rollback to the previous model at the deadline if the change is unconfirmed. The existing apply log SHALL name the request address when its address-based check finds that an enabled interception change with resulting mode `listed` takes the address out of interception, and state when the change will roll back without confirmation.

The daemon SHALL offer a read-only assessment for the submitted model and section version. The assessment compares saved and proposed interception rules given the available request address, and reports predicted removal, retained interception, uncertainty, or that the self-exclusion check does not apply. It SHALL report uncertainty when the request address or the effect of a rule is needed and cannot be established. The dataplane apply response SHALL include the assessment evaluated against the model and section version accepted for that request.

The panel SHALL assess the exact candidate in the review dialog before the operator can apply it from the Devices switch, the Devices address and subnet list, or Simple → Interception. It SHALL show the predicted loss or uncertainty in that dialog, before any write, and allow the operator to cancel or proceed. The assessment SHALL describe the change to interception without predicting the availability of the panel or the internet. These behaviors apply the separation of review and apply (UX-2) and of prediction and observation (UX-8).

#### Scenario: An unconfirmed change rolls back

- **GIVEN** a change of the dataplane model was written and the service reloaded
- **WHEN** the confirmation window ends without a confirmation
- **THEN** the previous model is restored

#### Scenario: A confirmed change stays

- **GIVEN** a change of the dataplane model inside its confirmation window
- **WHEN** the change is confirmed
- **THEN** the window closes and the new model stays

#### Scenario: Excluding the administrator's own address is noted

- **GIVEN** the administrator's address is intercepted as part of a listed subnet
- **WHEN** an ACL change excludes that address, and when another change keeps it listed
- **THEN** the daemon log of the first apply notes that the request address leaves interception, and the second notes nothing

#### Scenario: Removing the current device's listed address is warned before Apply

- **GIVEN** the daemon can assess the request IPv4 address and its exact address entry is the only rule that puts it under interception
- **WHEN** the owner reviews a proposed change that removes that entry and keeps mode `listed`
- **THEN** the assessment reports that the address would leave interception and the panel warns next to Apply
- **AND** cancelling leaves the dataplane model and service unchanged
- **AND** proceeding starts the existing transaction and records the existing warning with the request address in the apply log

#### Scenario: Removing coverage by a subnet is warned before Apply

- **GIVEN** a listed subnet currently puts the request IPv4 address under interception
- **WHEN** the owner reviews either an explicit address exclusion within the kept subnet or a proposed list that drops the last matching subnet
- **THEN** the assessment reports that the address would leave interception
- **AND** the warning explains whether the address was explicitly excluded or loses its subnet coverage

#### Scenario: Keeping the current device intercepted shows no self-exclusion warning

- **GIVEN** the request address stays intercepted under a matching address or subnet in the proposed rules
- **WHEN** the owner reviews the change
- **THEN** the assessment reports retained interception and the panel shows the existing review without a self-exclusion warning
- **AND** applying the change makes no self-exclusion entry in the log

#### Scenario: An uncertain assessment is visible without inventing a device address

- **GIVEN** the candidate changes interception scope and the daemon only sees a proxy peer or otherwise lacks a usable request address
- **WHEN** the owner reviews the change
- **THEN** the panel says that the current device's address could not be determined and the effect on it is unknown
- **AND** neither the assessment nor the panel supplies the proxy address as the device address
- **AND** the owner can cancel or proceed with the normal confirmation window
- **AND** an uncertain MAC-dependent outcome is also shown as uncertain when a valid address is available

#### Scenario: A stale assessment cannot authorize another candidate

- **GIVEN** the review used an earlier section version, or the owner changed the candidate after opening it
- **WHEN** the panel detects the change or the daemon rejects the submitted version
- **THEN** the owner must review the fresh candidate before it can be applied
- **AND** the rejected request writes neither settings nor transaction state

#### Scenario: Simple uses the same assessment as Devices

- **GIVEN** a supported interception scope edit in Simple removes the current device's only listed IPv4 entry
- **WHEN** the owner opens the existing scope review
- **THEN** the same daemon assessment and warning appear before Apply
- **AND** the displayed current and proposed scope, the launch and return focus, and the post-apply confirmation window are preserved
