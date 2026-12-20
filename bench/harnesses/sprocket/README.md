# Sprocket harness

The runs used Sprocket 0.5.1 and the KiCad connector v0.2.0 (KiCad 10.99.0-6344) on Ubuntu 24.04. The boxes started from the judge image in [../../judge/README.md](../../judge/README.md), with its extra KiCad versions deleted (`sudo rm -rf /opt/kicad-versions`) and Sprocket updated (`sudo npm i -g usesprocket@0.5.1`). Every box needs its own sign-in. To build a clean image instead, see "Rebuilding the AMI" below.

## Run

Launch a c7i.2xlarge from the AMI, copy the latest `bench/runs.ts`, `bench/tasks/` and this folder to `~/pcbbench/bench/`, and run `bun add effect@4.1.2 @effect/platform-bun@4.1.2` there. Then run the driver inside `tmux` so it survives SSH drops:

```shell
cd ~/pcbbench/bench/harnesses/sprocket
~/.bun/bin/bun run.ts rp2350-devboard/sprocket--opus-5.5 opus-5.5
```

The driver renders the run's `bench/tasks/<task>/prompt.md`, runs `sprocket run` in the empty `~/pcbbench-run` with the `WALL_CLOCK_LIMIT_HOURS` timeout from `runs.ts`, and writes `~/pcbbench-results/<run-id>/`:

- `result.json`: thread id, Sprocket run id, model, timestamps and exit code. The ids are saved as soon as the run starts.
- `stdout.md`: the agent's final reply.
- `stderr.log`: the thread and run header, and tool-call names.
- `prompt.md`: the prompt as sent.

Token usage comes from the thread in the Sprocket web UI.

To check a fresh box first, run `bun run.ts smoke--<model> <model> smoke.md`, then empty `~/pcbbench-run`.

## Offline telemetry

From the repo root, run `nix develop -c bun bench/harnesses/sprocket/telemetry.ts bench/.state/logs/<run-id>` after collection. It reads the thread and run named in `sprocket/result.json`. Pass a single transcript directory containing `parts/*.jsonl` instead to summarize all turns in that thread. Neither mode includes separate subagent threads. The JSON omits command text and outputs.

- Each observed tool invocation counts once. `exec_cmd` success requires exit zero, including exits recovered from `poll_cmd`. Other tools report call completion, not task success. Missing outcomes are unknown. Check `skippedLines` and `untimedCalls` for incomplete data.
- Routing counts cover simple direct commands only. Board arguments, probes such as `--help`, and possible custom scripts named like `router.py` are separate evidence. Shell chains and wrappers can be missed. Neither a script name nor exit zero proves who routed the delivered board.
- `elapsedMs` is driver wall time. `activeMinutes` is copied only when recorded. `traceSpanMs` spans observed events. `toolInFlightMs` merges overlapping start/end intervals. `pollInFlightMs` is the polling subset, not total waiting time. Gaps cannot establish model thinking time.

## Login

Each login is one WorkOS refresh-token chain. Every refresh replaces the token, and the old one stops working 30 s later. So one login can serve only one box, and an AMI or a copied credential works for at most one box.

Before a run, start `sprocket login --credential-store file` on every box at the same time, and have the account owner approve all the device codes in one sitting. Each code expires in about 5 minutes. If a box is still signed out when the driver starts, the driver runs that login itself.

## Rebuilding the AMI

1. Run `setup.sh` as `ubuntu` on a fresh Ubuntu 24.04 x86_64 box (100 GB gp3; KiCad needs about 10 GB).
2. `sprocket login --credential-store file` and approve the device code. The code expires in about 5 minutes.
3. Install KiCad from Settings → Connectors in the web UI. The install API needs a browser session, which the CLI login does not give. Start `SPROCKET_PORT=27731 sprocket serve` and tunnel `27731:127.0.0.1:27731`. If the owner's browser can't reach the tunnel, sign in from the app page:
   1. `POST /api/auth/desktop-login/start {"flow":"signIn"}`.
   2. Have the owner open the returned `authorizationUrl` and send back the failed `127.0.0.1:27731/.../callback?code=...` URL.
   3. Fetch that URL from the app page, then `POST /api/auth/desktop-login/result {"loginId": ...}`.

   Stay on the app page until this finishes. Leaving it cancels the pending sign-in.

4. Stop the server and run `sprocket logout`. Then `rm ~/.sprocket/installation.json` and `sudo truncate -s 0 /etc/machine-id` so each box gets its own Sprocket installation and machine id. Image the box.
