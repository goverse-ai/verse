# Verse

Verse is a local automation host. It runs on this machine, calls a model you choose, and does only the work of the packs that are mounted. Approve pauses one dangerous call, then the same session continues.

The gateway owns the key, the sessions, and the packs. It discovers agent packages under `agents/`. The default entry agent is `verse`, the orchestrator and manager. It writes a todo list, works with its own packs, and names a specialist when the person should switch. git clones, updates, commits, pushes, and opens GitHub pull requests. Git policy stays in `agents/git`. Other shipped specialists are files, shell, browser, desktop, notes, research, operator, and connect. Manager detail is in `docs/specs/verse-manager.md`. The desktop and the web dashboard are views of the gateway sessions. `apps/vc` still mounts git and the skill pack, in-process, on the same loop. A mail or a schedule pack is another contract on that loop, added when you choose that work. Verse does not install OpenClaw.

The local hub lists agents, skills, packs, MCP connectors, and remote A2A agents. Desktop and web show that catalog. Verse is agent-first: each agent has its own description, instructions, model, context, skills, packs, connectors, remote agents, session, memory, and observe trail. A person picks an agent, then a subset of the tools that agent exposes. Hub lists agents, skills, packs, connectors, and remote agents first. A person adds a skill, connector, agent, or remote agent from a Hub dialog, or asks the agent in chat. Agent create starts from a template. A folder dropped by hand is still discovered. Hub detail is in `docs/specs/hub.md`. Agent-first detail is in `docs/specs/agent-first.md`. Create detail is in `docs/specs/agent-create.md`. A2A detail is in `docs/specs/a2a.md`.

The shared window is `@verse/ui` in `packages/ui`. Desktop, web, and the git window all use that package. Window layout and color are in `docs/specs/ui.md`. The tree is one pnpm workspace: `apps/*`, `packages/*`, and `agents/*`. The linker stays isolated.

## Run

From the tree root, install once with `pnpm install`. `pnpm dev` starts the gateway, the desktop, and the web. The gateway listens on `http://127.0.0.1:4777`. The web dashboard is the Vite URL printed for `@verse/web`. The first visit asks for SQLite or memory.

Copy `apps/gateway/.env.example` to `apps/gateway/.env.local` and set `OPENROUTER_API_KEY`. If that file is missing, the gateway still reads `agents/git/.env.local`. `VERSE_PROVIDER` defaults to `openrouter`. Set it to `openai` and set `OPENAI_API_KEY` to call OpenAI through the same loop. Chromium for the browser pack stays in `PLAYWRIGHT_BROWSERS_PATH`, which points at `apps/gateway/.playwright`. `VC_MODEL` defaults to `auto`: a read starts on `openai/gpt-6-luna`, and a write, a bad tool call, or a tool error continues on `anthropic/claude-sonnet-5.5`. Restart the gateway after changing them. The key stays out of the desktop, the web, the repo, and command arguments.

`pnpm --filter @verse/vc dev` opens the git-only window. Its key is `agents/git/.env.local`.

`pnpm check` typechecks the workspace. `pnpm lint` and `pnpm format` run Biome. `pnpm test` runs Vitest. `pnpm policy-check` checks git policy. `pnpm pack-check` checks the machine packs. `pnpm verify` runs that full gate. None of those checks call a model.

`pnpm eval` runs the git agent on fixture cases. It loads the same key as the gateway. Code graders are the hard gate. An LLM judge scores only what code cannot decide, through `packages/providers`. `VERSE_JUDGE_MODEL` pins the judge; otherwise it uses the strong model. The desktop, the web, and the gateway do not call the judge. Production traces stay metadata-only.

## What the gateway runs

The gateway loads each folder under `agents/` that has `agent.json`. A package names its slug, version, description, instructions, skills, context files, preferred model, and pack allowlist. git is package version `1`. An unknown package version is refused. Discovery is alphabetical. The active agent is the saved Hub slug, then `VERSE_AGENT`, then `verse`.

Before a turn, the gateway mounts a pack only when the slug and contract version match a pair the loop knows, only when the active agent lists that pack, and only when the person left that pack on for that agent. git is version `2`. filesystem, terminal, browser, desktop, skill, mcp, hub, memory, todo, and a2a are version `1`. An unknown version is not mounted, and a turn with no mounted pack stops before the model is called.

