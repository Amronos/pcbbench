# Backplane harness

Runs on any Ubuntu 24.04 or newer x86_64 machine with about 20 GB free, one run per machine.

## Set up

Clone the repo and run `bench/harnesses/backplane/setup.sh`. It installs the Backplane hub, Backplane's KiCad build, Claude Code, Codex, bun and the repo's packages. Nothing needs a login, because the driver brings the run's API key.

## Run

Create the run's key where you're signed in to Vercel, then copy it to the run machine:

```shell
bun bench/gateway.ts create <run-id>
jq -j .secret bench/.state/<run-id>.key.json | ssh <user@host> 'umask 077; cat > ~/.pcbbench-key'
```

On the run machine, from the repo, in `tmux`:

```shell
bun bench/harnesses/backplane/run.ts --run-id <run-id> --model <model> --key-file ~/.pcbbench-key
```

The driver deletes the key file once it has read it. It answers every question with "decide yourself", accepts every approval, and stops when all threads have been idle for 3 minutes or the run reaches `WALL_CLOCK_LIMIT_HOURS`. The work happens in `~/pcbbench-run`, and the logs go to `~/pcbbench-results/<run-id>/`.

To check a machine first, use the run id with a `--smoke` suffix and add `--prompt bench/harnesses/sprocket/smoke.md`. Revoke the key afterwards with `bun bench/gateway.ts revoke <run-id>--smoke`.

## What the driver changes in Backplane

- Wrappers for `claude` and `codex` force the run's model and effort on every call, including subthreads, titles and summaries. Backplane's own model setting stays at the CLI default, since Backplane rejects gateway model names.
- Claude runs with 1M context and a 128k output cap, and Codex gets the bundled metadata of the run's model. Without these, both CLIs treat gateway names as unknown models with generic limits.
- Codex native subagents are off, as Backplane does for Claude's.

`TurnUsage` in `events.jsonl` names the model Backplane asked for, not the one the wrapper ran. The CLI session logs show the real model.
