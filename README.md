<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.webp" />
  <img src="docs/readme/banner-light.webp" alt="metabox" width="100%" />
</picture>

**See what your router does with traffic — and change it**

Edit the config in forms, apply it with automatic rollback, see where every connection goes.

[![license](https://img.shields.io/badge/license-GPL--3.0--or--later-blue?style=flat-square)](./LICENSE)
![release](https://img.shields.io/github/v/release/mderkach/metabox?include_prereleases&style=flat-square)
![OpenWrt](https://img.shields.io/badge/OpenWrt-25.12%20%7C%20SNAPSHOT-00B5E2?style=flat-square)
![arch](https://img.shields.io/badge/arch-aarch64-lightgrey?style=flat-square)

**English** · [Русский](./README.ru.md)

</div>

---

metabox is a web panel for managing traffic on your router. It is for router owners who route traffic through a routing core and want to manage it in a browser instead of editing JSON by hand over SSH.

Today metabox works with OpenWrt and the sing-box-extended routing core.

A hand-edited config breaks easily: one wrong field, and the router loses internet until you fix it from a terminal. metabox shows the config as forms and checks every value before saving. Apply restarts the routing core, checks that it works, and rolls back to the previous version if a check fails. It also rolls back if you do not confirm in the panel within a minute that the connection is still alive.

metabox installs on the router as one apk package. It contains the `metaboxd` daemon with the built-in panel, the service that runs sing-box, and optional interception of LAN traffic.

**Status:** pre-release. Tested only on a Banana Pi BPI-R4 Pro (aarch64).

<img src="docs/screenshots/desktop/overview.png" alt="Overview" />

## Features

- Routing rules: search (including by LAN device name) and filters by action, outbound, and LAN device, add, delete, reorder; a form for each rule or the raw rule as JSON
- Rule sets: open a row to see its source and the rules that use it. Remote sets also show when the core last checked the address and the size of the saved copy.
- Every config section as a form generated from the sing-box-extended schema; unknown fields are kept and marked
- Field help shows the exact JSON key and available guidance. Existing deprecated values stay visible, can jump directly to their replacement setting in Form or JSON without altering the draft, and can be edited or removed separately.
- The whole config as text, with credentials masked by default (read-only until **Show secrets**), configurable indentation (`Auto`, `2 spaces`, `4 spaces`, `Tab`), `Enter` auto-indent, and a masked-by-default line-by-line diff with a reveal toggle before applying
- Apply with health checks and automatic rollback; version history with restore
- Connections: live list with filters, CSV and JSON export, and which rule routed each connection
- Proxies: node groups showing configured selection behavior (manual switching for manual-choice groups, automatic selection otherwise), latency tests, server source inventory with group memberships and configured references, and subscription updates
- Import a VLESS server from a link. The form lists skipped parameters before the server goes into the draft.
- Devices from DHCP leases, with a per-device switch to turn traffic interception on or off, an expandable detail view of matching rules and bounded open connections (with a link to filtered Connections), and a shortcut to draft a device rule in **Simple**
- How metabox works walks through one live connection and explains the panel terms. Open it from Help in the desktop sidebar footer or from More on a phone.
- Overview: core status and controls, Needs attention block, traffic shares (proxy, direct, and blocked connections from the core log), outbounds with their rules and usual latency, open connections, top devices, and router load, temperature and memory
- Core logs, traffic interception diagnostics with named failures for the policy routing rule, local route, and DNS forwarding, scoped service route checks opened from **Simple**, and a previewable redacted diagnostic bundle with an optional bounded reproduction trace
- Read-only MCP endpoint for AI agents such as Claude Code
- Light and dark theme, English and Russian, desktop and phone layouts
- Static DNS vs traffic path alignment check in **Routes** → **Simple** and **JSON**, with linked findings, explanations, honest `unknown` boundaries, and safe draft-only DNS repairs preserving JSONC formatting

### Set up a service route from an empty configuration

Open **Routes** → **Simple** with an empty, editable config.

If you have a plain TCP VLESS link with an IPv4 server address and a managed OpenWrt router in listed mode with no devices selected, you can complete setup in **Simple**:

1. Import the link through **Server or subscription**. Open **Interception settings** and choose the devices for your rules.
2. Under **Set up DNS and interception**, enter the IPv4 address of a DNS server that accepts TCP and choose **Add setup to draft**. Other traffic and DNS use the direct connection.
3. In **Rules**, choose **Add service**. Select the catalog source, your server and its DNS resolver. Review the paired changes and add them to the draft.
4. Apply and keep the configuration. Then review and apply the device selection. If interception was off, the second review offers **Enable interception**. Confirm the second change too.

For other links and existing custom setups, use the supported paths below.

1. Under **First steps**, choose **Server or subscription** and paste a server link or an HTTPS subscription URL. Review the recognized settings and any skipped parameters for a server. For a subscription, review its name, group and refresh interval. Select **Add to draft**. The router fetches a new subscription on **Apply**.
2. If the draft only has the imported connection, prepare a supported traffic and DNS path in **Editor**. One supported setup uses a SOCKS or mixed inbound for traffic addressed by domain, and a dedicated direct inbound that the first routing rule sends to the `hijack-dns` action. For a direct service route, use a plain direct outbound and a TCP DNS resolver with an IPv4 address and no detour. Set the first resolver in **DNS servers & options**.
3. Back in **Simple**, select a suggested service in **Rules** or choose **Add service**. Pick the service and its catalog source, then choose an eligible outbound in **Send traffic through** and check **DNS resolver**. If you imported a subscription, use a separate supported outbound for the catalog pair, such as a direct connection or a compatible SOCKS5 server. If there is no compatible service assignment, select an eligible resolver. Review the positions of both rules under **Draft changes**, then select **Add to draft** to stage the pair together.
4. To assign DNS separately for the domains shown under a supported path, open **DNS settings** → **DNS assignment**. Choose an eligible resolver for direct connections, proxied connections or a specific outbound. Use **Add server** to extend the DNS inventory. Adding a server leaves the existing assignments in place.
5. If the router already has supported managed interception, open **Interception settings**. Set the scope to **Selected devices** and use **Choose devices**, or select **All devices** explicitly. **Review scope change** shows the current and proposed scope. The dialog warns if the change would turn off interception for the device you’re using or if metabox cannot check the effect on your traffic. To apply it, select **Apply interception** and confirm with **Connection works, keep it** before the countdown ends. If it expires, the previous scope returns. This is a separate operation and preserves the configuration draft.
6. Switch among **Simple**, **Editor** and **JSON** to inspect the same draft. The first **Apply** opens **What goes to the device**. Review **Routing rule changes** and **Node and parameter changes**, then expand **Text of the changes** for the line-by-line diff. Select **Apply** in the dialog to start the checks and apply the config.

If the core rejects the config, the panel shows the error and keeps the draft for correction. After a successful restart and health check, select **Link is alive, keep it** within one minute. If confirmation expires, the router restores the previous config and the panel keeps your edits in the draft. For a manual restore, open **Version history** and choose **Restore** on a saved version. It goes through the same checks and confirmation.

### Add common manual profiles and remote rule sets

If your provider gave you connection settings separately, open **Routes** → **Editor** and choose **Add node**:

- **Outbounds**: choose **VLESS · REALITY · XHTTP**, **VLESS (Vision / TLS)** (raw TCP with `xtls-rprx-vision` or certificate TLS/REALITY over WebSocket, gRPC, or HTTPUpgrade with flow-versus-transport conflict checks), **VMess** (connection, `security`/`alter_id` defaults matching `vmess://` import, TLS, and `tcp`/`ws`/`grpc`/`http`/`httpupgrade`), **Shadowsocks** (with 2022 base64 key validation and SIP003 plugin options), **Trojan (TLS)** (presets `tls.enabled: true` with optional SNI and transport overrides), **Hysteria2** (presets `tls.enabled: true` with port-hopping ranges, Salamander obfuscation, and BBR/Brutal bandwidth hints), **TUIC v5** (presets `tls.enabled: true` with UUID validation, QUIC/UDP relay overrides, and uTLS/REALITY rejection), **NaiveProxy** (presets `tls.enabled: true` with Cronet TLS checks, HTTP/2 vs QUIC, and dynamic `with_naive_outbound` build-tag warning), or **Direct** (minimal tag-only setup with dial options in **Advanced settings**).
- **Endpoints**: choose **WireGuard** to configure local interface prefixes, private key, and primary peer credentials while preserving any additional peers, AmneziaWG, and comments in the draft.
- **Inbounds**: choose **Mixed HTTP / SOCKS** to open a listener (defaulting to `127.0.0.1`) with bind-exposure guidance and client `users` accounts, or **TUN** to configure interface CIDR addresses, `stack` (with dynamic `with_gvisor` awareness), and OS routing toggles with upfront guidance distinguishing it from Metabox's managed OpenWrt `redirect`/`tproxy` interception.
- **Rule sets**: add or edit remote rule sets with specific URL validation messages, auto-expanded **More settings** when configured, `http_client` download routing (with conflict protection against deprecated `download_detour`), `initial_path`, and lossless `.srs`/`.json` format round-tripping.

To edit an existing node with a guided profile, select it in its section. **Form** and **JSON** edit the same draft, keeping untouched parameters and JSONC comments verbatim. Review the draft and select **Apply** to send the changes to the router.

### Set a server's usual latency

In **Proxies**, select the displayed norm or its pencil to set a server’s usual latency in milliseconds. Save with Enter or the check mark. **Return to auto** removes the override and uses the computed norm when available. These changes save immediately and do not require Apply.

### Inspect group behavior and server sources

Each group card in **Proxies** states how its active member is chosen: manual-choice groups allow picking the active member here, while automatic groups stay read-only for selection and retain latency tests. Each group footer lists known references in the applied configuration (rules, default route, parent groups, rule sets, and DNS servers) and marks unknown states explicitly when runtime or config evidence is incomplete.

Under **Where servers come from**, subscriptions list their servers alongside any servers added directly in `outbounds`, showing direct and nested group memberships, direct rule usage when outside all groups, or unattributed runtime outbounds whose source could not be resolved.

### Edit routing rules in place

In **Routes** → **Editor**, selecting a rule opens its editor directly below that row at both desktop and phone widths so its position and neighbours remain visible. Switch between **Form** and **JSON** over the same draft without applying, or follow **Open in whole config** to jump to that rule in the full JSON editor.

In **Domain** and **Domain and subdomains**, the rule form suggests full hostnames from current connections. Select a suggestion or type your own value and confirm it with Enter, a comma or a space. The open list stays stable while you type. Reopen it to get the latest suggestions.

If a new action would remove populated fields, the form lists them under **What to do**. Confirm the change or cancel to keep the rule. **Undo** in the confirmation message restores the previous rule while the action change is the latest config edit.

In **Routes** → **Simple**, select an outbound tile to see its rules. The tile shows the rule count, and the rule list offers **Clear filter**. A single outbound selection carries between **Simple** and **Editor**. If an Editor facet cannot carry over, Simple shows all its rules and offers a way back to that filter.

### Blocked connections on Overview

Overview reads the count of blocked connections from the core log: it requires `log.level` set to `debug` (or `trace`, the default when omitted) for `reject` rules and `info` (or lower) for `block` outbounds, with `log.disabled` off.

### Check an existing REALITY server

If a VLESS REALITY server stops answering after an upgrade, run a manual latency check in **Proxies**. Open the diagnostics beside the server and review the proposed hybrid key share setting where offered. Add it to the draft, apply and confirm the changes, then check the same server again. If it still does not answer, you can return that setting through the draft. Check for a new server link or refresh the relevant subscription before testing again. A failed latency check alone cannot identify the cause.

### Check how a service rule routes and resolves

In **Routes** → **Simple**, every applied service rule shows a **Check route** action next to its outbound in both **By type** and **In matching order** views (including filtered lists). Rules with unapplied draft edits are marked **Not applied** and explain that you need to **Apply** first.

Selecting **Check route** opens **Diagnostics** for that applied rule without sending any probe traffic automatically:

1. **Configured path and live core observations**: Diagnostics resolves the selected rule against the applied configuration revision and shows its configured outbound, active server, and DNS server, followed by matching connections already seen by the running core (use **Refresh observations** to update them).
2. **Scoped active checks**:
   - **Check route** runs router-originated **TCP / HTTPS**, **UDP / STUN**, and **DNS** probes only along paths the daemon can strictly bind to without side effects (for example, through a bound SOCKS5/HTTP inbound, a marked direct socket, or the router's `dns-in` / DoH resolver). If a proxied path fails, the probe reports the proxy failure and never falls back to a direct connection.
   - **Compare directly** is separate and never runs automatically; click it when you explicitly want side-by-side direct WAN TCP/HTTPS, UDP/STUN, and DNS probes from the router.
   - Router probes to IP-reflection or neutral targets verify only that egress or resolver path; whether traffic from a specific LAN device or browser hits the rule is shown by **Live core observations**.

### Export a diagnostic bundle and reproduction trace

In **Diagnostics**, the **Diagnostic bundle** card assembles a read-only troubleshooting JSON file locally without sending anything outside your LAN:

1. **Optional bounded reproduction trace**: choose a duration (`15 s`–`300 s`, default `60 s`) and select **Start trace** to capture verbose core and daemon log lines in bounded memory (`4 KiB`/line, `2,000` entries, `512 KiB`, auto-released after `15` minutes) without modifying saved configuration files or restarting the routing service. Normal verbosity is restored automatically when you stop the trace, when the timer expires, or on daemon shutdown.
2. **Preview and privacy disclosure**: select **Prepare bundle** to inspect every section and the exact formatted JSON before saving. Catalogued configuration secrets are replaced with `••••••`, URLs are masked after `scheme://host`, non-rule-name comments are stripped, and panel passwords, sessions, MCP tokens, TLS private keys, and raw custom list bodies are omitted. The card explicitly lists identifiers that remain visible (proxy hosts/ports, TLS SNI and public keys, subscription/rule-set hosts, LAN subnets, listed device IPv4/MAC addresses, rule names/conditions, `metabox_*` firewall counters, and plain-text hosts in core logs).
3. **Local download only (not a backup)**: **Download JSON** saves the exact previewed text locally. Exported bundles carry `"kind": "metabox.diagnostic-bundle"` and `"restorable": false` and are rejected by Apply before validation or disk writes.
4. **Interpreting `unknown` and unresolved states**: When a probe cannot bind strictly to the configured path (for example an internal outbound type with no bound inbound listener), when a path cannot be proved unambiguously against the applied revision, or when a target is unset or times out, the row stays **`unknown`** or **`unavailable`** and prints the specific reason instead of guessing. If the applied revision changed or the rule is draft-only, Diagnostics refuses to substitute another rule and asks you to return to **Simple** or apply first.

### Check DNS and traffic path alignment

When DNS queries for a domain leave through a different network path than the routed traffic itself, **Routes** → **Simple** (under **DNS settings**) and **Routes** → **JSON** highlight the same findings against the current draft revision:

1. **Inspect mismatches and explanations**: Each finding compares the destination's traffic outbound with its DNS resolver path (matching DNS rule or default DNS), links directly between **Simple** and **JSON** lines, and explains why they disagree.
2. **Honest `unknown` boundaries**: Rules with unconfirmed DNS ingress, IP-only or overlapping precedence conditions, unverified resolvers or outbound groups, or remote binary rule sets are reported as `unknown` or unrepairable without guessing.
3. **Safe DNS repair in the shared draft**: When the extended core version is verified and an unambiguous compatible DNS resolver already exists, **Stage DNS fix** updates or inserts the matching DNS rule in place without disturbing unrelated rules, rule priority, or JSONC comments, and rechecks the draft before committing. Review **Diff** and **Apply** or discard as part of the normal workflow.

### Update the panel and core

Open **Settings** → **System** → **Updates** to inspect installed and latest versions of `metaboxd` and `sing-box-extended` side by side. Daily automatic release checks are off by default; turn them on or select **Check now** at any time. One **Daemon internet requests** selector (`Direct` or a configured proxy outbound) controls both release checks/downloads and the daily rule set catalog refresh.

When a newer release is available, the sidebar footer shows **Update to `<version>`**, opening the release notes modal. One **Update** action installs the update: if the new panel release requires a newer core pin, metabox updates and confirms the core first, then upgrades `metaboxd`. Install actions and manual `.apk` upload stay disabled while an unapplied config draft or Apply transaction is active.

- **Preflight and staging**: before streaming any download or uploaded `.apk`, the daemon checks `MemAvailable`, `/tmp`, and `/usr/bin` with safety margins and refuses with exact bytes needed and available. Packages stay in `/tmp` (never `/overlay`).
- **Verification and rollback**: core packages are checked against the release `sing-box-extended.sha256` and guarded by an Apply confirmation window; `metaboxd` packages are verified with `apk verify` against `/etc/apk/keys` and installed by a detached one-shot `procd` helper (`/lib/metabox/self-update`) that rolls back to the signed `previous.apk` if `/healthz` does not report the target version.
- **Manual upload**: upload a signed `metaboxd` `.apk` offline from **Upload `.apk`…**. If no signed rollback package is cached in `/tmp` after a reboot, the daemon asks for the previous `.apk` or explicit confirmation before proceeding.

## Preview

<details>
<summary><b>Desktop</b></summary>

|                                  Rules                                   |                                   Proxies                                    |
| :----------------------------------------------------------------------: | :--------------------------------------------------------------------------: |
| <img src="docs/screenshots/desktop/rules.png" alt="Rules" width="420" /> | <img src="docs/screenshots/desktop/proxies.png" alt="Proxies" width="420" /> |

|                                     Connections                                      |                                   Devices                                    |
| :----------------------------------------------------------------------------------: | :--------------------------------------------------------------------------: |
| <img src="docs/screenshots/desktop/connections.png" alt="Connections" width="420" /> | <img src="docs/screenshots/desktop/devices.png" alt="Devices" width="420" /> |

</details>

<details>
<summary><b>Mobile</b></summary>

|                                   Overview                                    |                                  Rules                                  |                                     Connections                                     |
| :---------------------------------------------------------------------------: | :---------------------------------------------------------------------: | :---------------------------------------------------------------------------------: |
| <img src="docs/screenshots/mobile/overview.png" alt="Overview" width="220" /> | <img src="docs/screenshots/mobile/rules.png" alt="Rules" width="220" /> | <img src="docs/screenshots/mobile/connections.png" alt="Connections" width="220" /> |

|                                   Proxies                                   |                                   Devices                                   |                                 Logs                                  |
| :-------------------------------------------------------------------------: | :-------------------------------------------------------------------------: | :-------------------------------------------------------------------: |
| <img src="docs/screenshots/mobile/proxies.png" alt="Proxies" width="220" /> | <img src="docs/screenshots/mobile/devices.png" alt="Devices" width="220" /> | <img src="docs/screenshots/mobile/logs.png" alt="Logs" width="220" /> |

</details>

## Requirements

- OpenWrt 25.12 or SNAPSHOT. These versions use the apk package manager. OpenWrt 24.10 and older use opkg and are not supported.
- An aarch64 router. Packages are built for `aarch64_cortex-a53`, the architecture of mediatek/filogic firmware. Check yours with `cat /etc/apk/arch`.
- The `sing-box-extended` package. `metaboxd` depends on it, and the install script installs it. Tested version: `1.14.10-extended-2.7.6`.

## Install

1. On the router, as root, run the install script:

   ```sh
   wget -qO- https://mderkach.github.io/metabox/install.sh | sh
   ```

2. Put your sing-box config at `/etc/sing-box/config.json` (see [below](#where-do-i-get-a-sing-box-config)) and start the services. The package does not start them on install.

   ```sh
   /etc/init.d/metabox-singbox enable
   /etc/init.d/metabox-singbox start
   /etc/init.d/metaboxd enable
   /etc/init.d/metaboxd start
   ```

3. Open `http://<router IP>:8088`, for example `http://192.168.1.1:8088`, and set a password with **Set password** at the bottom of the sidebar. Use the IP address, not a name like `openwrt.lan`: the panel only answers requests addressed to an IP, as a protection against DNS rebinding (an attack that points a foreign domain at the router address).

> [!WARNING]
> Without a password the panel is open to every device on the router's local networks, and any of them can change routing. A forgotten password is reset over SSH: `rm /etc/metabox/auth.json && /etc/init.d/metaboxd restart`.

The install script ([`install.sh`](./install.sh)) does the following:

- asks the language of the daemon's messages: help, service messages, API errors, MCP. `--lang en|ru` answers in advance. The panel language is chosen in the panel;
- checks that the router runs OpenWrt with apk on `aarch64_cortex-a53`;
- adds the project signing key and the package repository;
- installs `sing-box-extended` if it is missing, and checks its sha256 against the value in the script;
- runs `apk add metaboxd` and saves the language to UCI `metabox.main.lang`.

Until there is a stable release, packages are in the `testing` channel. The script connects the `stable` channel with a flag: `wget -qO- https://mderkach.github.io/metabox/install.sh | sh -s -- --channel stable`.

## Where do I get a sing-box config

metabox does not create a config, and the package does not include one. Bring your own: from your proxy provider, or written by hand. Without `/etc/sing-box/config.json` the `metabox-singbox` service does not start, and the panel reports that there is no config on the device.

The daemon reads the file as is; there is no import step. Whatever the forms do not know is kept unchanged and marked in the panel. If the config has no `experimental.clash_api` section, the daemon adds one on the first apply (`127.0.0.1:9090`, random secret). The panel reads connections and proxies through it.

## More

<details>
<summary><b>Manual install</b></summary>

`sing-box-extended` is not in the metabox repository. Install it first: OpenWrt packages are on its [releases page](https://github.com/shtorm-7/sing-box-extended/releases).

Then add the key and the repository, and install the package:

```sh
wget -O /etc/apk/keys/metabox-release.pem https://raw.githubusercontent.com/mderkach/metabox/main/keys/metabox-release.pem
echo https://mderkach.github.io/metabox/apk/testing/packages.adb > /etc/apk/repositories.d/metabox.list
apk update
apk add metaboxd
```

The repository index is signed with the same key. The `testing` channel has every release. The `stable` channel has only releases without a pre-release suffix, so it is empty until the first such release.

The `sing-box-extended` package has its own `sing-box` service. metabox starts sing-box through `metabox-singbox`, so the `sing-box` service must stay off. The install script turns it off (for a fork that was already installed it asks first, and without a terminal it only prints the commands); after a manual install, do it yourself:

```sh
/etc/init.d/sing-box stop
/etc/init.d/sing-box disable
```

A direct `apk add metaboxd` is non-interactive and leaves the daemon's operator language (help, init-script messages, API details, MCP) at the default `en` in `/etc/config/metabox`. To switch it to Russian, set `metabox.main.lang` in UCI (restart `metaboxd` if it is already running):

```sh
uci set metabox.main.lang=ru
uci commit metabox
```

Then continue from step 2 of the install.

Building the package from source: [`docs/Development.md`](./docs/Development.md#package-for-the-router).

</details>

<details>
<summary><b>HTTPS</b></summary>

By default the panel uses plain http, like LuCI. The password, the session and the MCP token cross the LAN unencrypted.

To switch to HTTPS, set `option https '1'` in `/etc/config/metabox` and restart `metaboxd`. The daemon creates its own root certificate and issues the panel certificate from it. Plain http on the same port redirects to HTTPS. The root can only sign certificates for private networks and the panel addresses, not for public sites.

The browser warns until the root is installed on each device:

1. Download it from `http://192.168.1.1:8088/metabox-ca.crt` (or from **Settings → Access → Listeners and HTTPS**).
2. Compare its fingerprint with **Root CA SHA-256** in **Settings → Access** or the `ca_sha256` line in `logread -e metaboxd`.
3. Add it to the system or browser trust store. On a phone, open the address and install the profile.

If the router already has a certificate, for example one from `acme.sh` for LuCI, the panel can use it instead. Set `https_cert` and `https_key` in the same section to the PEM files and restart `metaboxd`. Restart it again after each renewal.

**Settings → Access → Listeners and HTTPS** shows a read-only summary of the running daemon's bound addresses, startup bind failures, `Host`/`Origin` checks, and active HTTPS certificate alongside the saved `metabox.main` options in `/etc/config/metabox` (flagging unsynced edits until `/etc/init.d/metaboxd restart`). Listener and HTTPS changes are made over SSH via `uci set metabox.main.<option>=<value>`, `uci commit metabox`, and `/etc/init.d/metaboxd restart`.

</details>

> [!WARNING]
> If you turn on LAN interception, the sing-box config must have a DNS inbound on port 5333. Without it the whole network loses DNS: dnsmasq forwards queries there.

<details>
<summary><b>LAN traffic interception</b></summary>

In **Settings → System → Traffic interception**, check whether interception is enabled and its firewall rules are installed. Use **Edit settings** to change global enablement, local networks or DNS redirection. Review the changes and confirm that your connection works before the countdown ends. Otherwise the previous settings return. Choose which devices are intercepted in **Routes → Simple** and manage individual devices and subnets in **Devices**.

Interception sends traffic of LAN devices through sing-box without configuring each device. It uses nftables rules, tproxy for UDP, and sing-box as the upstream DNS server for dnsmasq.

It is off by default: `option enabled '0'` in the `dataplane` section of `/etc/config/metabox`. If another service already intercepts LAN traffic, stop it first. Otherwise both will capture the same traffic.

The sing-box config needs these inbounds on the ports from the `dataplane` section:

- `direct` on 5333 for DNS;
- `redirect` on 5331 for TCP;
- `tproxy` on 5332 for UDP;
- and `route.default_mark` equal to `self_mark` (100).

Turn it on:

```sh
uci set metabox.dataplane.enabled='1'
uci commit metabox
/etc/init.d/metabox-singbox restart
```

With `acl_mode 'listed'` (the default), only some devices go through sing-box: those enabled on the Devices screen, or listed in `source_ip` and `source_mac`, minus those in `source_ip_exclude` and `source_mac_exclude`. With `acl_mode 'all'`, every device on `br-lan` does.

On **Devices**, use the **Interception** switch or apply the list of addresses and subnets. Review any warning for the device you’re using. After applying, confirm that your connection works before the countdown ends to keep the change.

</details>

<details>
<summary><b>AI agents over MCP</b></summary>

[MCP](https://modelcontextprotocol.io) (Model Context Protocol) lets an AI agent call tools on the router. The daemon serves it at `/mcp`; it is off by default.

Turn it on with **MCP access** at the bottom of the sidebar. The panel shows a token once, together with the command for Claude Code:

```sh
claude mcp add --transport http metabox http://192.168.1.1:8088/mcp --header "Authorization: Bearer <token>"
```

The agent can then answer questions like these:

- why a site goes through a given rule;
- which connections a device has;
- which nodes respond;
- what earlier config versions contained;
- what the sing-box log and interception diagnostics say;
- what a config field means: its type, allowed values and which node types have it.

Access is read-only: no tool changes the config or the services. Secrets in config fragments are masked. The sing-box log is returned as is.

MCP returns rule names separately from the config text. URLs are masked and invisible characters are removed. Keep credentials out of rule names.

The token is separate from the panel password and does not open the panel. A new token replaces the old one. **Disable** in the same dialog turns MCP off. Over SSH: `rm /etc/metabox/mcp.json && /etc/init.d/metaboxd restart`.

With HTTPS on, the command uses `https://`, and the client must trust the panel certificate. Claude Code rejects the daemon's own root with `unsupported name constraint type`. Your own certificate through `https_cert` and `https_key` avoids this.

</details>

<details>
<summary><b>Update and removal</b></summary>

Update:

```sh
apk update && apk upgrade metaboxd
```

The package restarts the daemon if it was running. sing-box keeps running, so the update does not cut traffic. The new version of the sing-box service takes effect after `/etc/init.d/metabox-singbox restart`; run it when a short traffic break is acceptable.

A package installed from a file (`apk add /tmp/metaboxd-<version>.apk`) is pinned to that file in `/etc/apk/world`, as `metaboxd><Q1…`. `apk upgrade metaboxd` does not update such a package, and `apk add -u metaboxd` also pulls in system upgrades. To switch back to the repository:

```sh
apk add metaboxd=<version>
apk add metaboxd
```

Updates do not overwrite your `/etc/config/metabox`: the new default lands next to it as `/etc/config/metabox.apk-new`. sysupgrade keeps `/etc/config/metabox` and `/etc/metabox/`.

Removal:

```sh
/etc/init.d/metaboxd stop
/etc/init.d/metaboxd disable
/etc/init.d/metabox-singbox stop
/etc/init.d/metabox-singbox disable
apk del metaboxd
```

Stopping `metabox-singbox` removes interception: the nftables rules, the `ip rule` and the dnsmasq settings. After removal sing-box is not running, and LAN traffic goes out directly. The `sing-box-extended` package stays installed; remove it with `apk del sing-box-extended` if you do not need it.

</details>

<details>
<summary><b>File locations</b></summary>

| What                   | Where                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------- |
| Panel settings         | `/etc/config/metabox`                                                              |
| sing-box config        | `/etc/sing-box/config.json`; set by `config_dir` and `config_name`                 |
| Config versions, state | `/etc/metabox/`                                                                    |
| Certificates           | `/etc/metabox/tls/`; delete the directory and restart `metaboxd` to get a new root |
| Logs                   | `logread`, or the Logs screen                                                      |

</details>

<details>
<summary><b>Ports</b></summary>

| Port             | What listens                                                                           |
| ---------------- | -------------------------------------------------------------------------------------- |
| 8088             | the panel, on the addresses of the networks from `listen_interface` (by default `lan`) |
| 9090             | sing-box Clash API on `127.0.0.1`, when the daemon added the `clash_api` section       |
| 5331, 5332, 5333 | sing-box inbounds for interception: TCP redirect, UDP tproxy, DNS                      |

</details>

## Documentation

- [`docs/Recovery.md`](./docs/Recovery.md): known limitations and getting access back when the network stops
- [`docs/PRD.md`](./docs/PRD.md): product requirements and milestones
- [`openspec/`](./openspec/): behaviour specs and proposed changes
- [`docs/adr/`](./docs/adr/README.md): architecture decisions
- [`docs/Development.md`](./docs/Development.md): build from source, test bench, commands
- [`CONTRIBUTING.md`](./CONTRIBUTING.md): how to send a change
- [`docs/Testing.md`](./docs/Testing.md): testing principles shared by all projects
- [`apps/metaboxd/docs/guides/`](./apps/metaboxd/docs/guides/README.md): daemon guides
- [`apps/web/docs/`](./apps/web/docs/README.md): frontend guides
