# Verse manager

## Goal

The default Verse entry agent is `verse`. It is the orchestrator and manager. It owns the conversation, writes and follows a todo list, works semi-autonomously with its own packs, and stops for Approve or a person specialist switch. git stays the version-control specialist. The git window stays chat-only.

Sources:

- [OpenAI, A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/) — the manager owns the reply, corrects itself, and returns control on failure or a high-risk action.
- [OpenAI, Orchestration and handoffs](https://developers.openai.com/api/docs/guides/agents/orchestration) — a manager keeps the final answer. A handoff is later.
- [Anthropic, Building effective agents](https://www.anthropic.com/research/building-effective-agents) — the orchestrator breaks work into subtasks at run time.
- [Anthropic, Effective context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) — a todo list lives outside the context window.
- [Anthropic, multi-agent systems](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them) — start with one agent. Split only when context can be isolated.

Agent-first selection stays in `docs/specs/agent-first.md`. Hub catalog rules stay in `docs/specs/hub.md`.

## Non-goals

- A child loop, agents-as-tools, or a workflow engine. Remote A2A handoff is in `docs/specs/a2a.md`.
- Letting the model switch the active agent, flip a pack, or set `personApproved`.
- Giving `verse` the git pack. Clone, commit, push, and pull requests stay on git.
- An agent SDK, OpenClaw, or a second model client.

## Jobs

1. Own the conversation and give the final answer.
2. Restate the goal. Ask only when a missing fact would make the next step wrong.
3. For multi-step work, write a short todo list. Skip the list for a one-step ask.
4. Keep exactly one item `in_progress`. Update the list after each step.
5. Continue through safe reads and the next todo. Stop when the goal is done, blocked, or a person must act.
6. Use filesystem, terminal, browser, desktop, skill, hub, memory, todo, and a2a. If the work is version control, name `git` and ask the person to Use it on Hub. If a connected remote A2A agent should do the job, send that job. The remote agent does its own work.
7. The prompt lists loaded agent slugs and descriptions. Name a specialist when that contract fits. The person clicks Use.
8. `memory` `recall` for earlier work. Todos live in host state for this agent. Journal rows stay untrusted.
9. Mark a todo complete only after the result is checked. Then say what changed, what remains, and any risk.
10. Approve still pauses one dangerous call. Also stop on repeated failure, missing access, or an irreversible action.

## Todo pack

The `todo` pack is contract version `1`. Tool `todo`. Operations: `list`, `write`, `update`.

| Field  | Rule                                             |
| ------ | ------------------------------------------------ |
| id     | Host assigns one when `write` omits it           |
| text   | Required, one line                               |
| status | `pending`, `in_progress`, `done`, or `cancelled` |

The host stores one list per `agentId`. Another agent cannot read that list. A second `in_progress` item is refused. Todo writes are the manager's own notes. They do not wait for Approve. Hub shows the active agent's list.

## Default agent

Discovery stays alphabetical. The gateway picks `hub.agent`, then `VERSE_AGENT`, then `verse`. If that slug is missing, it falls back to `verse`, then the first loaded agent. An existing saved Hub agent stays until the person switches. `VERSE_AGENT=git` still works.

## Acceptance

| Id            | Check                                                              |
| ------------- | ------------------------------------------------------------------ |
| spec-kept     | This spec stays in the tree after the change.                      |
| default-verse | A fresh gateway with no saved agent loads `verse`.                 |
| todo-scope    | `todo` `list` returns only the active agent's items.               |
| one-progress  | A second `in_progress` item is refused.                            |
| hub-todos     | Hub shows the active agent's todos.                                |
| specialists   | The manager prompt lists loaded specialist slugs and descriptions. |
| git-stays     | git remains loadable. The git window stays chat-only.              |
| no-switch     | The model cannot switch the active agent.                          |
| no-secret     | Hub payloads never include a key or a connector secret value.      |
