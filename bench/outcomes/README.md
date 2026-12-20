# Recording unsuccessful attempts

Append a record to `unsuccessful.json` only for an observed `timeout`, `crash` or
`incomplete` attempt. Do not add it to `RUNS`. No output directory or renders are
needed. Example (not a recorded attempt):

```json
{
	"task": "rp2350-devboard",
	"harness": "backplane",
	"model": "opus-5.5",
	"machine": "linux",
	"effort": "medium",
	"attempt": 2,
	"outcome": "timeout",
	"costUsd": null,
	"minutes": null
}
```

Use `null` for unknown AI spend, including partial billing data. Use `0` only
when the attempt was free. Attempt numbers follow `runs.ts`; gaps do not imply
failures. Published boards get their outcomes from the pre-order screen, including
blocked and unknown results. Each attempt can appear only once.
