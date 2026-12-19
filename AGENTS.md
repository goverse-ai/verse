# Verse

This folder is the Verse tree. Do not rename it from an agent session.

Verse is a local automation host. The runtime is `packages/agent-core`. Packs are workspace packages the gateway mounts. Agent packages live under `agents/`. The default entry agent is `agents/verse`. The version-control agent is `agents/git`. Filesystem, terminal, and browser are `packages/tools`. Desktop control is `packages/computer-use`. Do not install OpenClaw. Specialists are loadable packages. Do not add a standing set of built-in role agents. The loop is this app's code. Do not add an agent SDK.

Coding agents that open this folder follow this file. Product detail is in `docs/verse.md`. The development loop is in `docs/method.md`. Nested files: `apps/gateway/AGENTS.md`, `packages/agent-core/AGENTS.md`, `packages/observe/AGENTS.md`, `packages/tools/AGENTS.md`, `packages/ui/AGENTS.md`, `packages/computer-use/AGENTS.md`, `agents/git/AGENTS.md`.

## Loop

Write a short spec first. Keep it after the change. Put host contracts in data. Implement. Run `pnpm verify`. Run `pnpm eval` only when a key is present. Do not add an agent SDK.

## Commands

```bash
pnpm install
pnpm dev
pnpm --filter @verse/vc dev
pnpm lint
pnpm format
pnpm check
pnpm test
pnpm test -- packages/security/src/index.test.ts
pnpm policy-check
pnpm pack-check
pnpm verify
pnpm eval
```

`pnpm check` typechecks. `pnpm verify` is the full deterministic gate. Do not call a model from those checks. `pnpm eval` calls a model and stays out of `verify`.

## Packages

This tree is one pnpm workspace. Run `pnpm install` here. The linker stays isolated (`nodeLinker: isolated` in `pnpm-workspace.yaml`). Do not hoist.

- `packages/agent-core` runs a turn. It mounts packs the caller passes. It also loads agent packages. git is version `2`. filesystem, terminal, browser, desktop, skill, mcp, hub, memory, todo, and a2a are version `1`. Refuse an unknown slug or contract version. A turn with no mounted pack stops before the model is called.
- `packages/providers` calls OpenRouter or OpenAI with `fetch`. OpenRouter is the default.
- `packages/memory` writes the journal and the sessions. The gateway store is SQLite or memory. SQLite uses Node `node:sqlite` behind `SessionStore`. Do not add Prisma, Drizzle, or `better-sqlite3` unless the schema or migrations grow; then use Drizzle on `node:sqlite`.
- `packages/observe` writes structured logs, local debug spans, redaction, and the metric snapshot. It does not call a model.
- `packages/security` is the approval result. `personApproved` is an argument the host passes. The model cannot set it.
- `packages/shared` is the wire types and the gateway client.
- `packages/ui` is `@verse/ui`, the shared window used by desktop, web, and the git window.
- `packages/tools` and `packages/computer-use` are the machine packs.

## Agents

- `agents/verse` is the default manager. Its slug is `verse`, package version `1`. It writes todos and names a specialist. The person still clicks Use.
- `agents/git` is the version-control agent package. Its slug is `git`, package version `1`. The git pack contract version is `2`. Git policy stays in `bot/lib`.
- Other shipped specialists are loadable folders under `agents/`: files, shell, browser, desktop, notes, research, operator, and connect.
- Another specialist is another folder under `agents/` with `agent.json`. The gateway discovers it. Packs stay versioned contracts. Hub create starts from a template.

## Apps

- `apps/gateway` owns the key, the sessions, and the packs. It listens on `127.0.0.1:4777`.
- `apps/desktop` and `apps/web` are views of that gateway. They do not call the model.
- `apps/vc` is the git-only window. It calls the same packages in-process and mounts git and skill.

`pnpm dev` starts the gateway, the desktop, and the web. `pnpm --filter @verse/vc dev` starts the git window.

Approve pauses one call, then the same session continues. `OPENROUTER_API_KEY` and `OPENAI_API_KEY` stay in the environment or in `apps/gateway/.env.local`. They stay out of every renderer, the repo, and command arguments.

`bot/instructions.md` inside `agents/git` stays the git prompt. The Verse sentence is passed to `loadSystemPrompt` by the gateway.

Shared dependency versions live in the catalog in `pnpm-workspace.yaml`. Use `"catalog:"` in package files.
