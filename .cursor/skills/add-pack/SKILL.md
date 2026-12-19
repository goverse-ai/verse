---

name: add-pack
description: Add a Verse machine pack with a versioned contract. Use when asked to add a pack, capability, or tool contract.
disable-model-invocation: true
---

# Add a Verse pack

1. Add a workspace package or extend `packages/tools` / `packages/computer-use`.
2. Export a `ToolPack` with slug, contract version, tools, parse, and run. Dangerous calls return `approval_required` until the host passes `personApproved`.
3. Register the slug and version in `KNOWN_PACKS` in `packages/agent-core`. The gateway mounts a pack only when the slug and version match. skill, mcp, hub, memory, todo, and a2a are version `1`.
4. An agent package may list the pack. It cannot add a new machine power by itself.
5. Extend `pnpm pack-check` for path and approval gates. Do not call a model.
6. Run `pnpm verify`.
