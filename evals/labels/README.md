# Judge labels

Human labels live here as `<case-id>.<judge-id>.json`:

```json
{ "verdict": "pass" }
```

Until a label exists, `pnpm eval` reports the judge and uses code graders as the hard gate. After a label exists, a judge verdict that disagrees with the label fails the case.
