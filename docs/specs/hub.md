# Local hub

## Goal

Verse keeps one local hub. The hub is a catalog. Under it, five primitives stay separate: agents, skills, packs, MCP connectors, and remote A2A agents. Verse is agent-first: the person picks an agent, then a subset of the tools that agent exposes. A person adds a skill, connector, agent, or remote agent from Hub, or asks the agent in chat. Agent create starts from a template. Dropping a folder by hand still works and is optional. A public package index and a model marketplace stay later. Agent-first detail is in `docs/specs/agent-first.md`. Create detail is in `docs/specs/agent-create.md`. A2A detail is in `docs/specs/a2a.md`.

## Non-goals

- A public package index, MCP Registry sync, or paste-a-URL install.
- Hugging Face-style model catalog. The gateway still picks OpenRouter or OpenAI.
- A public agent registry.
- Hot-loading unknown pack binaries.
- Letting a skill or connector set `personApproved`.
- An agent SDK, OpenClaw, or a second model client.
- Adding a new pack kind from Hub. Packs stay versioned workspace contracts.

## Primitives

| Kind      | What it is                                                                            | Where it lives                                         |
| --------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Agent     | Specialist package: description, model, instructions, context, skills, pack allowlist | `agents/<slug>/agent.json`                             |
| Skill     | Procedural knowledge. No new machine power                                            | `skills/<name>/SKILL.md` and agent-local skill folders |
| Pack      | Versioned host contract with approval                                                 | workspace packages listed in `KNOWN_PACKS`             |
| Connector | MCP server for an outside service                                                     | `connectors/<slug>/connector.json`                     |
| Remote    | A2A agent that takes a job with its own tools                                         | `remote-agents/<slug>/remote.json`                     |

A skill follows the Agent Skills form: a directory with `SKILL.md`, YAML `name` and `description`. The prompt lists name and description. The body loads when the person names the skill, when the task matches, or when the `skill` pack loads it.

A connector record names a stdio command or an HTTP URL. It lists environment **names** only. Secret values stay in the gateway environment or `.env.local`. The hub payload never includes those values.

The `mcp` pack is contract version `1`. The `skill` pack is contract version `1`. The `hub` pack is contract version `1`. The `memory` pack is contract version `1`. The `todo` pack is contract version `1`. The `a2a` pack is contract version `1`. Write tools, and any tool that is not marked read-only, wait for Approve. Todo writes are the active agent's own notes and do not wait for Approve. `a2a` `send` to a connected remote agent does not wait for Approve. `a2a` `handoff` waits for Approve. An eval session does not run a connector write, a hub add, or an A2A send.

## Add

Default paths:

1. Hub UI. Each tab lists its catalog first. Add agent, Add skill, Add connector, and Add remote agent open a dialog. The person fills that dialog and submits. That submit is the person action. Agent create starts from a template, default `specialist`. Packs stay a list of toggles.
2. Chat. The person asks the agent. `hub` `add_skill`, `add_connector`, `add_agent`, or `add_remote` waits for Approve. `add_agent` may name a template.

A folder dropped by hand is still discovered. It is not the default.

A UI add or an approved chat add writes the folder, then enables a new shared skill or leaves a new connector or remote agent disconnected until the person connects it. A new agent is discovered and can be switched on Hub. A remote agent add fetches the Agent Card and stores name, description, and skills.

## Enable

Gateway state in `hub.json` records the active agent and one profile per agent: selected packs, enabled shared skills, connected connectors, connected remote agents, and MCP tool allowlists. Agent-local skills start enabled. Shared skills, connectors, and remote agents start off until a person enables them for that agent, except a skill the person just added from Hub. A pack stays off unless the package lists it. Enable, connect, pack select, MCP tool select, remote-agent connect, and agent switch are person actions on the hub routes. The model cannot flip them.

Unknown skill, connector, pack, or agent version is refused and shown.

## Surfaces

Desktop and web show Hub through `@verse/ui`. The git window stays chat-only. Renderers talk to the gateway client. They do not call the model and they never receive a key. Hub forms never ask for a secret value. Each Hub tab shows the list first. Create fields stay in a dialog until the person opens Add.

## Acceptance

| Id           | Check                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| spec-kept    | This spec stays in the tree after the change.                                                                    |
| skill-index  | The system prompt lists skill name and description. The skill body is absent until load.                         |
| skill-load   | Naming a skill, matching the task, or `skill` `load` returns the `SKILL.md` body.                                |
| refuse       | Unknown skill, connector, pack, or agent version is refused and shown.                                           |
| mcp-gate     | An MCP write without Approve does not run.                                                                       |
| hub-add-ui   | Hub lists agents, skills, packs, connectors, and remote agents first. Add opens a dialog. Agent create starts from a template.  |
| hub-add-chat | `hub` add without Approve does not write.                                                                        |
| agent-card   | Hub shows the active agent's description, model, packs, skills, connectors, session, memory, observe, and todos. |
| pack-subset  | Hub can turn off a pack the active agent lists. The next turn does not mount it.                                 |
| no-secret    | Hub payloads, logs, and UI never include API keys or connector secret values.                                    |
| local-only   | Local agent, skill, pack, and connector discovery reads folders on this machine. Remote Agent Cards are fetched from the stored card URL. |
| git-window   | The git window stays chat-only.                                                                                  |
