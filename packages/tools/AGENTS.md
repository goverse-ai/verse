# tools

Filesystem, terminal, browser, mcp, and a2a packs live here. Paths stay under an allowed root. Writes and terminal runs wait for a person. An MCP tool that is not read-only waits for a person. `a2a` `send` to a connected remote agent does not wait. `a2a` `handoff` waits for a person. Connector and remote-agent records store environment names, not secret values. `personApproved` comes from the host.

```bash
pnpm --filter @verse/tools check
pnpm pack-check
```

`pack-check` does not call a model. Do not launch Chromium in that check.
