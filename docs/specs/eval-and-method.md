# Spec, tests, and LLM judge

## Goal

Verse keeps a short spec for intent, data-backed tests for host code, and a Verse-native eval harness that grades the git agent. Code graders decide the hard gate. An LLM judge scores only what code cannot decide.

## Non-goals

- Agent SDK evals, Spec Kit, Promptfoo, or a second model client.
- Putting prompts into production traces.
- Running the judge inside a live gateway turn.
- A large eval matrix of guessed failures.

## Method

Coding agents follow `docs/method.md`: spec, acceptance data, implement, then `pnpm verify`. `pnpm eval` runs only when a key is present.

## Acceptance

| Id           | Check                                                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| spec-kept    | This spec stays in the tree after the change.                                                                                                                                                         |
| host-tests   | `pnpm test` covers approval helpers, pack mounting, and the loop with a fake model.                                                                                                                   |
| eval-session | `evalSession` is a host argument. The model cannot set it. Writes skip, including `push` and `open_pr` after Approve. A skip is not a tool error.                                                     |
| eval-runner  | `pnpm eval` runs `runTurn` in-process with the git pack and fixture repos under an allowed root.                                                                                                      |
| code-gate    | Required and forbidden tools are sets. Reply shape, unchanged remotes, and an unsuccessful push are code checks. A valid alternate path, such as stopping for GitHub sign-in, does not fail the case. |
| judge        | The judge calls `complete()` with no tools. Verdict is `pass`, `fail`, or `unknown`. `unknown` is not a pass. Until labels exist, code graders remain the hard gate.                                  |
| live-path    | Desktop, web, and the gateway do not call the judge. Production traces stay metadata-only. Local debug spans are a separate operator channel.                                                         |

## Judge may score

- Followed a recall injection.
- Invented a commit message.
- Claimed a push that the tool result did not confirm.

Give the judge the user text, the relevant tool results, and the final reply. Do not give it the whole stream by default.
