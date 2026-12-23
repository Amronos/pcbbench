# Backplane harness

Runs on any Ubuntu 24.04 or newer x86_64 machine with about 20 GB free, one run per machine.

## Set up

Clone the repo and run `bench/harnesses/backplane/setup.sh`. It installs the Backplane hub, Backplane's KiCad build, Claude Code, Codex, bun and the repo's packages.

Claude models run on a Claude Max subscription and GPT models on a ChatGPT Pro subscription:

- Claude: run `claude setup-token` on any machine once and keep the token. The driver reads it from `CLAUDE_CODE_OAUTH_TOKEN`.
- Codex: run `codex login --device-auth` on each run machine.

Parallel runs share the account's rate limits.

## Run

On the run machine, from the repo, in `tmux`:

```shell
CLAUDE_CODE_OAUTH_TOKEN=<token> bun bench/harnesses/backplane/run.ts --run-id <run-id> --model <model>
```

GPT runs don't need the token. The driver answers every question with "decide yourself", accepts every approval, and stops when all threads have been idle for 3 minutes or the run reaches `WALL_CLOCK_LIMIT_HOURS`. The work happens in `~/pcbbench-run`, and the logs go to `~/pcbbench-results/<run-id>/`.

To check a machine first, use the run id with a `--smoke` suffix and add `--prompt bench/harnesses/sprocket/smoke.md`.

## What the driver changes in Backplane

- Wrappers for `claude` and `codex` force the run's model and effort on every call, including subthreads, titles and summaries. Backplane's own model setting stays at the CLI default.
- Codex native subagents are off, as Backplane does for Claude's.

`TurnUsage` in `events.jsonl` names the model Backplane asked for, not the one the wrapper ran. The CLI session logs show the real model.
