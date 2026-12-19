---

name: install-tools
description: Use when git or the GitHub CLI is missing, a command was not found, or the user agrees to install Git or gh.
---

# Install tools

1. Call `install` `status` when `connection` reports `gitInstalled` or `ghInstalled` as false, or when git or gh was not found.
2. If `missing` is empty, continue the version-control steps.
3. If a tool is missing, stop and ask the user whether to install it. Name Git or the GitHub CLI. Do not install before they agree.
4. After they agree, call `install` `install` with `tool` set to `git` or `gh`. It waits for Approve. Install only those two tools.
5. If `install` returns `failed`, repeat its `detail` and stop.
6. Signing in is separate. Tell them to run `gh auth login` outside this chat. Do not ask for a token.
