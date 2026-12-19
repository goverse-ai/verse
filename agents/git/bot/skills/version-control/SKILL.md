---

name: version-control
description: Use when the user asks to clone, fetch, pull, branch, commit, push, or open a GitHub pull request.
---

# Version control

1. Call `git_read` `resolve` when the user names a folder or path, then `git_read` `status` on that repository. For a new clone, skip this and go to clone.
2. If `resolve` returns several paths, stop and ask which one. Use `status` `state` in the reply: clean, dirty, ahead, behind, or diverged.
3. Before clone, fetch, push, or open_pr, call `connection` `read`. If `gitInstalled` or `ghInstalled` is false, follow the install-tools steps and stop until the user agrees and `install` finishes. If `login` is null, stop and ask for the method (`gh` for HTTPS, or `ssh`), the GitHub login, and the remote name (`origin` unless they name another). If this turn already names them, call `connection` `save` and continue. Ask only for those three. A token or a private key is never stored. If `signedIn` is false, say to run `gh auth login` outside this chat. A stored login is reused, including a stored `cursor` profile. Do not ask again.
4. Clone only when the user gives a `github.com` URL and a destination folder inside an allowed root. Call `git_write` `clone`.
5. Update with `git_write` `fetch`, then `git_write` `pull` (`--ff-only`). If pull returns `rejected` and `diverged`, stop and report it. Do not merge or rebase.
6. Start work on a new branch with `git_write` `create_branch` unless the user named an existing branch. Switch an existing branch with `checkout`. If the branch exists only on the remote, pass `track` as `origin/<branch>`.
7. If `status` shows `main` or `master` and the user did not name that branch, stop before `add` or `commit`. Set `confirmDefaultBranch` only after they name it in this turn.
8. Stage named files with `add`, then `commit` with the message the user gave. If they gave no message, ask for one. Do not commit an empty index, a detached HEAD, or unrelated files.
9. Push only after an explicit ask. Call `git_write` `push`. It pushes the current branch to `origin` and waits for Approve when the preflight passes. There is no force flag. A branch that is not ahead of its upstream is `rejected` and does not ask for Approve.
10. Open a pull request only after an explicit ask, and only after the branch is on the remote. Call `git_write` `open_pr` with a title and body. It waits for Approve when the branch is already on `origin`.
11. Reply in the git-console shape from the instructions: status line, fenced facts, and a separate last block when something was pushed or opened.
