# Observe and host layers

## Goal

Verse stays a local automation host with one loop. This change gives that host readable traces, structured logs, metrics, health, and an Observe screen. Production traces stay metadata-only. Local debug spans are operator-only on this machine.

Observe is the local trace inspector. A person finds a turn by the user prompt, reads the span tree as a waterfall, and inspects each step as messages, tools, and results. Raw JSON stays available as a hint.

## Non-goals

- An agent SDK, Mastra, LangChain, CrewAI, OpenClaw, a second model client, or a workflow engine.
- Hosted tracing, OTLP export, Postgres, or a Prometheus stack.
- Putting prompts, tool args, or tool results into the production `TraceRecord`.
- Putting an API key in a log, span, renderer, or command argument.
- Building `apps/observe` in this pass. The shared Observe screen is the first monitor surface.
- Live span streaming, nesting tools under the requesting model span, or opening a chat turn in Observe.
- Cost estimates, metrics over time, log full-text search, or JSON export.

## Layers

- `apps/gateway` composes the host: key, sessions, packs, HTTP, and observe routes.
- `packages/agent-core` runs a turn. Observe ports are arguments the host may pass.
- `packages/observe` owns the logger, span helpers, redaction, and metric snapshot. It does not call a model.
- `packages/memory` stores sessions, journal, production traces, debug spans, and logs behind `SessionStore`.
- Desktop and web read observe data through `@verse/shared`. They do not call the model.

## Two trace channels

| Channel          | Stored        | Contents                                                                  |
| ---------------- | ------------- | ------------------------------------------------------------------------- |
| Production trace | `TraceRecord` | turn, provider, model or tool name, duration, tokens, status              |
| Local debug span | `SpanRecord`  | turn tree plus clipped, redacted prompt text, tool args, and tool results |

A span tree for one turn is `turn`, then `model`, `tool`, and `approval`. Approval wait is its own span. Tool duration does not include that wait.

Logs are JSON records with `ts`, `level`, `component`, `msg`, and optional `conversationId`, `turnId`, and `spanId`. A failed trace, span, or journal write is logged. The turn still stands.

## Inspector

Observe lists turns by the clipped user prompt, with time, duration, and status. Search matches prompt, tool, or model. An error filter keeps failed turns and denied approvals.

The selected turn draws a waterfall tree. Indent follows `parentSpanId`. Kind labels are Turn, Model, Tool, and Approval. Each row has a duration bar. An error span and a denied approval use the error color. If the turn span is not written yet, Observe synthesizes a root from the child spans.

Selecting a span shows Input and Output as readable steps. A model span shows SYSTEM, then USER, ASSISTANT, and TOOL messages, then the tool names offered to the model. A tool span shows labeled args and a result summary. Approval output is Approve or Deny. Raw JSON stays in a collapsed hint. If debug text is clipped or is not JSON, Observe shows the raw text.

A log for the selected turn can select the related span. Health and metrics stay on a collapsed strip. The git window stays chat-only.

## Acceptance

| Id               | Check                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| spec-kept        | This spec stays in the tree after the change.                                                                |
| production-trace | A production `TraceRecord` still stores no prompt, tool args, tool result, or API key.                       |
| debug-span       | A local debug span may store clipped, redacted prompt text and tool I/O. Keys and auth headers are redacted. |
| span-tree        | One turn writes a parent `turn` span and child `model`, `tool`, and `approval` spans.                        |
| readers          | `SessionStore` can list traces, spans, logs, and journal rows, and can return a metric snapshot.             |
| memory-keep      | The memory store keeps traces, spans, logs, and journal rows for the current process.                        |
| health           | `GET /v1/health` reports process, store, key present as a boolean, agent, and packs.                         |
| observe-ui       | Desktop and web show Observe through `@verse/ui`. The git window stays chat-only.                            |
| turn-label       | A finished turn appears as the user prompt, not only a `ses_` id.                                            |
| waterfall        | The selected turn shows Turn, then Model, Tool, and Approval children, with duration bars.                   |
| readable-io      | A model span shows SYSTEM and conversation roles. A tool span shows labeled args and a result summary.       |
| json-hint        | Raw JSON for a span stays available as a collapsed hint.                                                     |
| error-deny       | An error span and a denied approval are visible without reading status text.                                 |
| log-jump         | A log for the selected turn can select the related span.                                                     |
| path-roots       | Machine packs do not import `@verse/git` for allowed roots.                                                  |
| no-key           | Observe payloads, logs, and UI never include `OPENROUTER_API_KEY` or `OPENAI_API_KEY`.                       |
