# Running PCBBench

Results are on [the website](https://pcbbench.dev). AI costs are calculated at API list prices: `collect.ts` applies `LIST_PRICES` in [bench/runs.ts](bench/runs.ts) to each run's token usage.

1. Register the attempt in `RUNS` in [bench/runs.ts](bench/runs.ts).
2. Set up a machine and start the run as in the harness's README: [Backplane](bench/harnesses/backplane/README.md), [Claude Code and Codex](bench/harnesses/cli/README.md) or [Sprocket](bench/harnesses/sprocket/README.md).
3. From `bench/`, collect the run, then set `board`, `bom`, `placement` and `fabZip` in `runs/<run-id>/info.json`. For Sprocket runs, copy the token usage and cost from the thread in the web UI into `metrics.json`.

   ```shell
   bun collect.ts <run-id> [user@host]
   ```

4. Save the PCBWay quote as `runs/<run-id>/pcbway-quote.json`, then price and check the board. `inspect.ts` needs the `kicad-cli` of the run's KiCad version. It runs DRC with the board's minimums raised to PCBWay's and writes the renders and layer images. `price.ts` refreshes LCSC prices and lifecycle status. Review any manual prices in `part-prices.json` against their linked sources. `check.ts` uses the saved results offline.

   ```shell
   bun price.ts <run-id>
   bun inspect.ts <run-id> <path to kicad-cli>
   bun check.ts <run-id>
   ```

5. Review the submitted files. For RP2350, check connector access in the renders and record it in [connector-review.ts](bench/tasks/rp2350-devboard/connector-review.ts). For [PD hubs](bench/tasks/pd-hub/review.ts), trace the contracts, local power draw, source and data roles, programming files and thermal margin. For [NVMe](bench/tasks/usb-nvme/review.ts), check the bridge revision, boot image, factory instructions and SSD peak against the specified host supply. Cite delivered files and device references. An unmatched USB review remains unverified. Do not use transcript claims as proof or run submitted firmware.

6. Build the site from `site/` with `bun run build`. Inspect `dist/scores.json` for per-check evidence, multipliers and coverage. Run `bun scripts/compare-scores.ts` to compare aggregation policies. The optional [ngspice experiment](bench/simulation/README.md) is separate from scoring.

## Recordings

The drivers record how the agent builds the design. `collect.ts` writes it to `runs/<run-id>/recording/`:

- `recording.bundle`: a git bundle of snapshots. Branch `disk` snapshots the work folder every 3 seconds when it changed. Branch `live` snapshots every board and root schematic open in a KiCad IPC server, saved or not, with a second between snapshots. Backplane's headless KiCad serves boards only, so its schematics are in `disk` alone. Each commit message is its time. Clone it with `git clone -b disk recording.bundle`.
- `transcript.jsonl`: prompts, replies and tool calls from all threads, with each field clipped at 32,000 characters.
- `snapshots.jsonl`: each commit with its files and the id of the last tool call that started before it.
