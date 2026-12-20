# PCBBench

PCBBench compares PCB designs made by AI agents. Inspect the actual KiCad files, see which checks failed and compare the time and cost of each attempt.

[Browse the boards](https://pcb-bench.vercel.app) · [Original results and runner instructions](RESULTS.md) · [Task catalog](bench/suite/catalog.ts)

**Published evidence:** Seven RP2350 submissions. Six passed the ERC, DRC and connectivity screen. None passed all four pre-order screens. That is a review result, not a measured hardware failure rate. The other five tasks have no published submissions.

## Choose a task

| Starting point | Task                                                                     | What to check                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blank project  | [RP2350 dev board](bench/tasks/rp2350-devboard/prompt.md)                | [Circuit, rules, ordering and review](bench/tasks/rp2350-devboard/qualification.ts), then [hardware bring-up](bench/tasks/rp2350-devboard/bringup.md) |
| Fixed circuit  | [5 A buck converter and 32-channel I/O expander](tools/layout/README.md) | Keep the circuit, project rules and anchors. Refill and run independent DRC. Obtain the pinned kits separately.                                       |
| Routed project | [Regulator revision](bench/tasks/regulator-revision/README.md)           | Check preservation and verify the replacement independently. An unchanged board passes preservation.                                                  |
| Blank project  | [USB-C to NVMe](bench/tasks/usb-nvme/README.md)                          | Check USB, PCIe, power distribution and module fit.                                                                                                   |
| Blank project  | [USB-C PD hub](bench/tasks/pd-hub/README.md)                             | Check simultaneous loads, port protection and high-speed routing.                                                                                     |

## Work offline

From the repository root, install dependencies once and check the saved evidence:

```sh
nix develop -c bun install --frozen-lockfile
nix develop -c bun bench/suite/cli.ts list
nix develop -c bun bench/suite/cli.ts show usb-nvme
nix develop -c bun bench/suite/cli.ts prepare usb-nvme /tmp/nvme-work
nix develop -c bun run test
nix develop -c bun bench/judge/calibrate.ts
nix develop -c bun bench/power/check.ts bench/power/fixtures/loads.json bench/power/fixtures/clean.json
```

`prepare` writes the brief and starting files to a new directory outside the repository. For RP2350 supply `--model NAME --effort medium`. Both layout tasks require `--checkout PATH` for preparation and checks. No command above starts an agent.

Use `nix develop -c bun bench/suite/cli.ts check TASK DIRECTORY`. For RP2350, supply a saved run directory containing metrics and review files. For layout and revision tasks, supply the returned workspace. For USB-NVMe and PD hub, add `--measurements PATH` for an independent [measurement report](bench/high-speed/README.md). A passing report or preservation check still needs manual review.

| Exit | Meaning                                         |
| ---- | ----------------------------------------------- |
| 0    | Passed the scoped automated screen              |
| 1    | Failed a design check                           |
| 2    | Tool or input error                             |
| 3    | Unverified, including outstanding manual checks |

Record [unsuccessful attempts](bench/outcomes/README.md) even without board files. Inspect [Sprocket tool use](bench/harnesses/sprocket/README.md#offline-telemetry) from collected logs. Compare a [bounded repair round](bench/judge/README.md#one-repair-round) separately from the original submission.

The [judge replay](bench/judge/README.md) checks two known defects against saved reviews. It cannot estimate general judge accuracy. The [power check](bench/power/README.md) verifies a solver report against trusted loads. [Decoupling measurements](bench/decoupling.md) describe copper geometry, not electrical performance.

Keep agent deliveries in `runs/*/*/output/` unchanged. Work on copies and keep reviewer evidence separate from agent inputs. Do not treat missing evidence, a tool error or a zero exit code as proof of acceptance. The adjustable RP2350 score is separate from the pre-order checks and does not apply across tasks.

Run `nix develop -c prek run -a` before committing. The [historical harnesses](bench/harnesses/) can provision machines and incur charges. They are not needed for offline evaluation.
