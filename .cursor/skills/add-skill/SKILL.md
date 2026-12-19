---

name: add-skill
description: Add a local Verse skill folder with SKILL.md. Use when asked to add a skill the hub can discover.
disable-model-invocation: true
---

# Add a Verse skill

The default add path is Hub or chat. Drop a folder by hand only when the person asks for that path.

1. Create `skills/<name>/SKILL.md` for a shared skill, or `agents/<slug>/bot/skills/<name>/SKILL.md` for an agent-local skill.
2. `SKILL.md` starts with YAML `name` and `description`. `name` matches the folder. Description says what the skill does and when to use it.
3. Keep the body short. A skill adds no machine power and cannot set the approval flag.
4. Shared skills start off until a person enables them on Hub. Agent-local skills are listed on that agent's `agent.json`.
5. Do not put a key or a secret in the skill.
6. Run `pnpm check` and `pnpm test`.
