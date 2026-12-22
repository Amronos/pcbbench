# Sprocket harness

Runs on any Ubuntu 24.04 or newer x86_64 machine with about 20 GB free, one run per machine.

## Set up

1. Clone the repo and run `bench/harnesses/sprocket/setup.sh`. It installs Sprocket, Claude Code (Sprocket runs Claude models through it), bun and the repo's packages.
2. Run `sprocket login --credential-store file` and approve the device code within about 5 minutes.
3. In the web UI, install KiCad from Settings → Integrations. In Settings → Providers, sign in to Claude Code with the Claude Max account and to ChatGPT with the ChatGPT Pro account, so runs use the subscriptions. On a remote machine, run `SPROCKET_PORT=27731 sprocket serve` there, open `http://127.0.0.1:27731` through `ssh -L 27731:127.0.0.1:27731 <user@host>` and sign in. Stop the server afterwards.

A login is one refresh-token chain, and each refresh retires the old token within 30 seconds. So each machine needs its own login, and a copied credential works on only one of them.

## Run

From the repo, in `tmux`:

```shell
bun bench/harnesses/sprocket/run.ts <run-id> <model>
```

The work happens in an empty `~/pcbbench-run`, and the results go to `~/pcbbench-results/<run-id>/`. Token usage comes from the thread in the web UI.

To check a machine first, run `bun bench/harnesses/sprocket/run.ts <run-id>--smoke <model> bench/harnesses/sprocket/smoke.md`, then empty `~/pcbbench-run`.
