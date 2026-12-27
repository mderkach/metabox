package main

import (
	"context"
	"testing"

	box "github.com/sagernet/sing-box"
	"github.com/sagernet/sing-box/include"
	"github.com/sagernet/sing-box/option"
	"github.com/sagernet/sing/common/json"
)

// Validates minimum JSON fixtures emitted by the guided manual forms against the
// pinned fork's config unmarshaler and box.New constructor (sing-box check parity).
func TestGuidedManualProfileFixturesCheckOnPinnedFork(t *testing.T) {
	fixtures := []struct {
		name   string
		config string
	}{
		{
			name: "shadowsocks-2022",
			config: `{
				"outbounds": [
					{
						"type": "shadowsocks",
						"tag": "ss-2022",
						"server": "198.51.100.10",
						"server_port": 8388,
						"method": "2022-blake3-aes-128-gcm",
						"password": "AAAAAAAAAAAAAAAAAAAAAA=="
					}
				]
			}`,
		},
		{
			name: "trojan-tls",
			config: `{
				"outbounds": [
					{
						"type": "trojan",
						"tag": "trojan-main",
						"server": "trojan.example.com",
						"server_port": 443,
						"password": "secret-password",
						"tls": { "enabled": true }
					}
				]
			}`,
		},
		{
			name: "hysteria2-salamander-port-hop",
			config: `{
				"outbounds": [
					{
						"type": "hysteria2",
						"tag": "hy2-main",
						"server": "hy2.example.com",
						"server_ports": "20000:50000",
						"password": "user:pass",
						"tls": { "enabled": true, "server_name": "hy2.example.com" },
						"obfs": { "type": "salamander", "password": "obfs-secret" },
						"up_mbps": 50,
						"down_mbps": 200
					}
				]
			}`,
		},
		{
			name: "direct-minimal",
			config: `{
				"outbounds": [
					{ "type": "direct", "tag": "direct" }
				]
			}`,
		},
		{
			name: "wireguard-single-peer",
			config: `{
				"endpoints": [
					{
						"type": "wireguard",
						"tag": "wg-home",
						"address": "10.0.0.2/32",
						"private_key": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
						"peers": [
							{
								"address": "198.51.100.20",
								"port": 51820,
								"public_key": "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
								"allowed_ips": ["0.0.0.0/0", "::/0"]
							}
						]
					}
				],
				"outbounds": [{ "type": "direct", "tag": "direct" }]
			}`,
		},
		{
			name: "mixed-inbound-lowercase-and-legacy-users",
			config: `{
				"inbounds": [
					{
						"type": "mixed",
						"tag": "mixed-in",
						"listen": "127.0.0.1",
						"listen_port": 1080,
						"users": [
							{ "username": "alice", "password": "secret" },
							{ "Username": "legacy", "Password": "old" }
						]
					}
				],
				"outbounds": [{ "type": "direct", "tag": "direct" }]
			}`,
		},
		{
			name: "remote-rule-set-http-client",
			config: `{
				"outbounds": [{ "type": "direct", "tag": "direct" }],
				"route": {
					"rule_set": [
						{
							"type": "remote",
							"tag": "custom-list",
							"url": "https://example.com/list.srs",
							"update_interval": "12h",
							"http_client": { "detour": "direct" }
						}
					]
				}
			}`,
		},
		{
			name: "tun-inbound-minimal",
			config: `{
				"inbounds": [
					{
						"type": "tun",
						"tag": "tun-in",
						"address": ["172.19.0.1/30", "fdfe:dcba:9876::1/126"],
						"interface_name": "tun0",
						"mtu": 1500,
						"stack": "mixed",
						"auto_route": true,
						"strict_route": true
					}
				],
				"outbounds": [{ "type": "direct", "tag": "direct" }]
			}`,
		},
		{
			name: "tuic-v5-minimal",
			config: `{
				"outbounds": [
					{
						"type": "tuic",
						"tag": "tuic-main",
						"server": "tuic.example.com",
						"server_port": 443,
						"uuid": "01234567-89ab-4cde-8123-456789abcdef",
						"password": "secret-password",
						"congestion_control": "bbr",
						"tls": { "enabled": true, "server_name": "tuic.example.com", "alpn": ["h3"] }
					}
				]
			}`,
		},
		{
			name: "vmess-ws-tls-minimal",
			config: `{
				"outbounds": [
					{
						"type": "vmess",
						"tag": "vmess-ws",
						"server": "vmess.example.com",
						"server_port": 443,
						"uuid": "01234567-89ab-4cde-8123-456789abcdef",
						"tls": { "enabled": true, "server_name": "vmess.example.com" },
						"transport": { "type": "ws", "path": "/ws", "headers": { "Host": "cdn.example.com" } }
					}
				]
			}`,
		},
		{
			name: "vless-vision-reality-tcp",
			config: `{
				"outbounds": [
					{
						"type": "vless",
						"tag": "vless-vision",
						"server": "vless.example.com",
						"server_port": 443,
						"uuid": "01234567-89ab-4cde-8123-456789abcdef",
						"flow": "xtls-rprx-vision",
						"tls": {
							"enabled": true,
							"server_name": "www.example.com",
							"utls": { "enabled": true, "fingerprint": "chrome" },
							"reality": { "enabled": true, "public_key": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }
						}
					}
				]
			}`,
		},
		{
			name: "vless-grpc-tls",
			config: `{
				"outbounds": [
					{
						"type": "vless",
						"tag": "vless-grpc",
						"server": "vless.example.com",
						"server_port": 443,
						"uuid": "01234567-89ab-4cde-8123-456789abcdef",
						"tls": { "enabled": true, "server_name": "vless.example.com" },
						"transport": { "type": "grpc", "service_name": "GunService" }
					}
				]
			}`,
		},
	}

	for _, tc := range fixtures {
		t.Run(tc.name, func(t *testing.T) {
			ctx := include.Context(context.Background())
			opts, err := json.UnmarshalExtendedContext[option.Options](ctx, []byte(tc.config))
			if err != nil {
				t.Fatalf("unmarshal %s: %v", tc.name, err)
			}
			instance, err := box.New(box.Options{Context: ctx, Options: opts})
			if err != nil {
				t.Fatalf("box.New %s: %v", tc.name, err)
			}
			if err := instance.Close(); err != nil {
				t.Fatalf("close %s: %v", tc.name, err)
			}
		})
	}
}
