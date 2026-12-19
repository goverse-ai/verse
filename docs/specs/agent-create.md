# Agent create

## Goal

Every loaded agent is a full specialist. A person creates one from Hub using a recommended template, then edits the fields before submit. Verse also ships practical loadable packages under `agents/`.

A specialist is the same object as any agent, scoped to one job: identity, model, instructions, tools, MCP, skills, context, memory and session, loop, approval, and observe.

Sources:

- [Claude Managed Agents: Define your agent](https://platform.claude.com/docs/en/managed-agents/agent-setup) — an agent bundles model, system prompt, tools, MCP servers, and skills.
- [OpenAI agent definitions](https://developers.openai.com/api/docs/guides/agents/define-agents) — model, instructions, tools, MCP, and guardrails belong on the specialist.
- [A2A Agent Card 1.0](https://a2a-protocol.org/latest/specification/) — name, description, and skills.
- [Anthropic Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview) — skills are procedural knowledge.

Agent-first selection stays in `docs/specs/agent-first.md`. Hub catalog rules stay in `docs/specs/hub.md`.

## Non-goals

- An agent SDK, OpenClaw, or a public agent registry.
- Letting the model flip a pack, skill, connector, MCP tool, or `personApproved`.
- Adding a new pack kind from a Hub form. `memory` is a workspace pack the loop knows.
- A model marketplace. The package may name `auto` or a pinned model id.
- Sharing one session, memory, or observe trail across agents.

## Bundle

The package owns:

| Field                            | Source                                               |
| -------------------------------- | ---------------------------------------------------- |
| slug, name, description, version | `agent.json`                                         |
| model                            | `agent.json` (`auto` or a pinned id)                 |
| instructions, context            | `bot/instructions.md` and files named by the package |
| packs                            | pack allowlist on the package                        |
| skills                           | agent-local `SKILL.md` folders                       |

The host owns, per agent:

| Field                                                | Source                                             |
| ---------------------------------------------------- | -------------------------------------------------- |
| selected packs, shared skills, connectors, MCP tools | `hub.json` profile                                 |
| session                                              | the store row for that `agentId`                   |
| memory                                               | journal rows for that `agentId`                    |
| observe                                              | traces, spans, and logs tagged with that `agentId` |
| Approve                                              | host `personApproved`                              |

`description` is optional on an old manifest. Hub shows it when present.

The `memory` pack is contract version `1`. Tool `memory`, operation `recall`, returns recent journal rows for the active agent only. Records are untrusted. Git keeps repo-scoped `recall`.

## Templates

The catalog lives in `packages/agent-core/src/agent-templates.json`. Default template is `specialist`.

Each template fills description, model, instructions, context, starter skill, and packs. Packs must already be in `KNOWN_PACKS`. The git pack stays on the git package.

| Id         | Packs                               |
| ---------- | ----------------------------------- |
| specialist | skill, hub, memory                  |
| files      | filesystem, skill, memory           |
| shell      | terminal, filesystem, skill, memory |
| browser    | browser, skill, memory              |
| desktop    | desktop, skill, memory              |
| notes      | skill, memory                       |
| research   | browser, filesystem, skill, memory  |
| connect    | mcp, skill, memory                  |
| blank      | skill, memory                       |

## Create

1. Hub UI. The Agents tab lists agents first. Add agent opens a dialog. The person picks a template, edits the fields, and submits. That submit is the person action.
2. Chat. The person asks the agent. `hub` `add_agent` may name a template and waits for Approve.

The writer fills missing fields from the template, then writes `agent.json`, instructions, context, one agent-local skill when supplied, stub `package.json`, and `AGENTS.md`. A new agent is discovered. The person clicks Use. The default active agent is `verse`.

## Shipped packages

Loadable folders the gateway discovers:

- `agents/verse` — orchestrator and manager. Default entry. Packs include `todo`.
- `agents/git` — version control. Gains description, context, and the `memory` pack.
- `agents/files`, `agents/shell`, `agents/browser`, `agents/desktop`, `agents/notes`, `agents/research`, `agents/operator`, `agents/connect`

`VERSE_AGENT` unset still loads `verse` when Hub has no saved agent. These packages are discovered specialists. The loop stays in `packages/agent-core`. Manager detail is in `docs/specs/verse-manager.md`.

## Acceptance

| Id            | Check                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| spec-kept     | This spec stays in the tree after the change.                                                               |
| card          | Hub shows description, model, packs, skills, connectors, session, memory, and observe for the active agent. |
| memory        | `memory` `recall` returns only the active agent's journal rows.                                             |
| logs          | Observe logs for the active agent omit another agent's rows. Rows with no `agentId` still show.             |
| template      | Hub lists templates. Specialist is the default create path.                                                 |
| create        | A UI create from Specialist writes description, context, skill, and the memory pack.                        |
| chat-template | `hub` `add_agent` with a template waits for Approve.                                                        |
| shipped       | Discovery loads verse, git, and the other shipped packages.                                                 |
| no-secret     | Hub payloads never include a key or a connector secret value.                                               |
| git-window    | The git window stays chat-only.                                                                             |
