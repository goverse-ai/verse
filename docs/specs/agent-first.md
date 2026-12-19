# Agent first

## Goal

Verse is agent-first. An agent is the unit a person uses. Each agent has its own description, instructions, model, context, skills, pack ceiling, connectors, MCP tools, session, memory, and observe trail. The hub catalogs those agents. A person selects an agent, then chooses a subset of the tools that agent exposes. Create from a template is in `docs/specs/agent-create.md`.

Sources used for this change:

- [OpenAI Agents SDK: Agents](https://openai.github.io/openai-agents-python/agents/) — an agent is a model with instructions, tools, and optional MCP servers.
- [OpenAI Agents SDK: MCP](https://openai.github.io/openai-agents-python/mcp/) — MCP tool allowlists belong on the agent.
- [MCP Tools, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) — the host UI shows which tools are exposed; a person can deny a call. `tools/list` may vary by authorization.
- [A2A Agent Card 1.0](https://a2a-protocol.org/latest/specification/) — an agent publishes name, description, and skills. Remote A2A detail is in `docs/specs/a2a.md`.
- [Anthropic Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview) — skills are procedural knowledge; MCP is connectivity.

SEP-1300 and SEP-1821 propose MCP `tools/list` filters. They are not in the 2026-07-28 spec. Verse filters on the host.

## Non-goals

- An agent SDK, OpenClaw, or a public agent registry.
- Letting the model flip a pack, skill, connector, or MCP tool.
- Adding a new pack kind from Hub.
- Sharing one session or one tool selection across agents.

## Agent card

Each loaded package is a local agent card:

| Field                          | Source                                     |
| ------------------------------ | ------------------------------------------ |
| name, slug, description, model | `agent.json`                               |
| instructions, context          | files named by the package                 |
| packs                          | pack allowlist on the package              |
| skills                         | agent-local `SKILL.md` folders             |
| connectors                     | connectors the person connected for it     |
| session                        | the store row for that `agentId`           |
| memory                         | journal rows for that `agentId`            |
| todos                          | todo list for that `agentId`               |
| observe                        | traces, spans, and logs for that `agentId` |

The package allowlist is the ceiling. The person cannot turn on a pack the package does not list.

## Selection

Gateway `hub.json` stores one profile per agent: selected packs, enabled shared skills, connected connectors, and optional MCP tool allowlists.

Defaults for a new profile: every pack the package lists is on. Shared skills and connectors start off. A missing MCP tool list means every tool on that connected connector. An empty list means no tools.

Hub shows the active agent's card and lets the person toggle packs, skills, connectors, and MCP tools for that agent. Switching agent opens that agent's session.

## Acceptance

| Id               | Check                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| spec-kept        | This spec stays in the tree after the change.                                                       |
| card             | Hub lists each agent's description, model, packs, skills, connectors, session, memory, and observe. |
| pack-subset      | A turn mounts only packs the person left on for that agent, and only packs the package lists.       |
| skill-subset     | A shared skill enabled for one agent stays off for another.                                         |
| connector-subset | A connector connected for one agent stays disconnected for another.                                 |
| mcp-subset       | An MCP tool the person turned off is absent from `mcp` `tools` and `call` rejects it.               |
| session          | Switching agent opens that agent's session.                                                         |
| memory           | `memory` `recall` returns only the active agent's journal rows.                                     |
| observe          | Observe traces, spans, and logs for the active agent omit another agent's rows.                     |
| no-secret        | Hub payloads never include a key or a connector secret value.                                       |
| git-window       | The git window stays chat-only.                                                                     |
