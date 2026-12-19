# observe

This package writes structured logs, local debug spans, redaction, and the metric snapshot. It does not call a model. Keys and auth headers never enter a log, span, or metric payload.

```bash
pnpm --filter @verse/observe check
pnpm test -- packages/observe/src/redact.test.ts
```
