#!/usr/bin/env node
/**
 * Unified Yuno Desktop CLI (`yuno`) — Zero-Dependency Node 20/24 ESM
 *
 * Commands:
 *   yuno explain <host> [--process <name>] [--json]
 *   yuno route explain --host <host> [--process <name>] [--json]
 *   yuno mcp
 *   yuno skill install [--agent all|agents|gemini|claude|codex|cursor|windsurf] [--dry-run] [--json]
 *   yuno status [--json]
 *   yuno apps [list | set <app> <target> | whitelist on|off] [--json]
 *   yuno speed [--group <name>] [--nodes a,b] [--top 4] [--auto-select] [--json]
 *   yuno doctor [--probe] [--fix] [--restore [node]] [--json]
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_VERSION = '2.2.35';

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
        return { url: cleanUrl, token: parsed.token };
      }
    } catch {
      // try next path
    }
  }
  throw new Error(
    `Yuno Desktop is not running or local bridge was not found.\nChecked: ${candidateBridgePaths().join(', ')}`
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

const BOOLEAN_FLAGS = new Set(['json', 'auto-select', 'dry-run', 'help', 'version', 'probe', 'fix']);

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        const key = tok.slice(2, eq);
        const rawVal = tok.slice(eq + 1);
        if (BOOLEAN_FLAGS.has(key)) {
          const low = rawVal.toLowerCase();
          flags[key] = !(low === 'false' || low === '0' || low === 'no' || low === 'off');
        } else {
          flags[key] = rawVal;
        }
      } else {
        const key = tok.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else {
          const next = argv[i + 1];
          if (next !== undefined && !next.startsWith('-')) {
            flags[key] = next;
            i += 1;
          } else {
            flags[key] = true;
          }
        }
      }
    } else if (tok === '-h') {
      flags.help = true;
    } else if (tok === '-v') {
      flags.version = true;
    } else {
      positional.push(tok);
    }
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`Yuno CLI v${CLI_VERSION} — Local AI Workstation Routing & MCP Bridge

Usage:
  yuno explain <host> [--process <app>] [--json]
  yuno route explain --host <host> [--process <app>] [--json]
  yuno mcp
  yuno skill install [--agent all|agents|gemini|claude|codex|cursor|windsurf] [--dry-run] [--json]
  yuno status [--json]
  yuno apps [list | set <app> <target> | whitelist on|off] [--json]
  yuno speed [--group <name>] [--nodes a,b] [--top 4] [--auto-select] [--json]
  yuno doctor [--probe] [--fix] [--restore [node]] [--json]

Examples:
  yuno explain github.com
  yuno skill install
  yuno mcp
  yuno apps set Cursor "US-West"
  yuno speed --group Proxy --top 4 --auto-select
  yuno doctor --probe --fix`);
}

function formatExplainHuman(res, host, proc) {
  const sim = res.simulation || res;
  const matched = sim.matched_rule || sim.rule || '(MATCH fallback)';
  const target = sim.matched_target || sim.target || sim.entry_group || '-';
  const chainArr = Array.isArray(sim.resolved_chain) && sim.resolved_chain.length
    ? sim.resolved_chain
    : Array.isArray(sim.chain) && sim.chain.length
      ? sim.chain
      : [sim.entry_group, sim.resolved_group, sim.final_exit].filter(Boolean);
  const chain = chainArr.join(' -> ');
  const finalExit =
    sim.final_exit ||
    sim.final_node ||
    sim.exit_node ||
    (chainArr.length ? chainArr[chainArr.length - 1] : target);
  const delay = typeof sim.latency_ms === 'number' && sim.latency_ms > 0 ? `${sim.latency_ms} ms` : null;
  console.log(`Host:      ${host}${proc ? `  (process: ${proc})` : ''}`);
  if (sim.mode) console.log(`Mode:      ${sim.mode}`);
  if (sim.action) console.log(`Action:    ${sim.action}`);
  console.log(`Rule:      ${matched}${sim.rule_source_label ? `  [${sim.rule_source_label}]` : ''}`);
  console.log(`Target:    ${target}`);
  if (chain) console.log(`Chain:     ${chain}`);
  console.log(`Exit:      ${finalExit}${delay ? ` (${delay})` : ''}`);
  if (sim.note) console.log(`Note:      ${sim.note}`);
}

async function cmdExplain(positional, flags) {
  const host = String(flags.host || positional[0] || '').trim();
  const proc = flags.process ? String(flags.process).trim() : '';
  if (!host) {
    throw new Error('Missing host. Usage: yuno explain <host> [--process <app>] [--json]');
  }
  const payload = { host };
  if (proc) payload.process = proc;
  const res = await localRequest('POST', '/api/local/routing-studio/simulate', payload);
  if (flags.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  formatExplainHuman(res, host, proc);
}

function cmdMcp() {
  const serverPath = path.join(__dirname, 'server.mjs');
  if (!fs.existsSync(serverPath)) {
    throw new Error(`Missing MCP server entrypoint at ${serverPath}`);
  }
  const child = spawn(process.execPath, [serverPath], {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => process.exit(code ?? 0));
  child.on('error', (err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

function cmdSkillInstall(flags) {
  const skillSrc = path.join(__dirname, 'SKILL.md');
  if (!fs.existsSync(skillSrc)) {
    throw new Error(`Bundled SKILL.md not found at ${skillSrc}`);
  }
  const content = fs.readFileSync(skillSrc, 'utf8');
  const home = os.homedir();
  const specs = [
    {
      agent: 'agents',
      aliases: ['agents', 'universal'],
      always: true,
      rootDir: path.join(home, '.agents'),
      dest: path.join(home, '.agents', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'gemini',
      aliases: ['gemini', 'antigravity'],
      always: false,
      rootDir: path.join(home, '.gemini'),
      dest: path.join(home, '.gemini', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'gemini-config',
      aliases: ['gemini-config', 'gemini', 'antigravity'],
      always: false,
      onlyIfExistsOnExplicit: true,
      rootDir: path.join(home, '.gemini', 'config', 'skills'),
      dest: path.join(home, '.gemini', 'config', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'claude',
      aliases: ['claude'],
      always: false,
      rootDir: path.join(home, '.claude'),
      dest: path.join(home, '.claude', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'codex',
      aliases: ['codex'],
      always: false,
      rootDir: path.join(home, '.codex'),
      dest: path.join(home, '.codex', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'cursor',
      aliases: ['cursor'],
      always: false,
      rootDir: path.join(home, '.cursor'),
      dest: path.join(home, '.cursor', 'skills', 'yuno', 'SKILL.md'),
    },
    {
      agent: 'windsurf',
      aliases: ['windsurf'],
      always: false,
      rootDir: path.join(home, '.codeium', 'windsurf'),
      dest: path.join(home, '.codeium', 'windsurf', 'skills', 'yuno', 'SKILL.md'),
    },
  ];
  const requested = String(flags.agent || 'all').toLowerCase();
  let targets = [];
  if (requested === 'all') {
    for (const s of specs) {
      if (s.always || fs.existsSync(s.rootDir)) {
        targets.push([s.agent, s.dest]);
      }
    }
  } else {
    const seen = new Set();
    for (const part of requested.split(',').map((s) => s.trim()).filter(Boolean)) {
      const matched = specs.filter((s) => s.aliases.includes(part));
      if (!matched.length) {
        throw new Error(`Unknown agent "${part}". Valid values: all, agents, gemini, claude, codex, cursor, windsurf`);
      }
      for (const s of matched) {
        if (s.onlyIfExistsOnExplicit && part !== s.agent && !fs.existsSync(s.rootDir)) continue;
        if (!seen.has(s.agent)) {
          seen.add(s.agent);
          targets.push([s.agent, s.dest]);
        }
      }
    }
  }

  const dryRun = Boolean(flags['dry-run']);
  const results = [];
  for (const [agent, dest] of targets) {
    let status = 'installed';
    if (fs.existsSync(dest)) {
      const prev = fs.readFileSync(dest, 'utf8');
      status = prev === content ? 'unchanged' : 'updated';
    }
    if (!dryRun && status !== 'unchanged') {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content, 'utf8');
    }
    results.push({ agent, path: dest, status, dry_run: dryRun });
  }

  if (flags.json) {
    console.log(JSON.stringify({ ok: true, results }, null, 2));
    return;
  }
  for (const r of results) {
    console.log(`${r.dry_run ? '[dry-run] ' : ''}${r.agent.padEnd(7)} ${r.status.padEnd(10)} ${r.path}`);
  }
}

async function cmdStatus(flags) {
  const [state, studio] = await Promise.all([
    localRequest('GET', '/api/local/state'),
    localRequest('GET', '/api/local/routing-studio').catch(() => null),
  ]);
  const summary = {
    connected: Boolean(state.connected),
    mode: studio?.final_mode || state.mode || 'rule',
    profile: studio?.profile_name || state.active_profile_name || '-',
    tun_enabled: Boolean(state.tun_enabled),
    system_proxy_enabled: Boolean(state.system_proxy_enabled),
    nodes: Array.isArray(studio?.nodes) ? studio.nodes.length : 0,
    rules: studio?.total_rules_count ?? (Array.isArray(studio?.active_rules) ? studio.active_rules.length : 0),
  };
  if (flags.json) {
    console.log(JSON.stringify({ ok: true, summary, state }, null, 2));
    return;
  }
  console.log(`Status:    ${summary.connected ? 'Connected' : 'Disconnected'}`);
  console.log(`Profile:   ${summary.profile}  (mode: ${summary.mode})`);
  console.log(`TUN/Proxy: TUN=${summary.tun_enabled ? 'on' : 'off'}  SystemProxy=${summary.system_proxy_enabled ? 'on' : 'off'}`);
  console.log(`Topology:  ${summary.nodes} nodes · ${summary.rules} rules`);
}

async function cmdApps(positional, flags) {
  const action = positional[0] || 'list';
  if (action === 'list') {
    const res = await localRequest('GET', '/api/local/app-routing');
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    const apps = res.apps || [];
    console.log(`Apps (${apps.length}) · whitelist_direct_only=${Boolean(res.whitelist_direct_only)}`);
    for (const a of apps.slice(0, 40)) {
      const activeTag = a.active_connections > 0 ? ` [${a.active_connections} active]` : '';
      const lockTag = a.protected_ai ? ' [AI Guard]' : '';
      console.log(`  ${String(a.display_name).padEnd(24)} -> ${String(a.current_policy || 'FOLLOW').padEnd(18)}${activeTag}${lockTag}`);
    }
    return;
  }
  if (action === 'set') {
    const appQuery = positional[1];
    const target = positional[2];
    if (!appQuery || !target) {
      throw new Error('Usage: yuno apps set <app_name_or_id> <FOLLOW|DIRECT|group_or_node> [--json]');
    }
    const listRes = await localRequest('GET', '/api/local/app-routing');
    const apps = listRes.apps || [];
    const low = appQuery.toLowerCase();
    const match = apps.find(
      (a) =>
        String(a.id || '').toLowerCase() === low ||
        String(a.display_name || '').toLowerCase() === low ||
        (a.process_names || []).some((p) => String(p).toLowerCase() === low)
    );
    const payload = match
      ? {
          app_id: match.id,
          display_name: match.display_name,
          rule_type: match.rule_type,
          rule_value: match.rule_value,
          process_names: match.process_names,
          target,
        }
      : {
          app_id: `custom:${appQuery.toLowerCase().replace(/[^a-z0-9._-]+/g, '_')}`,
          display_name: appQuery,
          rule_type: 'PROCESS-NAME',
          rule_value: appQuery,
          process_names: [appQuery],
          target,
        };
    const res = await localRequest('POST', '/api/local/app-routing/set', payload);
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(
      `✓ ${payload.display_name} -> ${target}${res.fast_switched ? ' (0ms hot-switch)' : ''}` +
        (typeof res.closed_connections === 'number' ? ` · closed ${res.closed_connections} old conns` : '')
    );
    return;
  }
  if (action === 'whitelist') {
    const val = String(positional[1] || '').toLowerCase();
    if (val !== 'on' && val !== 'off') {
      throw new Error('Usage: yuno apps whitelist <on|off>');
    }
    const res = await localRequest('POST', '/api/local/app-routing/whitelist-mode', { enabled: val === 'on' });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(`✓ Whitelist direct-by-default mode: ${val.toUpperCase()}`);
    return;
  }
  throw new Error(`Unknown apps subcommand: ${action}. Use list | set | whitelist`);
}

async function cmdSpeed(flags) {
  const body = {
    top_k: flags.top ? Number(flags.top) : 4,
    auto_select: Boolean(flags['auto-select']),
  };
  if (flags.group) body.group = String(flags.group);
  if (flags.nodes) {
    body.nodes = String(flags.nodes)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const res = await localRequest('POST', '/api/local/speed-test/run', body);
  if (flags.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const rows = res.results || [];
  console.log(`Real 1 MB Throughput Test (${rows.length} tested${res.winner ? ` · winner: ${res.winner}` : ''}):`);
  for (const r of rows) {
    const speed = r.error ? `ERR (${r.error})` : `${Number(r.mbps || 0).toFixed(2)} MB/s`;
    const lat = typeof r.latency_ms === 'number' && r.latency_ms > 0 ? `${r.latency_ms} ms` : '-';
    console.log(`  ${String(r.node).padEnd(28)} ${lat.padStart(8)}   ${speed}`);
  }
  if (res.switched_group && res.winner) {
    console.log(`✓ Switched group "${res.switched_group}" -> "${res.winner}"`);
  }
}

async function cmdDoctor(flags) {
  if (flags.restore !== undefined) {
    const node = typeof flags.restore === 'string' && flags.restore.trim() ? flags.restore.trim() : undefined;
    const res = await localRequest('POST', '/api/local/diagnostics/remediate', {
      action: 'restore_direct',
      node,
      auto_test: true,
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(res.ok ? `✓ ${res.message}` : `! ${res.message}`);
    return;
  }

  const report = flags.probe
    ? await localRequest('POST', '/api/local/diagnostics/outage', { active_probe: true })
    : await localRequest('GET', '/api/local/diagnostics/outage');

  if (flags.fix) {
    const rem = await localRequest('POST', '/api/local/diagnostics/remediate', {
      action: 'auto_all',
      include_protected: true,
      auto_test: true,
    });
    if (flags.json) {
      console.log(JSON.stringify(rem, null, 2));
      return;
    }
    console.log(rem.ok ? `✓ ${rem.message}` : `! ${rem.message}`);
    const after = rem.diagnosis;
    if (after) {
      console.log(`Status:    ${after.status} (${after.root_cause})`);
      console.log(`Summary:   ${after.headline_zh}`);
    }
    return;
  }

  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`Status:    ${report.status} (${report.root_cause})`);
  console.log(`Summary:   ${report.headline_zh}`);
  if (report.detail_zh) console.log(`Detail:    ${report.detail_zh}`);
  if (Array.isArray(report.protocol_summary) && report.protocol_summary.length) {
    console.log('Protocols:');
    for (const p of report.protocol_summary) {
      const delay = typeof p.min_delay_ms === 'number' ? ` · min ${p.min_delay_ms} ms` : '';
      console.log(`  ${String(p.label).padEnd(16)} ${p.alive}/${p.total} alive${delay}`);
    }
  }
  if (Array.isArray(report.active_chain_remediations) && report.active_chain_remediations.length) {
    console.log('Active Chained Fallbacks:');
    for (const c of report.active_chain_remediations) {
      console.log(`  ${c.node} -> ${c.relay} (${c.mode})`);
    }
  }
  if (Array.isArray(report.recommended_actions) && report.recommended_actions.length) {
    console.log('Recommended Actions:');
    for (const a of report.recommended_actions) {
      console.log(`  [${a.kind}] ${a.label_zh} — ${a.reason_zh}`);
    }
  }
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  if (flags.version) {
    console.log(CLI_VERSION);
    return;
  }
  const cmd = positional[0];
  if (!cmd || flags.help) {
    printHelp();
    return;
  }

  switch (cmd) {
    case 'explain':
      await cmdExplain(positional.slice(1), flags);
      break;
    case 'route':
      if (positional[1] === 'explain') {
        await cmdExplain(positional.slice(2), flags);
      } else {
        throw new Error('Usage: yuno route explain --host <host> [--process <app>] [--json]');
      }
      break;
    case 'mcp':
      cmdMcp();
      break;
    case 'skill':
      if (positional[1] === 'install') {
        cmdSkillInstall(flags);
      } else {
        throw new Error('Usage: yuno skill install [--agent all|agents|gemini|claude|codex|cursor|windsurf] [--dry-run] [--json]');
      }
      break;
    case 'status':
      await cmdStatus(flags);
      break;
    case 'apps':
      await cmdApps(positional.slice(1), flags);
      break;
    case 'speed':
      await cmdSpeed(flags);
      break;
    case 'doctor':
      await cmdDoctor(flags);
      break;
    default:
      throw new Error(`Unknown command: ${cmd}. Run \`yuno --help\` for usage.`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
