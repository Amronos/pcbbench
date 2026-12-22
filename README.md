# PCBBench

PCBBench compares PCB designs made by AI agents. Inspect the KiCad files, see which checks failed and compare the time and cost of each attempt.

[Browse the boards](https://pcb-bench.vercel.app) · [Original results and runner instructions](RESULTS.md) · [Task catalog](bench/suite/catalog.ts)

Six of seven RP2350 boards passed electrical and design rule checks with no open connections. Two, both from Sprocket, passed every pre-order check. These results come from file reviews, not hardware tests. The other two tasks have no published submissions.

## Choose a task

| Task                                                      | Scoring                                                              |
| --------------------------------------------------------- | -------------------------------------------------------------------- |
| [RP2350 dev board](bench/tasks/rp2350-devboard/prompt.md) | [Rubric](bench/tasks/rp2350-devboard/rubric.ts)                      |
| [USB-C to NVMe](bench/tasks/usb-nvme/prompt.md)           | No rubric yet ([#16](https://github.com/Amronos/pcbbench/issues/16)) |
| [USB-C PD hub](bench/tasks/pd-hub/prompt.md)              | No rubric yet ([#16](https://github.com/Amronos/pcbbench/issues/16)) |

## Work offline

From the repository root, install dependencies and prepare a task. These commands do not start an agent.

```sh
nix develop -c bun install --frozen-lockfile
nix develop -c bun bench/suite/cli.ts list
nix develop -c bun bench/suite/cli.ts show usb-nvme
nix develop -c bun bench/suite/cli.ts prepare usb-nvme /tmp/nvme-work --model NAME
```

`prepare` writes the brief to a new directory outside the repository. Replace `NAME` with the model under test. Every brief uses the same subagent rule, with `--effort` defaulting to `medium`.

Run `nix develop -c bun bench/suite/cli.ts check TASK DIRECTORY` on the returned workspace. For RP2350, use a saved run directory containing `metrics.json` instead.

| Exit | Meaning                                         |
| ---- | ----------------------------------------------- |
| 0    | Passed the automated checks for this task       |
| 1    | Failed a design check                           |
| 2    | Tool or input error                             |
| 3    | Unverified, including outstanding manual checks |

Keep `runs/*/*/output/` unchanged. Work on copies and keep reviewer evidence separate from agent inputs. The RP2350 score is separate from the pre-order checks and does not apply across tasks.

Record [unsuccessful attempts](bench/outcomes/README.md) even without board files.

Run `nix develop -c bun run test` and `nix develop -c prek run -a` before committing. The [historical harnesses](bench/harnesses/) can provision machines and incur charges. You don't need them for offline evaluation.
