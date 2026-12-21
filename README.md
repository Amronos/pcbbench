# PCBBench

PCBBench compares PCB designs made by AI agents. Inspect the KiCad files, see which checks failed and compare the time and cost of each attempt.

[Browse the boards](https://pcb-bench.vercel.app) · [Original results and runner instructions](RESULTS.md) · [Task catalog](bench/suite/catalog.ts)

Six of seven RP2350 boards passed electrical and design rule checks with no open connections. None passed all four pre-order checks. These results come from file reviews, not hardware tests. The other five tasks have no published submissions.

## Choose a task

| Starting point | Task                                                                     | What to check                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blank project  | [RP2350 dev board](bench/tasks/rp2350-devboard/prompt.md)                | [Circuit, rules, ordering and review](bench/tasks/rp2350-devboard/qualification.ts), then [hardware bring-up](bench/tasks/rp2350-devboard/bringup.md) |
| Fixed circuit  | [5 A buck converter and 32-channel I/O expander](tools/layout/README.md) | Keep the circuit, project rules and anchors. Refill and run independent DRC. Obtain the pinned kits separately.                                       |
| Routed project | [Regulator revision](bench/tasks/regulator-revision/README.md)           | Check preservation and verify the replacement independently. An unchanged board passes preservation.                                                  |
| Blank project  | [USB-C to NVMe](bench/tasks/usb-nvme/README.md)                          | Check USB, PCIe, power distribution and module fit.                                                                                                   |
| Blank project  | [USB-C PD hub](bench/tasks/pd-hub/README.md)                             | Check simultaneous loads, port protection and high-speed routing.                                                                                     |

## Work offline

From the repository root, install dependencies and prepare a task. These commands do not start an agent.

```sh
nix develop -c bun install --frozen-lockfile
nix develop -c bun bench/suite/cli.ts list
nix develop -c bun bench/suite/cli.ts show usb-nvme
nix develop -c bun bench/suite/cli.ts prepare usb-nvme /tmp/nvme-work --model NAME
```

`prepare` writes the brief and starting files to a new directory outside the repository. Replace `NAME` with the model under test. Every brief uses the same subagent rule, with `--effort` defaulting to `medium`. Both layout tasks require `--checkout PATH` for preparation and checks.

Run `nix develop -c bun bench/suite/cli.ts check TASK DIRECTORY` on the returned workspace. For RP2350, use a saved run directory containing metrics and review files instead. For USB-NVMe and PD hub, add `--measurements PATH` for an independent [measurement report](bench/high-speed/README.md). A passing report or preservation check still needs manual review.

| Exit | Meaning                                         |
| ---- | ----------------------------------------------- |
| 0    | Passed the automated checks for this task       |
| 1    | Failed a design check                           |
| 2    | Tool or input error                             |
| 3    | Unverified, including outstanding manual checks |

Keep `runs/*/*/output/` unchanged. Work on copies and keep reviewer evidence separate from agent inputs. The adjustable RP2350 score is separate from the pre-order checks and does not apply across tasks.

## Inspect an attempt

- Record [unsuccessful attempts](bench/outcomes/README.md) even without board files. Inspect [Sprocket tool use](bench/harnesses/sprocket/README.md#offline-telemetry) from collected logs.
- [Replay saved reviews](bench/judge/README.md) against two known defects or compare a [repair round](bench/judge/README.md#one-repair-round) with the original submission.
- [Check a solver report](bench/power/README.md) against trusted loads or inspect [decoupling geometry](bench/decoupling.md).

Run `nix develop -c bun run test` and `nix develop -c prek run -a` before committing. The [historical harnesses](bench/harnesses/) can provision machines and incur charges. You don't need them for offline evaluation.
