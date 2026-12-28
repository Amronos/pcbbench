# Claude Code and Codex harness

Use a dedicated x86_64 machine with Ubuntu 24.04 or newer and about 20 GB free. Both CLIs run with full access. The Codex harness replaces `~/.codex/config.toml`.

## Set up

1. Clone the repo and run `bench/harnesses/cli/setup.sh`. It installs stock KiCad 11.0.0-rc1 and its libraries, Claude Code, Codex, Bun and the repo's packages.
2. Sign in with `claude auth login` and `codex login --device-auth`.
3. Save a snapshot of the home directory. Restore it between runs so the next agent starts with an empty `~/project` and no session history.

## Run

Run one benchmark at a time from the repo root in `tmux`. Use a run ID and model from [`runs.ts`](../../runs.ts):

```shell
bun bench/harnesses/cli/run.ts <run-id> <model>
```

Claude models use `claude -p`. GPT models use `codex exec`. Subagents default to the run's model and effort. Account connectors and computer use are off.

For a smoke test, append `--smoke` to the run ID and pass the smoke prompt as the third argument:

```shell
bun bench/harnesses/cli/run.ts rp2350-devboard/codex--gpt-6.3-astra--smoke gpt-6.3-astra bench/harnesses/sprocket/smoke.md
```

Collect `~/project` and `~/pcbbench-results/<run-id>/` before restoring the snapshot.
