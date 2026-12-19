# Method

Verse uses a spec-anchored loop. The spec decides what. Tests and evals decide whether the change held.

1. Spec: what and why, acceptance tables, out of scope. Keep the spec after the change.
2. Acceptance data and failing checks. Host contracts live as data. Agent behavior lives as eval cases.
3. Implement.
4. `pnpm verify` is the deterministic gate. `pnpm eval` runs the git agent and the judge only when a key is present.

Deterministic host code stays under binary tests: approval, path checks, pack mounting, and the loop with a fake model. Agent turns stay under evals. Grade outcomes, not a rigid tool order. Add a new eval case when a real trial fails.

Do not add an agent SDK. The judge uses `packages/providers`.
