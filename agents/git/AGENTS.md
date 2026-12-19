# git

This package is the version-control agent. The Verse tree is the parent of `agents/`, and its guide is `../../AGENTS.md`. People read `../../docs/verse.md`.

The gateway loads this package from `agent.json` and mounts this pack beside the packs the package lists. `apps/vc` mounts this pack alone. Both call `packages/agent-core`. There is one loop.

git is contract version `2`. The package version is `1`. An unknown slug or version is not mounted, and a turn with no pack stops before the model is called. Approve pauses one call, then the same session continues. The model cannot set the approval flag.

## Layout

- `agent.json` is the package manifest: slug, version, description, instructions, skills, context, model, and pack allowlist.
- `src/index.ts` is `gitPack()`. The host passes it to `mountPacks`.
- `src/dispatch.ts` parses a tool call and runs `bot/lib`. `personApproved` comes from the host, after Approve.
- `bot/lib/` is git policy: path checks, GitHub URL checks, and which operations need a person.
- `bot/instructions.md` and `bot/skills/` are the git rules. Keep them short. The gateway passes the Verse sentence to `loadSystemPrompt`. Do not paste that sentence into `bot/instructions.md`.
- `scripts/policy-check.ts` calls this dispatch. It does not call a model.
- Evals live in `evals/` and run through `packages/evals` on this loop. Do not add an agent SDK eval runner.

## Commands

From the Verse tree:

```bash
pnpm --filter @verse/vc dev
pnpm --filter @verse/git policy-check
pnpm --filter @verse/git check
pnpm verify
pnpm eval
```

`OPENROUTER_API_KEY` and `VC_MODEL` for the git window come from the environment, or from `.env.local` in this package when unset. Copy `.env.example` to `.env.local`. The gateway reads its own `.env.local`.

## Do not

- Grow host TypeScript for formatting, classification, or reply composition. That stays in instructions and skills. Host code owns path checks, GitHub URL checks, and push / pull-request approval.
- Add an agent SDK, or a second model client. The OpenRouter call lives in `packages/providers`.
- Copy this pack into a second git implementation.
- Hoist the linker. The workspace file is `pnpm-workspace.yaml`, and `nodeLinker` stays `isolated`.