The prompt lists each enabled skill by name and description. The skill body loads when the person names the skill, when the task matches, or when `skill` `load` runs. Shared skills under `skills/` and connectors under `connectors/` start off until a person enables them for the active agent on Hub. A connected connector may expose every MCP tool, or only the tools the person left on. Connector records store environment names, not secret values. Each agent keeps its own session. `memory` `recall` returns that agent's journal rows. `todo` `list` returns that agent's todo list. Observe shows that agent's traces, spans, and logs. The manager prompt also lists loaded specialist slugs and descriptions.

Each conversation is a session. On first run, the web and desktop views ask where to keep that session. SQLite is the default: `verse.sqlite` in the gateway state directory, with WAL mode. Memory keeps the session only while the gateway is running. Postgres is not built. The store contract is `SessionStore` in `packages/memory`. SQLite uses Node `node:sqlite`. There is no ORM. The choice is stored in `store.json`. Desktop and web share the operator session. One session runs one turn at a time. After a restart, a SQLite transcript is still there. A memory transcript is gone.

The gateway streams model tokens to the views. Each model call and tool call writes a local production trace next to the journal. A production trace stores the turn, provider, model or tool name, duration, and token usage. It stores no prompt, tool args, tool result, or API key.

The same turn also writes local debug spans, structured logs, and a metric snapshot. A debug span is operator-only on this machine. It may store clipped, redacted prompt text, tool args, and tool results. Keys and auth headers are redacted. Desktop and web show that data on Observe, the local trace inspector: turns labeled by the user prompt, a waterfall of Turn, Model, Tool, and Approval steps, and readable Input and Output with raw JSON as a hint. The git window stays chat-only. `GET /v1/health` reports whether the process, store, key, agent, and packs are ready.

The git tools are `git_contract`, `git_read`, `git_write`, `connection`, `install`, and `recall`. Limits:

- Clone accepts only `github.com` URLs.
- Paths stay under an allowed root. The default root is `C:\Users\minhq\Documents\Tech`. `VC_ALLOWED_ROOTS` adds more roots, separated by semicolons.
- Force-push, remote branch deletion, hard reset, and clean are outside the contract.
- `pull` stops when the branch has diverged. It does not merge or rebase.
- Commit rejects an empty index and a detached HEAD.
- Commit and push on `main` or `master` need `confirmDefaultBranch`.
- Push rejects a branch that is not ahead of its upstream.
- `open_pr` rejects a branch that is not on `origin`.

The connection profile is `connection.json` in the gateway state directory. It stores the method, the GitHub login, and the remote name. It stores no token.

## Publish

`push` and `open_pr` need a person. The loop pauses that one call and the gateway broadcasts an approval event to every open view. Approve runs it. Deny returns a denied result. The same session then continues.

A failed preflight returns `summary: "rejected"` and does not park for Approve. `push` or `open_pr` returns `summary: "approval_required"` when the preflight passes. The model cannot set the approval flag.

## Agent packages

A specialist is a folder the gateway can load. `agents/verse` is the default manager. `agents/git` is the version-control specialist. Hub also lists files, shell, browser, desktop, notes, research, operator, and connect. You can add another from Hub using a template, from chat, or by dropping a folder with its own `agent.json`, description, instructions, skills, and context. The package may name a preferred model. The gateway uses that model when `VC_MODEL` is unset or `auto`. The package pack list is the ceiling. The person chooses which of those packs, shared skills, connectors, and MCP tools that agent may use. Packs stay the capability contracts. A package cannot add a new machine power, and it cannot set the approval flag.

The local hub is the catalog for agents, skills, packs, connectors, and remote A2A agents on this machine. A public package index is not built. Chat channels are not built. Verse speaks A2A JSON-RPC on loopback: it can call a remote agent, and a remote agent can ask Verse to do local work. The e2e peer is the sibling folder `a2a-fixture` next to this tree.

## What gets added later

The person still talks to gateway sessions. New work arrives as a pack, with its own contract and its own list of calls that need a person. The gateway mounts it only when the slug and contract version are ones the loop knows.

Mail and a schedule are not built. A child loop and a workflow engine are not built. The manager names a specialist. The person still clicks Use. Postgres is not built. Prisma and Drizzle are not built. Git policy stays in `agents/git`. The model key stays in the gateway. A separate `apps/observe` view of the same gateway is not built.
