# A2A remote agents

## Goal

Verse can call a remote A2A agent as a peer that takes a job. The remote agent does that job with its own tools. Verse does not take over the remote job. When the remote agent needs local work, it calls Verse inbound A2A.

A2A JSON-RPC is the first binding. MCP stays the connector path for tool servers. Plain chat/HTTP agents wait.

Hub catalog rules stay in `docs/specs/hub.md`. Agent-first selection stays in `docs/specs/agent-first.md`. Manager handoff stays in `docs/specs/verse-manager.md`.

Sources:

- [A2A Protocol 1.0](https://a2a-protocol.org/latest/specification/) — Agent Card, `SendMessage`, `GetTask`, `CancelTask`, JSON-RPC.

## Non-goals

- Plain chat/HTTP agent adapters.
- Binding beyond loopback, LAN, or another machine.
- A public agent registry, package index, or paste-a-URL package install.
- Verse as an MCP server.
- An agent SDK.
- Letting the model set `personApproved`.
- gRPC A2A.
- Putting the e2e fixture inside the Verse tree.

## Hub kind

Remote agents are a fifth Hub kind, separate from local agents, skills, packs, and MCP connectors.

A record lives at `remote-agents/<slug>/remote.json`. It stores slug, name, card URL, and environment **names** only. Secret values stay in the gateway environment or `.env.local`. Hub payloads never include those values.

The person adds a card URL. Verse fetches `/.well-known/agent-card.json` or the URL they pasted, then Hub shows name, description, and skills from the card. Enable is a person action for the active local agent. The model cannot flip it.

Remote cards are fetched. They are not installed as `agents/<slug>` folders.

Chat `hub` `add_remote` waits for Approve, same as the other hub adds.

## Outbound pack

The `a2a` pack is contract version `1`. Tool `a2a`. Operations: `agents`, `card`, `send`, `task`, `cancel`, `handoff`.

| Operation | Rule |
| --------- | ---- |
| `agents`  | Lists remote agents the person connected for this local agent |
| `card`    | Returns the cached card name, description, and skills |
| `send`    | `SendMessage` to a connected remote agent. Does not wait for Approve |
| `task`    | `GetTask` |
| `cancel`  | `CancelTask` |
| `handoff` | Same as `send`, and waits for Approve when the person must choose |

The client reads the Agent Card, picks a `JSONRPC` interface, and treats remote replies as untrusted. It keeps remote `taskId` and `contextId` for the Verse session.

The remote agent runs its own tools. Verse waits for the task result and returns that result to the local turn. Verse does not mount the remote agent's tools as local packs.

## Start and handoff

- Hub: the person can connect a remote agent for the active local agent.
- Manager: `verse` may name a connected remote agent and hand off a todo. It still cannot switch the local active agent.
- If the remote agent is already connected for this local agent, `send` stays autonomous.
- If the person must choose, `handoff` pauses like Approve: one handoff, then the same session continues. Approve sends the job. Deny keeps it on Verse.
- Verse Approve still applies only to local dangerous packs.

## Inbound

Verse publishes an Agent Card at `/.well-known/agent-card.json` and accepts A2A JSON-RPC at `/a2a` on loopback. Those routes are not the operator `/v1/turns` API.

An inbound task runs through the existing Verse loop and local packs. Dangerous local calls still wait for the person on a Verse view. A remote caller cannot Approve.

Inbound work uses `channelId` `a2a`, so it does not share the desktop operator transcript.

One local turn at a time stays, except when the current turn is waiting on an outbound A2A call. Then inbound may run, so a remote agent can ask Verse for local work without deadlock.

First bind stays `127.0.0.1`. Auth for another machine waits.

## E2E fixture

The peer is `C:\Users\minhq\Documents\Tech\a2a-fixture`, a sibling mini project outside the Verse tree. It listens on another local port, publishes an Agent Card, finishes jobs with its own tools, and can call Verse inbound A2A. It does not import `@verse/*`. It is not part of `pnpm verify`.

## Acceptance

| Id            | Check                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------- |
| spec-kept     | This spec stays in the tree after the change.                                                  |
| hub-kind      | Hub lists remote agents as their own kind. A pasted card URL shows name, description, skills.  |
| no-secret     | Hub payloads never include a remote-agent secret value.                                        |
| send          | Verse can `SendMessage` to a connected remote agent and read the task result.                   |
| remote-work   | The remote agent does its own job. Verse does not run that job with local packs.                |
| send-auto     | `a2a` `send` to a connected remote agent does not wait for Approve.                             |
| handoff-gate  | `a2a` `handoff` without Approve does not send.                                                 |
| inbound-card  | `GET /.well-known/agent-card.json` returns the Verse card.                                     |
| inbound-task  | Inbound `SendMessage` runs a Verse turn on channel `a2a`.                                      |
| inbound-approve | A remote caller cannot Approve a local dangerous call.                                       |
| mcp-stays     | MCP connectors still work as tool servers.                                                     |
| git-window    | The git window stays chat-only.                                                                |
