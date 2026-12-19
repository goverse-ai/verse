---

name: add-agent-package
description: Add a Verse specialist folder under agents/ with agent.json. Use when asked to add a new agent package or specialist.
disable-model-invocation: true
---

# Add a Verse agent package

The default add path is Hub or chat. Drop a folder by hand only when the person asks for that path.

1. Create `agents/<slug>/` with `agent.json`, `package.json`, `tsconfig.json`, and `AGENTS.md`.
2. `agent.json` names slug, version `1`, description, instructions, skills, context, model, and pack allowlist. The slug matches the folder. Packs must already be known contracts. git is `2`. filesystem, terminal, browser, desktop, skill, mcp, hub, and memory are `1`.
3. Keep instructions and skills short. Prefer Agent Skills folders with `SKILL.md`. Host policy stays in TypeScript, not in the prompt.
4. The gateway discovers the folder. Do not add a standing built-in role agent.
5. Do not add an agent SDK or a second model client.
6. Run `pnpm check` and `pnpm test`.
