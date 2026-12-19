---

name: hub-add
description: Use when the user asks to add a skill, connector, or agent to the Verse hub.
---

# Hub add

1. Ask only for the missing fields. A skill needs name, description, and body. A connector needs slug, transport, and either a command or an http URL. An agent needs slug. Instructions are required unless `template` names a catalog template that already supplies them.
2. Never ask for a secret value. A connector may name environment variables. The person sets those outside this chat.
3. Call `hub` with `add_skill`, `add_connector`, or `add_agent`. The call waits for Approve.
4. After it returns `added`, say what was written. A new shared skill still needs enable on Hub unless the person already asked to use it. A new connector stays disconnected until the person connects it on Hub.
5. Do not drop files by hand unless the person asks for that path.
