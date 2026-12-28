# Claude Code and Codex harness

Runs Claude Code or Codex on its own, with stock KiCad, on any Ubuntu 24.04 or newer x86_64 machine with about 20 GB free. One run per machine at a time.

## Set up

1. Clone the repo and run `bench/harnesses/cli/setup.sh`. It installs KiCad 11.0.0-rc1 with its libraries, Claude Code, Codex, bun and the repo's packages.
2. Sign in with the subscriptions: `claude auth login` and `codex login --device-auth`.

## Run

On the run machine, from the repo, in `tmux`:

```shell
bun bench/harnesses/cli/run.ts <run-id> <model>
```

The model decides the CLI: Claude models run in Claude Code (`claude -p`), GPT models in Codex (`codex exec`). Both run with full access, and subagents default to the run's model and effort. The account's own connectors and computer use are off.

The work happens in an empty `~/project`, and the results go to `~/pcbbench-results/<run-id>/`. Before the next run, restore the home folder to its state after setup, so nothing the last agent left can help the next one.

To check a machine first, use the run id with a `--smoke` suffix and add `bench/harnesses/sprocket/smoke.md`.
