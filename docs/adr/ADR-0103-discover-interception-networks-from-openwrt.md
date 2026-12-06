# ADR-0103. Discover interception networks from OpenWrt

- Status: Accepted
- Date: 2026-12-06
- Deciders: Repository owner

## Context and problem statement

The interception service matches incoming Linux interfaces. Operators configure logical networks in OpenWrt, and their names may differ from the device names matched by the firewall. Multiple logical networks can also share one Linux device. Settings needs choices that reflect the router's current topology and preserve saved values when a network is down or the inventory cannot be read.

## Decision drivers

- Resolve logical networks to the device the firewall actually matches.
- Require explicit evidence before offering an interface for new interception.
- Preserve the configuration across temporary inventory and network failures.

## Considered options

1. **Read netifd and firewall membership:** shows logical names and resolved devices, groups aliases, and can distinguish upstream, local and unresolved roles using existing OpenWrt tools. Some custom topologies provide insufficient evidence. **Chosen.**
2. **List Linux interfaces only:** reports link names without depending on configuration parsers. It cannot reliably identify which interfaces belong to local networks, and includes loopback, uplinks, and lower-layer devices that may not be the firewall match. **Rejected.**
3. **Leave the interface list in UCI:** retains complete operator control, including unusual setups. It still requires the operator to resolve interface names outside Settings and does not provide discovered choices. **Rejected as the panel workflow.**

## Decision outcome

Expose a read-only inventory separately from the versioned interception model. Use the outgoing route and firewall evidence to identify uplinks, known IPv4 firewall forwarding toward an IPv4 uplink as evidence for local networks, and represent missing or conflicting evidence conservatively. Group only on a resolved Linux Layer 3 device. The picker offers active local devices, omits known uplinks and loopback, and keeps previously saved values visible even when the inventory does not include them.

## Consequences

- The panel can show recognizable names while submitting the Linux devices that the firewall uses.
- Unclassified networks need a configuration correction or expert maintenance in OpenWrt. A discovery failure can block network selection while other valid edits preserve the existing list.
- The daemon depends on the router's netifd and firewall metadata for discovery. The saved dataplane remains the source of truth for application.

## Compatibility, migration and rollback

Existing settings, lists and versioned Apply payloads keep their format. Discovery makes no write and has no data migration. Reverting the inventory code leaves the currently saved interfaces usable by the daemon.

## Validation

- Fixture coverage in [the network inventory tests](../../apps/metaboxd/internal/dataplane/networks_test.go).
- Authenticated read and response coverage in [the HTTP inventory tests](../../apps/metaboxd/internal/httpapi/networks_test.go).
- The [inventory implementation](../../apps/metaboxd/internal/dataplane/networks.go) and [inventory handler](../../apps/metaboxd/internal/httpapi/networks.go) own this contract.

## Links

- [ADR-0047. Set up LAN interception in the sing-box init script](ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md)
- [OpenWrt netifd interface status and dump](https://github.com/openwrt/netifd/blob/master/ubus.c)
