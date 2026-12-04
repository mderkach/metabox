# Design

## Context

Simple has an empty editable document and a shared draft. The catalog's supported DNS paths require proven ingress, rule order and matching DNS transport. The rule and DNS pair already participates in the configuration Apply flow. The device list has its own revision and confirmation.

## Design brief

The user starts with a server link and wants a service to use it. Keep the four Simple sections from the v11 empty configuration. The connection form remains first. The DNS section offers "Set up DNS and interception" once Simple recognizes a supported first server. Ask for the TCP DNS server's IPv4 address and say that catalog services can use the imported connection while other traffic and DNS go directly. The one-line review summary identifies the server by name and exposes the complete draft in the normal Apply diff.

Device checkboxes preserve the user's local choices until the core config is kept. Show the reason beside the disabled review button. Then use the existing device scope review and Keep controls. Explain before staging and when enabling interception that the installed DNS redirect can affect all LAN devices. Use the same order, labels and actions at 375 px and on desktop in both themes.

## Decisions

- Start with the pinned extended core, a managed IPv4 dataplane configured in listed mode with no sources and a stopped or managed core, and a single plain TCP VLESS outbound with a literal IPv4 server. An explicit DNS address supplies a direct default and a second TCP resolver whose detour is the exact VLESS tag. Direct remains the traffic default and also supplies hostname resolution for catalog downloads.
- Use the router's existing ports and bypass mark for redirect, tproxy and loopback DNS. The first route rule sends the dedicated DNS input to the DNS router. The next sniffs HTTP and TLS only on redirect and tproxy. Catalog route checks start behind these rules. The catalog verifies the configured listeners and mark against the current dataplane before authorizing the matching DNS path through the VLESS server.
- Keep config apply and interception separate under the existing transactions. Device scope remains local while the startup draft is pending. The config can therefore start and pass verification before selected devices start using it.
- Preserve the ordinary catalog proofs and fail closed on overrides, changed defaults, unfamiliar ingress, or advanced exit and dialing settings. Require receiver evidence before shipping a new mapping, following [ADR-0095](../../../docs/adr/ADR-0095-verify-catalog-dns-paths-at-the-receiver.md) and the [managed interception wiring](../../../docs/adr/ADR-0047-set-up-lan-interception-in-the-singbox-init-script.md).

## Risks and trade-offs

Some providers supply only advanced VLESS, another protocol or a dynamic subscription. Their existing import remains available, and this setup does not advertise support for those paths. Domain matching on intercepted traffic depends on a protocol the core can recognize. The starter keeps unmatched traffic direct and does not promise to classify encrypted or unrecognized names.
