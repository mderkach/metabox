import { describe, expect, it } from 'vitest';

import { maskConfigPreviewLines } from '../model/Config.preview';
import {
  findIntroducedMaskPlaceholders,
  MASK_REASON,
  maskJsoncText,
  maskSettingSummaryValue,
} from '../model/Config.secrets';

describe('maskJsoncText', () => {
  it('masks catalogued secrets, short_id, plugin_opts, and headers while keeping public_key visible', () => {
    const config = `{
  "outbounds": [
    {
      "type": "vless",
      "tag": "edge",
      "server": "edge.example",
      "server_port": 443,
      "uuid": "11111111-2222-3333-4444-555555555555",
      "tls": {
        "enabled": true,
        "reality": {
          "enabled": true,
          "public_key": "pub-visible-key",
          "short_id": "a1b2c3d4"
        }
      },
      "transport": {
        "type": "ws",
        "path": "/ws",
        "headers": {
          "Authorization": ["Bearer top-secret"],
          "X-Custom": "header-secret"
        }
      }
    },
    {
      "type": "shadowsocks",
      "tag": "ss-node",
      "server": "ss.example",
      "server_port": 8388,
      "method": "aes-256-gcm",
      "password": "ss-password",
      "plugin": "obfs-local",
      "plugin_opts": "obfs=http;obfs-host=secret.example"
    }
  ],
  "experimental": {
    "clash_api": {
      "external_controller": "127.0.0.1:9090",
      "secret": "clash-api-secret"
    }
  }
}`;

    const projection = maskJsoncText(config, []);

    expect(projection.hasHiddenContent).toBe(true);
    expect(projection.reason).toBe(MASK_REASON.Secrets);
    expect(projection.text.split('\n')).toHaveLength(config.split('\n').length);

    expect(projection.text).toContain('"public_key": "pub-visible-key"');
    expect(projection.text).toContain('"server": "edge.example"');
    expect(projection.text).toContain('"tag": "edge"');
    expect(projection.text).toContain('"uuid": "••••••"');
    expect(projection.text).toContain('"short_id": "••••••"');
    expect(projection.text).toContain('"Authorization": ["••••••"]');
    expect(projection.text).toContain('"X-Custom": "••••••"');
    expect(projection.text).toContain('"password": "••••••"');
    expect(projection.text).toContain('"plugin_opts": "••••••"');
    expect(projection.text).toContain('"secret": "••••••"');
    expect(projection.text).not.toMatch(
      /11111111|a1b2c3d4|top-secret|header-secret|ss-password|obfs=http|clash-api-secret/
    );
    expect(projection.maskedOffsets.size).toBeGreaterThan(0);
  });

  it('applies AfterHost to provider URLs, UrlCredentials to other URLs, and masks proxy share URIs', () => {
    const config = `{
  "providers": [
    {
      "type": "remote",
      "tag": "sub",
      "url": "https://sub.example/private/path"
    }
  ],
  "route": {
    "rule_set": [
      {
        "type": "remote",
        "tag": "public-rules",
        "url": "https://cdn.example/rules/geosite.srs"
      },
      {
        "type": "remote",
        "tag": "private-rules",
        "url": "https://user:pass@cdn.example/rules.srs?token=abc#frag"
      }
    ]
  },
  "outbounds": [
    {
      "type": "direct",
      "tag": "vless://secret-uuid@host.example:443"
    }
  ]
}`;

    const projection = maskJsoncText(config, []);

    expect(projection.text).toContain('"url": "https://sub.example/••••••"');
    expect(projection.text).toContain('"url": "https://cdn.example/rules/geosite.srs"');
    expect(projection.text).toContain('"url": "https://cdn.example/••••••"');
    expect(projection.text).toContain('"tag": "vless://••••••"');
    expect(projection.text).not.toMatch(/private\/path|user:pass|token=abc|secret-uuid/);
  });

  it('fails closed on unknown vendor keys and unrecognized node variants while keeping type and tag visible', () => {
    const config = `{
  "outbounds": [
    {
      "type": "vendor-custom",
      "tag": "custom-edge",
      "endpoint": "hidden-endpoint.example",
      "nested": {
        "flag": true,
        "code": "hidden-nested-value"
      }
    },
    {
      "type": "direct",
      "tag": "plain-direct",
      "vendor_extra": "hidden-vendor-value"
    }
  ]
}`;

    const projection = maskJsoncText(config, []);

    expect(projection.hasHiddenContent).toBe(true);
    expect(projection.reason).toBe(MASK_REASON.UnknownFields);
    expect(projection.text).toContain('"type": "vendor-custom"');
    expect(projection.text).toContain('"tag": "custom-edge"');
    expect(projection.text).toContain('"endpoint": "••••••"');
    expect(projection.text).toContain('"code": "••••••"');
    expect(projection.text).toContain('"type": "direct"');
    expect(projection.text).toContain('"tag": "plain-direct"');
    expect(projection.text).toContain('"vendor_extra": "••••••"');
    expect(projection.text).not.toMatch(/hidden-endpoint|hidden-nested-value|hidden-vendor-value/);
  });

  it('scrubs URLs, share URIs, and credentials in comments while preserving ordinary rule-name comments', () => {
    const config = `{
  // Work VPN
  "route": {
    "rules": [
      // Route Telegram traffic
      // backup sub: https://sub.example/token-in-comment?k=1
      // vless://uuid-in-comment@edge.example:443
      /* password="comment-password"
         public_key="keep-pub-key" */
      {
        "action": "route",
        "domain_suffix": ["example.com"],
        "outbound": "direct"
      }
    ]
  }
}`;

    const projection = maskJsoncText(config, []);

    expect(projection.hasHiddenContent).toBe(true);
    expect(projection.text.split('\n')).toHaveLength(config.split('\n').length);
    expect(projection.text).toContain('// Work VPN');
    expect(projection.text).toContain('// Route Telegram traffic');
    expect(projection.text).toContain('https://sub.example/••••••');
    expect(projection.text).toContain('vless://••••••');
    expect(projection.text).toContain('password="••••••"');
    expect(projection.text).toContain('public_key="keep-pub-key"');
    expect(projection.text).not.toMatch(/token-in-comment|uuid-in-comment|comment-password/);
  });

  it('fails closed on broken JSONC while preserving 1:1 line breaks, punctuation, and property names', () => {
    const broken = `{
  "outbounds": [
    {
      "type": "vless",
      "server": "edge.example"
      "uuid": "unclosed-secret-value
      "url": "https://sub.example/secret-path",
      "secret": 123456
    }
  ]
}`;

    const projection = maskJsoncText(broken, []);

    expect(projection.hasHiddenContent).toBe(true);
    expect(projection.reason).toBe(MASK_REASON.SyntaxError);
    expect(projection.text.split('\n')).toHaveLength(broken.split('\n').length);
    expect(projection.text).toContain('"type": "••••••"');
    expect(projection.text).toContain('"server": "••••••"');
    expect(projection.text).toContain('"uuid": "••••••');
    expect(projection.text).toContain('"url": "https://sub.example/••••••"');
    expect(projection.text).toContain('"secret": "••••••"');
    expect(projection.text).not.toMatch(/edge\.example|unclosed-secret-value|secret-path|123456/);
  });

  it('reports hasHiddenContent=false for a valid secret-free rule entry', () => {
    const rule = `{
  "action": "route",
  "domain_suffix": ["example.com"],
  "outbound": "direct"
}`;

    const projection = maskJsoncText(rule, ['route', 'rules', 0]);

    expect(projection.hasHiddenContent).toBe(false);
    expect(projection.reason).toBe(MASK_REASON.None);
    expect(projection.text).toBe(rule);
    expect(projection.maskedOffsets.size).toBe(0);
  });

  it('masks a 1,500-line config cleanly with 1:1 line preservation', () => {
    const outbounds = Array.from({ length: 125 }, (_, i) => ({
      type: 'vless',
      tag: `node-${i}`,
      server: `node-${i}.example`,
      server_port: 443,
      uuid: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
      tls: {
        enabled: true,
        reality: {
          enabled: true,
          public_key: `pub-${i}`,
          short_id: `sid-${i}`,
        },
      },
    }));
    const text = JSON.stringify({ outbounds }, null, 2);
    expect(text.split('\n').length).toBeGreaterThanOrEqual(1500);

    const start = performance.now();
    const projection = maskJsoncText(text, []);
    const elapsed = performance.now() - start;

    expect(projection.hasHiddenContent).toBe(true);
    expect(projection.text.split('\n')).toHaveLength(text.split('\n').length);
    expect(projection.text).toContain('"public_key": "pub-0"');
    expect(projection.text).not.toContain('00000000-0000-0000-0000-000000000000');
    expect(elapsed).toBeLessThan(200);
  });
});

