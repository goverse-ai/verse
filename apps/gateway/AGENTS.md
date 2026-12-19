# gateway

This app owns the key, the sessions, the packs, and the local hub. It listens on `127.0.0.1:4777`. Renderers never see `OPENROUTER_API_KEY` or `OPENAI_API_KEY`. Observe routes return health, traces, spans, logs, and metrics. Hub routes list agents, skills, packs, connectors, remote agents, create templates, and the active agent's todos, and they add a skill, connector, agent, or remote agent from a form. Each agent has its own pack, skill, connector, remote-agent, and MCP tool selection, plus its own session, memory, todos, and observe trail. Those payloads never include a key or a connector secret value. The default agent is `verse` when Hub has no saved slug. A2A card and JSON-RPC live at `/.well-known/agent-card.json` and `/a2a`.

```bash
pnpm --filter @verse/gateway dev
pnpm --filter @verse/gateway check
```

Copy `.env.example` to `.env.local`. Do not put a key in source, logs, or command arguments. Desktop and web are views of this gateway. They do not call the model.
