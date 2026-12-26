#!/usr/bin/env node
/**
 * Yuno Local Routing Star Map Stdio MCP Server (Zero-Dependency Node 24)
 *
 * 1:1 parity with every operation in the Yuno Desktop Routing Star Map UI:
 * - Inspect 4-column topology (rules/apps -> entry groups -> pools/chains -> physical nodes)
 * - Simulate domain/process full-path routing
 * - Latency testing (single, batch, or all nodes/groups)
 * - Set / switch / clear `dialer-proxy` transit hop on ANY node + auto end-to-end re-test
 * - Full CRUD on physical nodes (manual & imported) and URI batch import
 * - 0ms hitless strategy group switching + full CRUD on ALL groups/chains (`select`/`fallback`/`url-test`/`load-balance`/`chain`)
 * - Full CRUD on ALL routing rules (custom + in-place imported Clash rule edit/delete + platform overrides + MATCH/mode)
 * - Local Clash Verge profile scan & 1-click import
 *
 * Authenticates strictly to local loopback Yuno daemon via owner-only (0600) bridge file:
 *   macOS:   ~/Library/Application Support/Yuno/local-mcp-bridge.json
 *   Windows: %LOCALAPPDATA%\Yuno\local-mcp-bridge.json or %ProgramData%\Yuno\local-mcp-bridge.json
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const SERVER_INFO = { name: 'yuno-local-mcp', version: '1.0.0' };
const PROTOCOL_VERSION = '2024-11-05';

function candidateBridgePaths() {
  const out = [];
  if (process.env.YUNO_LOCAL_BRIDGE_PATH) {
    out.push(process.env.YUNO_LOCAL_BRIDGE_PATH);
  }
  if (process.platform === 'darwin') {
    out.push(path.join(os.homedir(), 'Library/Application Support/Yuno/local-mcp-bridge.json'));
  } else if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local');
    const progData = process.env.ProgramData || 'C:\\ProgramData';
    out.push(path.join(progData, 'Yuno', 'local-mcp-bridge.json'));
    out.push(path.join(localApp, 'Yuno', 'local-mcp-bridge.json'));
  } else {
    out.push(path.join(os.homedir(), '.config/yuno/local-mcp-bridge.json'));
  }
  return out;
}

function isLoopbackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function loadBridgeConfig() {
  if (process.env.YUNO_LOCAL_URL && process.env.YUNO_LOCAL_TOKEN) {
    const envUrl = process.env.YUNO_LOCAL_URL.replace(/\/+$/, '');
    if (!isLoopbackUrl(envUrl)) {
      throw new Error(`Refusing non-loopback YUNO_LOCAL_URL: ${envUrl}`);
    }
    return {
      url: envUrl,
      token: process.env.YUNO_LOCAL_TOKEN,
    };
  }
  for (const p of candidateBridgePaths()) {
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (parsed && typeof parsed.url === 'string' && typeof parsed.token === 'string' && parsed.token) {
        const cleanUrl = parsed.url.replace(/\/+$/, '');
        if (!isLoopbackUrl(cleanUrl)) continue;
        return {
          url: cleanUrl,
          token: parsed.token,
        };
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    `Yuno local bridge not found. Please make sure Yuno Desktop is running (checked: ${candidateBridgePaths().join(', ')}).`
  );
}

async function localRequest(method, apiPath, body = undefined) {
  const { url, token } = loadBridgeConfig();
  const m = method.toUpperCase();
  const headers = {
    Accept: 'application/json',
    'X-HY-Local-Token': token,
  };
  if (m !== 'GET' && m !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${url}${apiPath}`, {
    method: m,
    headers,
    body: m === 'GET' || m === 'HEAD' ? undefined : JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok || json.ok === false) {
    const errMsg = [json.error, json.message, json.code].filter(Boolean).join(': ');
    throw new Error(errMsg || `HTTP ${res.status} ${apiPath}`);
  }
  return json;
}

function canonicalRuleKey(type, value, target) {
  return `${String(type || '').trim().toUpperCase()}|${String(value || '').trim().toLowerCase()}|${String(target || '').trim()}`;
}

const TOOLS = [
  {
    name: 'yuno_local_get_topology',
    description:
      'Inspect the live Yuno 4-column Routing Star Map topology: active rules, platform overrides, entry groups, dispatch/relay pools, physical nodes (with live latency and dialer-proxy transit links), final mode/target, and connected state.',
    inputSchema: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: ['summary', 'all', 'nodes', 'groups', 'rules', 'platforms'],
          description: 'What slice to return. Default "summary" returns full nodes/groups/platforms + rule count and first 50 rules.',
        },
        rule_query: { type: 'string', description: 'Optional substring filter for active_rules.' },
        rule_limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Max active_rules returned (default 80).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_simulate_route',
    description:
      'Trace which exact rule, strategy group, relay pool, and final physical exit a domain or process hits (1:1 with the Star Map Omnibox tracer).',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Domain or URL to trace, e.g. claude.ai, api.okx.com' },
        process: { type: 'string', description: 'Optional local process name, e.g. Tailscale' },
      },
      required: ['host'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_test_nodes',
    description:
      'Run live Mihomo latency delay test on specific node/group names or all nodes. Supports an optional target `url` (e.g. "https://claude.ai") to test real reachability/latency to a specific site through that proxy (including its dialer-proxy chain).',
    inputSchema: {
      type: 'object',
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Node or group names to test. Omit or pass empty array with all=true to test all non-builtin nodes & groups.',
        },
        all: { type: 'boolean', description: 'If true, test every physical node and strategy group.' },
        timeout_ms: { type: 'integer', minimum: 1000, maximum: 10000 },
        url: {
          type: 'string',
          description: 'Optional public http(s):// target URL (e.g. "https://claude.ai") for rule-specific end-to-end latency probing.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_set_node_transit',
    description:
      'Bind, switch, or clear the upstream transit hop (`dialer-proxy`) on ANY physical node (imported or manual), hot-reload Mihomo, and optionally auto-test real end-to-end latency through that transit hop.',
    inputSchema: {
      type: 'object',
      properties: {
        node: { type: 'string', description: 'Target physical node name, e.g. US-West-Relay or SG-Direct-1' },
        dialer_proxy: {
          type: ['string', 'null'],
          description: 'Upstream transit node or strategy group name (e.g. "跳板", "中转自动切换", "US-West-Relay"), or null / "" to clear back to direct.',
        },
        auto_test: { type: 'boolean', description: 'Automatically run real latency test through the new transit after reload (default true).' },
        timeout_ms: { type: 'integer', minimum: 1000, maximum: 10000 },
      },
      required: ['node'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_upsert_node',
    description:
      'Create or update a physical proxy node (supports ss, vless, trojan, hysteria2, socks5, http, and optional dialer_proxy). Overrides same-name imported nodes cleanly.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        type: { type: 'string', enum: ['ss', 'vless', 'trojan', 'hysteria2', 'socks5', 'http'] },
        server: { type: 'string' },
        port: { type: 'integer', minimum: 1, maximum: 65535 },
        password: { type: 'string' },
        username: { type: 'string' },
        uuid: { type: 'string' },
        cipher: { type: 'string' },
        sni: { type: 'string' },
        tls: { type: 'boolean' },
        udp: { type: 'boolean' },
        skip_cert_verify: { type: 'boolean' },
        network: { type: 'string' },
        ws_path: { type: 'string' },
        flow: { type: 'string' },
        pbk: { type: 'string' },
        sid: { type: 'string' },
        fp: { type: 'string' },
        tag: { type: 'string', enum: ['residential', 'transit', 'custom'] },
        dialer_proxy: { type: ['string', 'null'] },
      },
      required: ['name', 'type', 'server', 'port'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_import_uris',
    description: 'Batch import proxy share URIs (ss://, vless://, trojan://, hy2://, socks5://, http://, or Base64 blob) and hot-reload.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Newline-separated proxy URIs or Base64 node list' },
        tag: { type: 'string', enum: ['residential', 'transit', 'custom'] },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_delete_node',
    description: 'Delete a manual node or safely disable/remove an imported subscription node (auto-prunes dangling group members).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_select_group',
    description: 'Perform a 0ms hitless live switch on any manual `select` strategy group (persisted across reloads).',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string', description: 'Strategy group name, e.g. 海外出口 or 跳板' },
        target: { type: 'string', description: 'Member node or sub-group name to select' },
      },
      required: ['group', 'target'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_manage_group',
    description:
      'Create, edit (in-place override), or delete ANY strategy group or multi-hop chain (`select`, `fallback`, `url-test`, `load-balance`, `chain`). Works on both imported Clash groups and custom groups. Use `tier: "entry"` to place in Star Map Col 2 (业务入口) or `tier: "pool"` to place in Col 3 (调度与跳板池).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['upsert', 'delete'] },
        id: { type: 'string' },
        name: { type: 'string' },
        mode: { type: 'string', enum: ['select', 'fallback', 'url-test', 'load-balance', 'chain'] },
        tier: {
          type: 'string',
          enum: ['entry', 'pool'],
          description: 'Star Map column placement: "entry" (Col 2 业务入口) or "pool" (Col 3 调度与跳板池).',
        },
        hops: { type: 'array', items: { type: 'string' }, description: 'Ordered member nodes/groups (for upsert)' },
        interval: { type: 'integer', minimum: 15, maximum: 3600 },
        tolerance: { type: 'integer', minimum: 10, maximum: 1000 },
        note: { type: 'string' },
      },
      required: ['action', 'name'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_preview_and_test_rule',
    description:
      'Auto-translate a raw rule/URL/app name across macOS, Windows, and iOS via Yuno RuleAdapter, run a pre-save dry-run diff + shadow/AI-Guard check + local app probe, and optionally execute a live proxy/direct reachability probe.',
    inputSchema: {
      type: 'object',
      properties: {
        raw_input: { type: 'string', description: 'Raw URL, domain, IP/CIDR, app name/path, or Clash rule line' },
        type: { type: 'string', description: 'Optional explicit rule type (DOMAIN-SUFFIX, APP, PROCESS-NAME, etc.)' },
        value: { type: 'string', description: 'Optional explicit rule payload' },
        target: { type: 'string', description: 'Target exit/group, e.g. DIRECT, 海外出口, AI直出, REJECT' },
        note: { type: 'string' },
        fake_ip_bypass: { type: 'boolean', description: 'Optional explicit Fake-IP bypass toggle for DIRECT domain rules' },
        test_host: { type: 'string', description: 'Optional explicit host to test against' },
        test_process: { type: 'string', description: 'Optional explicit process name/path to test against' },
        run_live_probe: { type: 'boolean', description: 'When true, executes a real lightweight HTTP HEAD probe via local Mihomo/direct' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_manage_rules',
    description:
      'Full CRUD on ALL local routing rules (list, add single rule, add_batch multiple rules for an app/service in Col 1, edit custom or imported Clash rule in-place preserving priority, delete custom or imported Clash rule, change platform override, or set final mode / MATCH target).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'add', 'add_batch', 'edit', 'delete', 'set_platform', 'set_final'],
        },
        query: { type: 'string', description: 'Filter query for action=list' },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
        custom_id: { type: 'string', description: 'Custom rule id (for editing/deleting a custom rule)' },
        match_key: {
          type: 'string',
          description: 'Canonical rule key "TYPE|payload_lower|proxy" from active_rules (for in-place edit/delete of any imported Clash rule)',
        },
        type: {
          type: 'string',
          description: 'Rule type: APP, DOMAIN-SUFFIX, DOMAIN, DOMAIN-KEYWORD, DOMAIN-REGEX, IP-CIDR, IP-CIDR6, PROCESS-NAME, PROCESS-PATH-REGEX, GEOIP, GEOSITE, RULE-SET, DST-PORT, MATCH',
        },
        value: { type: 'string', description: 'Rule pattern/payload, e.g. okx.com or app:cursor' },
        target: { type: 'string', description: 'Target exit/group, e.g. 海外出口, AI直出, DIRECT, REJECT' },
        note: { type: 'string' },
        fake_ip_bypass: { type: 'boolean', description: 'Bypass Fake-IP (add to dns.fake-ip-filter) for DIRECT domain rules' },
        platform_overrides: { type: 'object', description: 'Optional per-OS matchers { macos, windows, ios } for custom cross-platform apps' },
        rules: {
          type: 'array',
          description: 'For action=add_batch: list of rules to prepend atomically (e.g. multiple domains for one app).',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              value: { type: 'string' },
              target: { type: 'string' },
              note: { type: 'string' },
              fake_ip_bypass: { type: 'boolean' },
              platform_overrides: { type: 'object' },
            },
            required: ['value', 'target'],
            additionalProperties: false,
          },
        },
        platform_id: { type: 'string', description: 'Platform id for set_platform, e.g. claude, chatgpt, gemini, okx, x, youtube' },
        final_mode: { type: 'string', enum: ['rule', 'global', 'direct'] },
        final_target: { type: 'string' },
        force_unlock_claude: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_clash_verge',
    description: 'Scan local Clash Verge / Clash Verge Rev profiles (redacted, zero secrets) or 1-click import a profile by id.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'import'] },
        id: { type: 'string', description: 'Scanned profile id for action=import' },
        name: { type: 'string', description: 'Optional display name override' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_profiles',
    description:
      'Manage multiple saved local routing rule-set profiles (list all saved profiles, switch active profile, create a new blank or duplicated profile, rename, or delete a non-active profile).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'switch', 'create', 'delete', 'rename'] },
        id: { type: 'string', description: 'Profile id for switch / delete / rename' },
        name: { type: 'string', description: 'Profile name for create / rename' },
        duplicate_from: { type: 'string', description: 'Optional existing profile id to clone for action=create' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_app_routing',
    description:
      'List installed & active applications with their current per-app routing policy, switch a single app to FOLLOW/DIRECT/group/node (0ms hot-switch closing only that app\'s old connections, never disrupting AI Guard), or toggle whitelist direct-by-default mode.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'set', 'whitelist'] },
        app_id: { type: 'string', description: 'App ID or display/process name (for action=set).' },
        display_name: { type: 'string', description: 'Optional display name.' },
        rule_type: { type: 'string', enum: ['PROCESS-NAME', 'PROCESS-PATH-REGEX', 'APP'] },
        rule_value: { type: 'string' },
        process_names: { type: 'array', items: { type: 'string' } },
        target: { type: 'string', description: 'FOLLOW, DIRECT, or a group/node name (for action=set).' },
        enabled: { type: 'boolean', description: 'Whitelist direct-by-default toggle (for action=whitelist).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_speed_test',
    description:
      'Run a two-stage real 1 MB download throughput speed test (top-K lowest-latency nodes) or read cached MB/s speeds. Optionally auto-switches a non-AI-Guard policy group to the fastest real-throughput winner.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['cache', 'run'] },
        group: { type: 'string', description: 'Policy group name to probe (optional).' },
        nodes: { type: 'array', items: { type: 'string' }, description: 'Explicit physical node names to test.' },
        top_k: { type: 'integer', minimum: 1, maximum: 8, description: 'Number of lowest-latency candidates to run 1 MB throughput probe on (default 4).' },
        auto_select: { type: 'boolean', description: 'Switch the target group to the fastest winner (refused on AI Guard protected groups).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'yuno_local_diagnose',
    description:
      'Run protocol-level outage attribution (distinguishing local offline, DNS failure, subscription expiry, protocol/entry blocking, and Fail-Closed protection) and optionally apply safe auto-remediation (switch normal groups to alive modern protocols, chain dead fixed-egress nodes via an alive relay without changing egress IP or weakening Fail-Closed, flush DNS, or restore direct).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['diagnose', 'remediate', 'restore_direct'],
          description: 'diagnose (default): inspect health & protocol breakdown; remediate: apply fix; restore_direct: remove temporary chained relay.',
        },
        active_probe: {
          type: 'boolean',
          description: 'For action=diagnose: run live neutral local-network baseline + node delay probes (default false).',
        },
        remediation_action: {
          type: 'string',
          enum: ['auto_all', 'switch_group_to_modern', 'chain_fixed_egress', 'restore_direct', 'flush_dns'],
          description: 'For action=remediate: specific remediation action (default auto_all).',
        },
        group: { type: 'string', description: 'Optional target policy group name.' },
        node: { type: 'string', description: 'Optional target physical node name (for chain_fixed_egress or restore_direct).' },
        via_relay: { type: 'string', description: 'Optional relay/target node name.' },
        include_protected: {
          type: 'boolean',
          description: 'For auto_all: whether to also chain dead fixed-egress/protected nodes via alive modern relays (default true).',
        },
        auto_test: { type: 'boolean', description: 'Re-test affected node after applying relay change (default true).' },
      },
      additionalProperties: false,
    },
  },
];

async function executeTool(name, args = {}) {
  switch (name) {
    case 'yuno_local_get_topology': {
      const studio = await localRequest('GET', '/api/local/routing-studio');
      const section = args.section || 'summary';
      const ruleLimit = Math.min(500, Math.max(1, Number(args.rule_limit) || 80));
      const rq = String(args.rule_query || '').trim().toLowerCase();
      let rules = Array.isArray(studio.active_rules) ? studio.active_rules : [];
      if (rq) {
        rules = rules.filter(
          (r) =>
            String(r.payload || '').toLowerCase().includes(rq) ||
            String(r.proxy || '').toLowerCase().includes(rq) ||
            String(r.type || '').toLowerCase().includes(rq)
        );
      }
      const nodes = Array.isArray(studio.nodes) ? studio.nodes : [];
      const physicalNodes = nodes.filter((n) => n.kind === 'transit' || n.kind === 'residential');
      const groups = nodes.filter((n) => n.kind === 'group' || n.kind === 'chain');

      if (section === 'nodes') {
        return {
          connected: studio.connected,
          profile_name: studio.profile_name,
          physical_nodes: physicalNodes,
          node_dialer_overrides: studio.node_dialer_overrides ?? {},
          disabled_nodes: studio.disabled_nodes ?? [],
        };
      }
      if (section === 'groups') {
        return {
          connected: studio.connected,
          groups,
          custom_chains: studio.custom_chains ?? [],
          disabled_groups: studio.disabled_groups ?? [],
        };
      }
      if (section === 'rules') {
        return {
          total_rules_count: studio.total_rules_count ?? rules.length,
          matched_count: rules.length,
          final_mode: studio.final_mode,
          final_target: studio.final_target,
          active_rules: rules.slice(0, ruleLimit),
          custom_rules: studio.custom_rules ?? [],
          rule_overrides: studio.rule_overrides ?? [],
          disabled_rules: studio.disabled_rules ?? [],
        };
      }
      if (section === 'platforms') {
        return {
          platforms: studio.platforms ?? [],
          platform_overrides: studio.platform_overrides ?? {},
        };
      }
      return {
        connected: studio.connected,
        dns_guard_active: studio.dns_guard_active,
        profile_name: studio.profile_name,
        final_mode: studio.final_mode,
        final_target: studio.final_target,
        counts: {
          physical_nodes: physicalNodes.length,
          groups: groups.length,
          total_rules: studio.total_rules_count ?? rules.length,
          custom_rules: (studio.custom_rules ?? []).length,
          rule_overrides: (studio.rule_overrides ?? []).length,
          disabled_rules: (studio.disabled_rules ?? []).length,
        },
        groups,
        physical_nodes: physicalNodes,
        platforms: studio.platforms ?? [],
        node_dialer_overrides: studio.node_dialer_overrides ?? {},
        active_rules_sample: rules.slice(0, section === 'all' ? ruleLimit : Math.min(50, ruleLimit)),
      };
    }

    case 'yuno_local_simulate_route': {
      return await localRequest('POST', '/api/local/routing-studio/simulate', {
        host: args.host,
        process: args.process || undefined,
      });
    }

    case 'yuno_local_preview_and_test_rule': {
      return await localRequest('POST', '/api/local/routing-studio/rule/preview-and-test', {
        raw_input: args.raw_input || undefined,
        type: args.type || undefined,
        value: args.value || undefined,
        target: args.target || undefined,
        note: args.note || undefined,
        fake_ip_bypass: typeof args.fake_ip_bypass === 'boolean' ? args.fake_ip_bypass : undefined,
        test_host: args.test_host || undefined,
        test_process: args.test_process || undefined,
        run_live_probe: Boolean(args.run_live_probe),
      });
    }

    case 'yuno_local_test_nodes': {
      let names = Array.isArray(args.names) ? args.names.filter(Boolean) : [];
      if (args.all || names.length === 0) {
        const studio = await localRequest('GET', '/api/local/routing-studio');
        names = (studio.nodes || [])
          .filter((n) => n.kind !== 'builtin')
          .map((n) => n.name);
      }
      return await localRequest('POST', '/api/local/routing-studio/test-node', {
        names,
        timeout_ms: args.timeout_ms ?? 5000,
        url: typeof args.url === 'string' && args.url.trim() ? args.url.trim() : undefined,
      });
    }

    case 'yuno_local_set_node_transit': {
      const res = await localRequest('POST', '/api/local/routing-studio/set-transit', {
        node: args.node,
        dialer_proxy: args.dialer_proxy ?? null,
        auto_test: args.auto_test !== false,
        timeout_ms: args.timeout_ms ?? 6000,
      });
      const updatedNode = (res.studio?.nodes || []).find((n) => n.name === res.node) || null;
      return {
        ok: true,
        node: res.node,
        dialer_proxy: res.dialer_proxy ?? null,
        test_result: res.test_result ?? null,
        resolved_trail: updatedNode?.resolved_trail ?? null,
        alive: updatedNode?.alive ?? null,
        delay_ms: updatedNode?.delay_ms ?? null,
      };
    }

    case 'yuno_local_upsert_node': {
      const payload = {
        id: args.id || `node_${Date.now().toString(36)}`,
        name: args.name,
        type: args.type,
        server: args.server,
        port: args.port,
        password: args.password,
        username: args.username,
        uuid: args.uuid,
        cipher: args.cipher,
        sni: args.sni,
        tls: args.tls,
        udp: args.udp,
        skip_cert_verify: args.skip_cert_verify,
        network: args.network,
        ws_path: args.ws_path,
        flow: args.flow,
        pbk: args.pbk,
        sid: args.sid,
        fp: args.fp,
        tag: args.tag,
        dialer_proxy: args.dialer_proxy ?? undefined,
      };
      const studio = await localRequest('POST', '/api/local/routing-studio/node/upsert', payload);
      return { ok: true, message: studio.message, node: (studio.nodes || []).find((n) => n.name === args.name) };
    }

    case 'yuno_local_import_uris': {
      const studio = await localRequest('POST', '/api/local/routing-studio/import-uris', {
        text: args.text,
        tag: args.tag || undefined,
      });
      return { ok: true, imported_count: studio.imported_count, message: studio.message };
    }

    case 'yuno_local_delete_node': {
      const studio = await localRequest('POST', '/api/local/routing-studio/node/delete', {
        id: args.id || undefined,
        name: args.name || undefined,
      });
      return { ok: true, message: studio.message, disabled_nodes: studio.disabled_nodes ?? [] };
    }

    case 'yuno_local_select_group': {
      const studio = await localRequest('POST', '/api/local/routing-studio/select-group', {
        group: args.group,
        target: args.target,
      });
      const updated = (studio.nodes || []).find((n) => n.name === args.group) || null;
      return { ok: true, message: studio.message, group: updated };
    }

    case 'yuno_local_manage_group': {
      const studio = await localRequest('GET', '/api/local/routing-studio');
      const existingChains = Array.isArray(studio.custom_chains) ? studio.custom_chains : [];
      const existingDisabled = Array.isArray(studio.disabled_groups) ? studio.disabled_groups : [];
      const groupName = String(args.name || '').trim();
      if (!groupName) throw new Error('name is required');

      if (args.action === 'upsert') {
        const hops = Array.isArray(args.hops) ? args.hops.map((h) => String(h).trim()).filter(Boolean) : [];
        if (hops.length === 0) throw new Error('hops (non-empty array) is required for upsert');
        const mode = args.mode || 'select';
        const prev = existingChains.find((c) => c.name === groupName || (args.id && c.id === args.id));
        const chainObj = {
          id: args.id || prev?.id || `group_${groupName}`,
          name: groupName,
          mode,
          hops,
          interval: args.interval ?? prev?.interval,
          tolerance: args.tolerance ?? prev?.tolerance,
          note: args.note ?? prev?.note,
          tier: args.tier ?? prev?.tier,
        };
        const nextChains = prev
          ? existingChains.map((c) => (c.name === groupName || c.id === chainObj.id ? chainObj : c))
          : [...existingChains, chainObj];
        const nextDisabled = existingDisabled.filter((g) => g !== groupName);
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          custom_chains: nextChains,
          disabled_groups: nextDisabled,
        });
        return {
          ok: true,
          message: updated.message,
          group: (updated.nodes || []).find((n) => n.name === groupName) || chainObj,
        };
      }

      if (args.action === 'delete') {
        const wasCustomOnly = existingChains.some((c) => c.name === groupName && !String(c.id).startsWith('group_'));
        const nextChains = existingChains.filter((c) => c.name !== groupName && c.id !== args.id);
        const nextDisabled = wasCustomOnly
          ? existingDisabled
          : Array.from(new Set([...existingDisabled, groupName]));
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          custom_chains: nextChains,
          disabled_groups: nextDisabled,
        });
        return { ok: true, message: `已删除策略组「${groupName}」`, disabled_groups: updated.disabled_groups ?? [] };
      }

      throw new Error(`Unsupported action: ${args.action}`);
    }

    case 'yuno_local_manage_rules': {
      const studio = await localRequest('GET', '/api/local/routing-studio');
      const act = args.action;

      if (act === 'list') {
        const limit = Math.min(500, Math.max(1, Number(args.limit) || 100));
        const q = String(args.query || '').trim().toLowerCase();
        let rules = Array.isArray(studio.active_rules) ? studio.active_rules : [];
        if (q) {
          rules = rules.filter(
            (r) =>
              String(r.payload || '').toLowerCase().includes(q) ||
              String(r.proxy || '').toLowerCase().includes(q) ||
              String(r.type || '').toLowerCase().includes(q)
          );
        }
        return {
          total_rules_count: studio.total_rules_count ?? rules.length,
          matched_count: rules.length,
          final_mode: studio.final_mode,
          final_target: studio.final_target,
          rules: rules.slice(0, limit),
        };
      }

      if (act === 'add') {
        const rType = String(args.type || 'DOMAIN-SUFFIX').trim().toUpperCase();
        const rVal = String(args.value || '').trim();
        const rTarget = String(args.target || '').trim();
        if (!rVal || !rTarget) throw new Error('value and target are required for action=add');
        const nextRule = {
          id: `rule_${Date.now().toString(36)}`,
          type: rType,
          value: rVal,
          target: rTarget,
          note: args.note || undefined,
          ...(args.fake_ip_bypass === true ? { fake_ip_bypass: true } : {}),
          ...(args.platform_overrides ? { platform_overrides: args.platform_overrides } : {}),
        };
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          custom_rules: [nextRule, ...(studio.custom_rules || [])],
          force_unlock_claude: args.force_unlock_claude,
        });
        return { ok: true, added: nextRule, total_rules_count: updated.total_rules_count };
      }

      if (act === 'add_batch') {
        const rawList = Array.isArray(args.rules) ? args.rules : [];
        if (rawList.length === 0) throw new Error('rules (non-empty array) is required for action=add_batch');
        const stamp = Date.now().toString(36);
        const created = rawList
          .map((item, idx) => ({
            id: `rule_${stamp}_${idx}`,
            type: String(item.type || 'DOMAIN-SUFFIX').trim().toUpperCase(),
            value: String(item.value || '').trim(),
            target: String(item.target || args.target || '').trim(),
            note: item.note || args.note || undefined,
            ...(item.fake_ip_bypass === true ? { fake_ip_bypass: true } : {}),
            ...(item.platform_overrides ? { platform_overrides: item.platform_overrides } : {}),
          }))
          .filter((r) => r.value && r.target);
        if (created.length === 0) throw new Error('No valid rules with value and target in rules array');
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          custom_rules: [...created, ...(studio.custom_rules || [])],
          force_unlock_claude: args.force_unlock_claude,
        });
        return { ok: true, added_count: created.length, added: created, total_rules_count: updated.total_rules_count };
      }

      if (act === 'edit') {
        const rType = String(args.type || 'DOMAIN-SUFFIX').trim().toUpperCase();
        const rVal = String(args.value || '').trim();
        const rTarget = String(args.target || '').trim();
        if (!rTarget) throw new Error('target is required for action=edit');

        if (rType === 'MATCH') {
          const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
            final_target: rTarget,
          });
          return { ok: true, final_target: updated.final_target };
        }
        if (args.custom_id) {
          const nextCustom = (studio.custom_rules || []).map((r) =>
            r.id === args.custom_id
              ? { ...r, type: rType, value: rVal || r.value, target: rTarget, note: args.note ?? r.note }
              : r
          );
          const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
            custom_rules: nextCustom,
            force_unlock_claude: args.force_unlock_claude,
          });
          return { ok: true, custom_rules_count: (updated.custom_rules || []).length };
        }
        const mk = String(args.match_key || '').trim();
        if (!mk) throw new Error('Either custom_id or match_key is required for action=edit');
        if (!rVal) throw new Error('value is required for action=edit');
        const existingOv = Array.isArray(studio.rule_overrides) ? studio.rule_overrides : [];
        const nextOv = [
          ...existingOv.filter((ov) => ov.match_key !== mk),
          { match_key: mk, type: rType, value: rVal, target: rTarget },
        ];
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          rule_overrides: nextOv,
          force_unlock_claude: args.force_unlock_claude,
        });
        return { ok: true, match_key: mk, rule_overrides: updated.rule_overrides ?? [] };
      }

      if (act === 'delete') {
        if (args.custom_id) {
          const nextCustom = (studio.custom_rules || []).filter((r) => r.id !== args.custom_id);
          const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
            custom_rules: nextCustom,
          });
          return { ok: true, deleted_custom_id: args.custom_id, total_rules_count: updated.total_rules_count };
        }
        const mk =
          String(args.match_key || '').trim() ||
          (args.type && args.value && args.target
            ? canonicalRuleKey(args.type, args.value, args.target)
            : '');
        if (!mk) throw new Error('Provide custom_id, match_key, or (type + value + target) for action=delete');
        const nextOv = (studio.rule_overrides || []).filter((ov) => ov.match_key !== mk);
        const nextDisabled = Array.from(new Set([...(studio.disabled_rules || []), mk]));
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          rule_overrides: nextOv,
          disabled_rules: nextDisabled,
        });
        return { ok: true, deleted_match_key: mk, disabled_rules_count: (updated.disabled_rules || []).length };
      }

      if (act === 'set_platform') {
        const pid = String(args.platform_id || '').trim();
        if (!pid) throw new Error('platform_id is required for action=set_platform');
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', {
          platform_overrides: { [pid]: args.target ?? null },
          force_unlock_claude: args.force_unlock_claude,
        });
        return { ok: true, platform_overrides: updated.platform_overrides };
      }

      if (act === 'set_final') {
        const patch = {};
        if (args.final_mode) patch.final_mode = args.final_mode;
        if (args.final_target !== undefined) patch.final_target = args.final_target;
        const updated = await localRequest('POST', '/api/local/routing-studio/apply', patch);
        return { ok: true, final_mode: updated.final_mode, final_target: updated.final_target };
      }

      throw new Error(`Unsupported rule action: ${act}`);
    }

    case 'yuno_local_clash_verge': {
      if (args.action === 'list') {
        return await localRequest('GET', '/api/local/clash-verge/profiles');
      }
      if (args.action === 'import') {
        if (!args.id) throw new Error('id is required for action=import');
        const res = await localRequest('POST', '/api/local/clash-verge/import', {
          id: args.id,
          name: args.name || undefined,
        });
        return { ok: true, imported_count: res.imported_count, profile_name: res.studio?.profile_name };
      }
      throw new Error(`Unsupported action: ${args.action}`);
    }

    case 'yuno_local_profiles': {
      if (args.action === 'list') {
        return await localRequest('GET', '/api/local/profiles');
      }
      if (args.action === 'switch') {
        if (!args.id) throw new Error('id is required for action=switch');
        const res = await localRequest('POST', '/api/local/profiles/switch', { id: args.id });
        return {
          ok: true,
          active_id: res.active_id,
          profiles: res.profiles,
          profile_name: res.studio?.profile_name,
        };
      }
      if (args.action === 'create') {
        if (!args.name) throw new Error('name is required for action=create');
        const res = await localRequest('POST', '/api/local/profiles/create', {
          name: args.name,
          duplicate_from: args.duplicate_from || undefined,
        });
        return {
          ok: true,
          active_id: res.active_id,
          profiles: res.profiles,
          profile_name: res.studio?.profile_name,
        };
      }
      if (args.action === 'delete') {
        if (!args.id) throw new Error('id is required for action=delete');
        return await localRequest('POST', '/api/local/profiles/delete', { id: args.id });
      }
      if (args.action === 'rename') {
        if (!args.id || !args.name) throw new Error('id and name are required for action=rename');
        return await localRequest('POST', '/api/local/profiles/rename', { id: args.id, name: args.name });
      }
      throw new Error(`Unsupported action: ${args.action}`);
    }

    case 'yuno_local_app_routing': {
      if (args.action === 'list') {
        return await localRequest('GET', '/api/local/app-routing');
      }
      if (args.action === 'whitelist') {
        return await localRequest('POST', '/api/local/app-routing/whitelist-mode', {
          enabled: Boolean(args.enabled),
        });
      }
      if (args.action === 'set') {
        if (!args.app_id || !args.target) {
          throw new Error('app_id and target are required for action=set');
        }
        let match = null;
        try {
          const listRes = await localRequest('GET', '/api/local/app-routing');
          const apps = Array.isArray(listRes?.apps) ? listRes.apps : [];
          const low = String(args.app_id).trim().toLowerCase();
          match = apps.find(
            (a) =>
              String(a.id || '').toLowerCase() === low ||
              String(a.display_name || '').toLowerCase() === low ||
              (Array.isArray(a.process_names) && a.process_names.some((p) => String(p).toLowerCase() === low))
          );
        } catch {
          // Fall back to backend canonical resolution if listing fails
        }
        const payload = match
          ? {
              app_id: match.id,
              display_name: args.display_name || match.display_name,
              rule_type: args.rule_type || match.rule_type || undefined,
              rule_value: args.rule_value || match.rule_value || undefined,
              process_names:
                Array.isArray(args.process_names) && args.process_names.length
                  ? args.process_names
                  : match.process_names || undefined,
              target: args.target,
            }
          : {
              app_id: args.app_id,
              display_name: args.display_name || args.app_id,
              rule_type: args.rule_type || undefined,
              rule_value: args.rule_value || undefined,
              process_names: Array.isArray(args.process_names) ? args.process_names : undefined,
              target: args.target,
            };
        return await localRequest('POST', '/api/local/app-routing/set', payload);
      }
      throw new Error(`Unsupported action: ${args.action}`);
    }

    case 'yuno_local_speed_test': {
      if (args.action === 'cache') {
        return await localRequest('GET', '/api/local/speed-test/cache');
      }
      if (args.action === 'run') {
        return await localRequest('POST', '/api/local/speed-test/run', {
          group: args.group || undefined,
          nodes: Array.isArray(args.nodes) ? args.nodes : undefined,
          top_k: args.top_k || 4,
          auto_select: Boolean(args.auto_select),
        });
      }
      throw new Error(`Unsupported action: ${args.action}`);
    }

    case 'yuno_local_diagnose': {
      const action = args.action || 'diagnose';
      if (action === 'diagnose') {
        if (args.active_probe) {
          return await localRequest('POST', '/api/local/diagnostics/outage', { active_probe: true });
        }
        return await localRequest('GET', '/api/local/diagnostics/outage');
      }
      if (action === 'restore_direct') {
        return await localRequest('POST', '/api/local/diagnostics/remediate', {
          action: 'restore_direct',
          node: args.node || undefined,
          auto_test: args.auto_test !== false,
        });
      }
      if (action === 'remediate') {
        return await localRequest('POST', '/api/local/diagnostics/remediate', {
          action: args.remediation_action || 'auto_all',
          group: args.group || undefined,
          node: args.node || undefined,
          via_relay: args.via_relay || undefined,
          include_protected: args.include_protected !== false,
          auto_test: args.auto_test !== false,
        });
      }
      throw new Error(`Unsupported action: ${action}`);
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// MARK: - Minimal Stdio JSON-RPC 2.0 MCP Transport

function writeJSON(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'notifications/initialized') {
    return;
  }
  if (method === 'initialize') {
    writeJSON({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }
  if (method === 'ping') {
    writeJSON({ jsonrpc: '2.0', id, result: {} });
    return;
  }
  if (method === 'tools/list') {
    writeJSON({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }
  if (method === 'tools/call') {
    try {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await executeTool(toolName, toolArgs);
      writeJSON({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
    } catch (err) {
      writeJSON({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
        },
      });
    }
    return;
  }
  if (id !== undefined) {
    writeJSON({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
});