describe('findIntroducedMaskPlaceholders', () => {
  it('flags newly introduced mask placeholders in secret, URL, and unknown fields', () => {
    const base = `{
  "outbounds": [
    {
      "type": "vless",
      "tag": "edge",
      "uuid": "real-uuid",
      "vendor_note": "real-note"
    }
  ],
  "providers": [
    {
      "type": "remote",
      "tag": "sub",
      "url": "https://sub.example/real-token"
    }
  ]
}`;
    const candidate = `{
  "outbounds": [
    {
      "type": "vless",
      "tag": "edge",
      "uuid": "••••••",
      "vendor_note": "••••••"
    }
  ],
  "providers": [
    {
      "type": "remote",
      "tag": "sub",
      "url": "https://sub.example/••••••"
    }
  ]
}`;

    const issues = findIntroducedMaskPlaceholders(candidate, base, []);

    expect(issues).toHaveLength(3);
    expect(issues.map((issue) => issue.path)).toEqual([
      ['outbounds', 0, 'uuid'],
      ['outbounds', 0, 'vendor_note'],
      ['providers', 0, 'url'],
    ]);
    expect(issues[0].line).toBe(6);
  });

  it('ignores fields whose base value already contained the placeholder or non-sensitive strings', () => {
    const base = '{"outbounds":[{"type":"vless","tag":"edge","uuid":"••••••"}]}';
    const candidate = '{"outbounds":[{"type":"vless","tag":"••••••","uuid":"••••••"}]}';

    expect(findIntroducedMaskPlaceholders(candidate, base, [])).toEqual([]);
  });
});

