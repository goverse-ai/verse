---

name: add-connector
description: Add a local Verse MCP connector folder with connector.json. Use when asked to add a connector the hub can discover.
disable-model-invocation: true
---

# Add a Verse connector

The default add path is Hub or chat. Drop a folder by hand only when the person asks for that path.

1. Create `connectors/<slug>/connector.json`. The slug matches the folder.
2. `version` is `1`. `transport` is `stdio` or `http`. A stdio connector names `command` and `args`. An HTTP connector names an `http` or `https` `url`.
3. `env` lists environment **names** only. `headerEnv` maps a header to an environment name. Never write a secret value into the file, the repo, or a command argument.
4. The connector starts disconnected until a person connects it on Hub. A tool that is not read-only waits for Approve.
5. Do not add an agent SDK. The `mcp` pack is contract version `1`.
6. Run `pnpm check` and `pnpm test`.
