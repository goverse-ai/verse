# ui

`@verse/ui` is the shared window for desktop, web, and the git window. It talks to the gateway client in `@verse/shared`. It does not call the model and it never receives an API key. Web and desktop are a local desktop with icons and windows, including Terminal and Chat. Focus uses one mark: a field border, a composer frame, or a window title bar. The git window keeps the terminal header and tabs. Its conversation is a prompt and transcript. Desktop and web also show Hub and Observe. Observe is the local trace inspector. The git window stays chat-only. Hub lists agents, skills, packs, connectors, and remote agents first. Add agent, Add skill, Add connector, and Add remote agent open a dialog. Agent create starts from a template. The person picks an agent, then a subset of the tools that agent exposes. The card shows that agent's description, model, packs, skills, connectors, session, memory, observe, and todos. It never shows a secret value.

```bash
pnpm --filter @verse/ui check
```
