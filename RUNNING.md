# Running PCBBench

Results are on [the website](https://pcb-bench.vercel.app). Agents run on a Claude Max and a ChatGPT Pro subscription. `collect.ts` prices each run's token usage at API list prices, from `LIST_PRICES` in [bench/runs.ts](bench/runs.ts).

1. Register the attempt in `RUNS` in [bench/runs.ts](bench/runs.ts).
2. Set up a machine and start the run as in the harness's README: [Backplane](bench/harnesses/backplane/README.md), [Codex desktop](bench/harnesses/codex-desktop/README.md) or [Sprocket](bench/harnesses/sprocket/README.md).
3. From `bench/`, collect the run, then set `board`, `bom`, `placement` and `fabZip` in `runs/<run-id>/info.json`. For Sprocket runs, copy the token usage and cost from the thread in the web UI into `metrics.json`.

   ```shell
   bun collect.ts <run-id> [user@host]
   ```

4. Save the PCBWay quote as `runs/<run-id>/pcbway-quote.json`, then price and check the board. `inspect.ts` needs the `kicad-cli` of the run's KiCad version. It runs DRC with the board's minimums raised to PCBWay's and writes the renders and layer images. `check.ts` needs `DIGIKEY_CLIENT_ID` and `DIGIKEY_CLIENT_SECRET`.

   ```shell
   bun price.ts <run-id>
   bun inspect.ts <run-id> <path to kicad-cli>
   bun check.ts <run-id>
   ```

5. Check every connector in the renders and add the run to [connector-review.ts](bench/tasks/rp2350-devboard/connector-review.ts).

## Recordings

The Backplane and Sprocket drivers record how the agent builds the design. `collect.ts` writes it to `runs/<run-id>/recording/`:

- `recording.bundle`: a git bundle of snapshots. Branch `disk` snapshots the work folder every 3 seconds when it changed. Branch `live` snapshots every board and root schematic open in a KiCad IPC server every 15 seconds, saved or not. Backplane's headless KiCad serves boards only, so its schematics are in `disk` alone. Each commit message is its time. Clone it with `git clone -b disk recording.bundle`.
- `transcript.jsonl`: prompts, replies and tool calls from all threads in Backplane (Claude Code or Codex) and Sprocket runs. The recorder clips fields at 32,000 characters.
- `snapshots.jsonl`: each commit with its files and the id of the last tool call that started before it.
