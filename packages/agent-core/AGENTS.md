# agent-core

This package runs a turn. Mount only packs whose slug and contract version are in `KNOWN_PACKS`. git is `2`. filesystem, terminal, browser, desktop, skill, mcp, hub, memory, todo, and a2a are `1`. An unknown slug or version is refused. A turn with no mounted pack stops before the model is called. The host may pass journal, production-trace, debug-span, and logger ports. Production traces stay metadata-only. Skill discovery lives here. The prompt lists skill name and description; the body loads on demand. Hub add writes a skill, connector, agent, or remote-agent folder and waits for a person. Agent create can start from a template in `agent-templates.json`. `memory` `recall` returns journal rows for the active agent. `todo` keeps one list per agent and refuses a second `in_progress` item.

```bash
pnpm --filter @verse/agent-core check
pnpm test -- packages/agent-core/src/packs.test.ts
```

Do not add an agent SDK. The loop is this package's code.
