---
name: yuno
description: "Inspect and control Yuno Desktop local routing, per-app rules, route explanation, and real throughput speed tests via CLI (`yuno`) or local stdio MCP (`yuno mcp`)."
---

# Yuno Local Routing & AI Workstation Guard

Use Yuno's local CLI (`yuno`) or stdio MCP server (`yuno mcp`) to inspect, explain, and safely adjust routing on the user's workstation.

## Quick CLI Commands

- **Explain why a domain or app takes a route (zero-send simulation)**:
  ```bash
  yuno explain github.com --json
  yuno explain api.anthropic.com --process claude --json
  yuno route explain --host github.com --process Cursor --json
  ```
- **Inspect live status & egress topology**:
  ```bash
  yuno status --json
  ```
- **List or switch per-app routing (0ms hot-switch, closes only that app's old connections)**:
  ```bash
  yuno apps list --json
  yuno apps set Cursor "US-West" --json
  yuno apps set Spotify DIRECT --json
  yuno apps set Cursor FOLLOW --json
  ```
- **Run real 1 MB throughput speed test (Top 4 lowest-latency nodes)**:
  ```bash
  yuno speed --group Proxy --top 4 --json
  yuno speed --group Proxy --top 4 --auto-select --json
  ```
- **Diagnose outages by protocol and apply safe auto-remediation**:
  ```bash
  yuno doctor --probe --json
  yuno doctor --fix --json
  yuno doctor --restore --json
  ```
- **Attach Yuno as a local stdio MCP server (works with any MCP-compatible client)**:
  ```json
  {
    "mcpServers": {
      "yuno": {
        "command": "yuno",
        "args": ["mcp"]
      }
    }
  }
  ```

## Safety Guardrails (Non-Negotiable)

1. **Respect AI Guard locks**: Never route protected AI apps (`Claude Desktop`, `Claude Code CLI`) to `DIRECT` or auto-switch a protected AI group across changing egress IPs.
2. **Explain before mutating**: Always run `yuno explain` (or `yuno_local_simulate_route`) before changing rules so you know which rule currently matches.
3. **Loopback-only trust**: Yuno CLI and MCP talk strictly to local loopback using the owner-only `0600` bridge file written by Yuno Desktop. Never transmit local bridge tokens externally.
