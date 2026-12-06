# Design

## Context

- **Routes → Simple.** [The connection dialog](../../../../apps/web/src/pages/SimpleRoutes/ui/SimpleRoutesAddDialog.tsx) accepts one server share link or an HTTP(S) subscription URL. A supported link supplies the connection settings and can go straight into the draft. The dialog handles recognized server duplicates and reports omitted VLESS parameter names.
- **Routes → Editor → Outbounds.** [The add panel](../../../../apps/web/src/features/Config/ConfigNodeAdd/ui/ConfigNodeAddForm.tsx) puts link import above manual type and name. Manual creation inserts a [type preset](../../../../apps/web/src/entities/Config/model/Config.nodePreset.ts). A VLESS preset starts REALITY and uTLS but leaves XHTTP and provider values to the next edit. The [node editor](../../../../apps/web/src/widgets/Config/ConfigNode/ui/ConfigNodeEditor.tsx) offers Form and JSON, with raw-only handling for unrecognized objects. The existing VLESS override groups REALITY fields but lacks a guided XHTTP add path.
- **Proxies.** The operator can identify server sources, change a selector and test latency. [The Proxies contract](../../../specs/proxies/spec.md) belongs to runtime use and discovery. A manually entered connection is authored in the config editor.

The [link parser](../../../../apps/web/src/features/Config/ConfigNodeAdd/model/ConfigNodeAdd.link.ts) handles VLESS, VMess, Trojan, Shadowsocks and Hysteria2. For VLESS with REALITY and XHTTP it maps connection and REALITY values plus XHTTP Host, path and mode. Use it when a valid share link contains the settings the server needs. Separate values, correction of an existing connection, or a required option omitted by import call for the editor. The warning for omitted parameters names their keys. On the pinned core, the current parser does not initialize XHTTP padding, so the resulting node requires a manual setting before it can be applied. [Import follow-up](https://github.com/mderkach/metabox/issues/555)

## Design brief

- **Job.** In Operate mode, a router owner has the values from a provider panel or written setup instructions. They need to build or correct a VLESS server with REALITY and XHTTP, then see that the result is in the draft.
- **Direction.** Keep the add and edit sheets in Outbounds. Link import stays first and manual entry leads to a named VLESS / REALITY / XHTTP profile. Use the same sheet, draft language, field treatment and single primary action as the existing panel and the adjacent v11 link reference. Edit opens the same groups prefilled for recognized matching nodes and retains the Form / JSON tabs.
- **Sequence.** Group fields as Connection, REALITY and XHTTP. Address and port share a row when their labels and values fit. A visible disclosure names the kinds of additional settings available. The existing editor supplies those settings and existing field help. With edit, expose the presence of configured advanced options while keeping the main fields easy to scan.
- **Recovery.** Required fields are identified before submit. Group an error with its owning field and name the correction. Open a collapsed group that contains the first failing field and focus the field on failed creation. Keep entered values and use the existing draft and Apply path. Announce the draft outcome and return focus when a sheet closes.
- **Proof.** Review blank add, prefilled edit, invalid REALITY Short ID, and an expanded XHTTP group including a mode conflict. Exercise EN/RU at desktop and 375 CSS px, long names and endpoint values, keyboard focus and both themes. On the mock stand also check 320 CSS px and 200% text resize as required by the [UI workflow](../../../../apps/web/docs/guides/Design.md#ui-workflow).

## Decisions

### One connection profile

VLESS with REALITY and XHTTP is the first candidate because the owner identified it as the useful case and its three groups expose a gap in the existing type override. Extend the existing renderer path for that combination. A general-purpose VLESS form would also need to teach each transport and security branch. A Trojan TLS example would exercise fewer dependencies and address a lower-priority scenario. Hysteria2 and Naive have different credential and transport contracts and need separate briefs.

This table describes a single endpoint, a server-provided VLESS UUID, no VLESS flow extension, regular XHTTP defaults, and no separate download endpoint.

| In the guided form               | Config path                                 | When needed                                                                                                           |
| -------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Node name                        | `tag`                                       | A unique name used by Metabox and the config.                                                                         |
| Server address and port          | `server`, `server_port`                     | Copy the dial address and an explicit port from the provider.                                                         |
| User UUID                        | `uuid`                                      | Copy the VLESS credential. Use the existing secret control.                                                           |
| Server name (SNI) and public key | `tls.server_name`, `tls.reality.public_key` | Copy both from the REALITY settings. The SNI can differ from the dial address.                                        |
| Short ID                         | `tls.reality.short_id`                      | Copy if the server supplies a non-empty ID. The core accepts empty or up to eight bytes encoded as hexadecimal pairs. |
| XHTTP path                       | `transport.path`                            | Copy when the server uses a path other than the implicit root. Retain the exact configured value on edit.             |

For a new node, select `type: vless`, `tls.enabled: true`, `tls.reality.enabled: true`, `tls.utls.enabled: true` and `transport.type: xhttp` through the profile. Offer the existing `chrome` preset for the required uTLS fingerprint, editable when the provider supplies another. Write an explicit XHTTP padding range of `100-1000` on creation for the main transport and any configured download block unless the user set that range. The pinned decoder rejects omitted padding before the transport can supply that runtime default. Keep disabled, absent, and explicitly configured settings as authored when editing.

| In advanced settings                       | Condition                                                                                                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XHTTP Host                                 | The provider supplies a separate HTTP host. Without it the core uses TLS server name, then the dial address.                                                           |
| XHTTP mode                                 | The provider requires `packet-up`, `stream-up` or `stream-one`. An omitted mode uses the core's `auto`.                                                                |
| XHTTP download                             | The provider supplies separate download settings. The core rejects a download block together with `stream-one`.                                                        |
| Other transport, dial and security options | The provider supplies extra values such as XHTTP `xmux`, a detour, or the supported REALITY hybrid key share setting. The existing editor shows the applicable fields. |

Reference the pinned fork's [REALITY client](https://github.com/shtorm-7/sing-box-extended/blob/v1.14.3-extended-2.7.3/common/tls/reality_client.go), [XHTTP options](https://github.com/shtorm-7/sing-box-extended/blob/v1.14.3-extended-2.7.3/option/v2ray_transport.go) and [XHTTP client URL construction](https://github.com/shtorm-7/sing-box-extended/blob/v1.14.3-extended-2.7.3/transport/v2rayxhttp/client.go). Core defaults describe the candidate configuration. Compatibility with the provider still depends on the values they give.

### One node document for Form and JSON

Use the shared [field catalog decision](../../../../docs/adr/ADR-0101-generate-one-config-field-catalog-for-the-panel-and-mcp.md) and the [schema form decision](../../../../docs/adr/ADR-0035-render-node-forms-from-the-generated-schema.md). Use localized catalog descriptions by registry, variant and field path. Add missing descriptions for fields in scope to the curated source through its generator. Keep instructional copy about the selected profile and error recovery in the existing UI localization. Delegate advanced controls, deprecation handling, and the raw fallback to the schema editor.

For new nodes, validate before insertion and use the existing insertion action and tag checks. For edits, update only changed paths in the current draft text with the existing node edit flow. Treat add-time defaults as add-time data. Prefill from literal authored values, including explicit values equal to defaults. Changes in JSON refresh affected fields, including clearing a field if JSON removed it. Opening a disclosure or changing tabs leaves the document as it was. Known nonmatching profiles keep the appropriate existing form. Unrecognized nodes follow the existing JSON-only policy.

## Risks / Trade-offs

- A plausible default can disagree with the server. Keep provider overrides available and verify the minimum fixture against the pinned core before claiming it can be configured.
- Conditions involving hidden settings can strand the user. Reveal and focus the owning field, with a message that names both options.
- Rebuilding a node could overwrite nested provider settings or comments. Exercise path-level changes on a fixture containing XHTTP download, transport tuning, TLS and dial settings.
- The guided form changes presentation and authoring only. Existing documents need no migration.

The implementation decision is recorded in [ADR-0102](../../../../docs/adr/ADR-0102-group-guided-node-profiles-in-the-shared-schema-renderer.md). Capture the scope decision and approved follow-ups in #266.
