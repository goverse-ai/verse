# Verse

Verse is a local automation host. Product detail is in [docs/verse.md](docs/verse.md). Coding agents follow [AGENTS.md](AGENTS.md).

## Setup

Use Node 22.12 or later and pnpm 12. If the local `pnpm` shim still looks for an older Corepack layout, run `npx pnpm@12.30.1`.

```bash
pnpm install
```

Copy `apps/gateway/.env.example` to `apps/gateway/.env.local` and set `OPENROUTER_API_KEY`. The git window reads `agents/git/.env.local`. Keys stay out of the repo, every renderer, and command arguments.

## Commands

```bash
pnpm dev
pnpm --filter @verse/vc dev
pnpm lint
pnpm format
pnpm check
pnpm test
pnpm policy-check
pnpm pack-check
pnpm verify
pnpm eval
```

`pnpm dev` starts the gateway, the desktop, and the web. `pnpm check` typechecks. `pnpm verify` runs lint, typecheck, tests, git policy, and pack checks. None of those checks call a model. `pnpm eval` calls a model.
