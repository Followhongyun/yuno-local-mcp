# yuno-local-mcp

[![Followhongyun/yuno-local-mcp MCP server](https://glama.ai/mcp/servers/Followhongyun/yuno-local-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Followhongyun/yuno-local-mcp)

Zero-dependency local stdio **Model Context Protocol (MCP)** server (16 tools) and CLI for **[Yuno Desktop](https://getyuno.app/)** — native Swift (macOS 13+) and Rust (Windows 10/11) pure local desktop software for deterministic network routing, Zero-MITM L3/L4 Fail-Closed AI Guard, and protocol outage diagnostics.

- **Docs & Playbook**: [getyuno.app/en/docs/mcp](https://getyuno.app/en/docs/mcp) ([中文文档](https://getyuno.app/zh/docs/mcp))
- **Free Browser Pre-Flight Check** (zero login, zero database): [getyuno.app/en/tools/preflight](https://getyuno.app/en/tools/preflight)
- **Download Yuno Desktop** (Free forever Guest Mode + one-time perpetual licenses): [getyuno.app](https://getyuno.app/)

> **Pure Local Software Boundary**: Yuno Desktop and `yuno-local-mcp` are strictly local software. Yuno does **not** sell, host, or bundle any servers, IPs, or network bandwidth — users bring their own lawful local network configuration (BYO).

---

## Security Model (Loopback-Only `0600` Bridge)

`yuno-local-mcp` speaks **exclusively** over local loopback (`127.0.0.1` / `localhost` / `::1`) to the running Yuno Desktop daemon using an owner-only (`0600` on macOS, user-scoped DACL on Windows) bridge token file:

- **macOS**: `~/Library/Application Support/Yuno/local-mcp-bridge.json`
- **Windows**: `%LOCALAPPDATA%\Yuno\local-mcp-bridge.json` (or `%ProgramData%\Yuno\local-mcp-bridge.json`)

No root shell privileges, no cloud relay, no MITM root certificates, and non-loopback URLs are rejected unconditionally before any request is sent.

---

## Quick Start

### 1. Install Yuno Desktop
Download and launch [Yuno Desktop](https://getyuno.app/) (macOS 13+ Apple Silicon/Intel or Windows 10/11 x64). Yuno Free works immediately in Guest Mode with zero sign-up.

### 2. Connect Your Coding Agent (Claude Code, Cursor, Codex, Antigravity)

If you enabled the bundled CLI in **Yuno Settings → General → CLI (`yuno`)**, point your MCP client to `yuno mcp`:

```json
{
  "mcpServers": {
    "yuno-local": {
      "command": "yuno",
      "args": ["mcp"]
    }
  }
}
```

Or run this repository directly with Node.js `>= 20` (zero `npm install` needed):

```json
{
  "mcpServers": {
    "yuno-local": {
      "command": "node",
      "args": ["/path/to/yuno-local-mcp/server.mjs"]
    }
  }
}
```

### 3. Verify from Your Agent or Terminal

```bash
# Explain which rule and exit handles api.anthropic.com
node ./yuno-cli.mjs explain api.anthropic.com

# Run 5-layer protocol outage diagnosis
node ./yuno-cli.mjs doctor --probe

# Run real 1 MB throughput speed test
node ./yuno-cli.mjs speed --json
```

---

## 16 Local MCP Tools

| Category | Tool | What It Does |
| :--- | :--- | :--- |
| **Diagnostics & Auto-Heal** | `yuno_local_diagnose` | 5-layer protocol outage attribution (local offline / DNS / expired sub / single-protocol block / Fail-Closed) + safe remediation or direct restore |
| **Topology & Simulation** | `yuno_local_get_topology` | Read the 4-column Routing Star Map (`rules/apps → entry groups → chains → nodes`) with live latencies and active selections |
| | `yuno_local_simulate_route` | Trace full hop-by-hop route resolution for any domain, IP, or process name (`api.anthropic.com`, `github.com`) |
| **Latency & Throughput** | `yuno_local_test_nodes` | Measure single, batch, or full-fleet node/group latency |
| | `yuno_local_speed_test` | Isolated two-stage 1 MB real throughput benchmark (`MB/s`) without disrupting active connections |
| **Per-App & Rules** | `yuno_local_app_routing` | Inspect or switch per-app routing (`PROXY` / `DIRECT` / group) and direct-by-default mode |
| | `yuno_local_preview_and_test_rule` | Dry-run a candidate routing rule before writing to config |
| | `yuno_local_manage_rules` | Full CRUD on custom/imported routing rules and platform overrides (respecting AI Guard Fail-Closed locks) |
| **Groups, Nodes & Transit** | `yuno_local_select_group` | 0 ms hitless selector switch on strategy groups |
| | `yuno_local_manage_group` | Create, edit, or delete strategy groups (`select` / `fallback` / `url-test` / `load-balance` / `chain`) |
| | `yuno_local_set_node_transit` | Set, switch, or clear `dialer-proxy` relay chaining with automatic cycle guard & end-to-end re-test |
| | `yuno_local_upsert_node` | Add or update local BYO nodes |
| | `yuno_local_import_uris` | Batch import standard proxy URIs locally |
| | `yuno_local_delete_node` | Delete a local node cleanly |
| **Profiles & Migration** | `yuno_local_profiles` | List, inspect, or switch local Yuno profiles |
| | `yuno_local_clash_verge` | Redacted scan & 1-click import of local Clash Verge / Clash Verge Rev profiles |

---

## Bundled Agent Skill (`SKILL.md`)

This repo includes a ready-to-use [`SKILL.md`](./SKILL.md) compatible with Claude Code, Antigravity, Cursor, and Codex so coding agents automatically know how to run route simulations, verify Claude egress hygiene, and diagnose local outages safely.

## Glama MCP Server Listing

View `yuno-local-mcp` on [Glama MCP Servers](https://glama.ai/mcp/servers/Followhongyun/yuno-local-mcp) to:

- browse all 16 local tools and check the server quality score
- inspect tool definitions with [MCP Inspector](https://glama.ai/mcp/inspector)

[![MCP Server](https://glama.ai/mcp/servers/Followhongyun/yuno-local-mcp/badge)](https://glama.ai/mcp/servers/Followhongyun/yuno-local-mcp)

## License

MIT — see [`LICENSE`](./LICENSE).