describe('maskSettingSummaryValue & maskConfigPreviewLines', () => {
  it('masks secret scalar settings and credential-bearing download URLs', () => {
    expect(maskSettingSummaryValue('experimental.clash_api.secret', 'my-secret')).toBe('••••••');
    expect(maskSettingSummaryValue('providers.0.url', 'https://sub.example/token')).toBe('https://sub.example/••••••');
    expect(maskSettingSummaryValue('route.rule_set.0.download_url', 'https://cdn.example/a.srs?k=1')).toBe(
      'https://cdn.example/••••••'
    );
    expect(maskSettingSummaryValue('route.rule_set.0.download_url', 'https://cdn.example/a.srs')).toBe(
      'https://cdn.example/a.srs'
    );
    expect(maskSettingSummaryValue('experimental.clash_api.external_controller', '127.0.0.1:9090')).toBe(
      '127.0.0.1:9090'
    );
  });

  it('keeps tls.reality.public_key visible while masking clash_api.secret in preview lines', () => {
    const text = `{
  "outbounds": [{ "type": "vless", "tag": "edge", "tls": { "reality": { "public_key": "pub-1", "short_id": "sid-1" } } }],
  "experimental": { "clash_api": { "secret": "top-secret" } }
}`;
    const masked = maskConfigPreviewLines(text);
    expect(masked.get(2)).toContain('"public_key": "pub-1"');
    expect(masked.get(2)).toContain('"short_id": "••••••"');
    expect(masked.get(3)).toContain('"secret": "••••••"');
  });
});
