---

name: hub-add
description: Use when the user asks to add a skill, connector, agent, or remote agent to the Verse hub.
---

# Hub add

1. Ask only for the missing fields. A skill needs name, description, and body. A connector needs slug, transport, and either a command or an http URL. An agent needs slug. Instructions are required unless `template` names a catalog template that already supplies them. A remote agent needs slug and an Agent Card URL.
2. Never ask for a secret value. A connector or remote agent may name environment variables. The person sets those outside this chat.
3. Call `hub` with `add_skill`, `add_connector`, `add_agent`, or `add_remote`. The call waits for Approve.
4. After it returns `added`, say what was written. A new shared skill still needs enable on Hub unless the person already asked to use it. A new connector or remote agent stays disconnected until the person connects it on Hub. A new agent still needs Use on Hub.
5. Do not drop files by hand unless the person asks for that path.
