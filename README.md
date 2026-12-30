# PCBBench

PCBBench compares PCB designs made by AI agents. Inspect the KiCad files, see which checks failed and compare the time and cost of each attempt.

[Results](https://pcbbench.dev) · [Runner instructions](RUNNING.md) · [Task catalog](bench/suite/catalog.ts)

## Choose a task

| Task                                                      | Scoring                                               |
| --------------------------------------------------------- | ----------------------------------------------------- |
| [RP2350 dev board](bench/tasks/rp2350-devboard/prompt.md) | [Rubric](https://pcbbench.dev/method#rp2350-devboard) |
| [USB-C to NVMe](bench/tasks/usb-nvme/prompt.md)           | [Rubric](https://pcbbench.dev/method#usb-nvme)        |
| [USB-C PD hub](bench/tasks/pd-hub/prompt.md)              | [Rubric](https://pcbbench.dev/method#pd-hub)          |

## How scoring works

Every board gets a score out of 100. Each task assigns 60 points to its required circuitry and layout. The other 40 points come from [common checks](bench/common.ts) for electrical integrity, manufacture and handoff.

The score is the sum of `points × share` across all checks. A check worth 8 points with a share of 0.75 earns 6 points. No failed or unverified check can erase points earned elsewhere or leave the board unscored.

The USB tasks trace routed copper between critical pads. The RP2350 checks include radio and microSD wiring, battery monitoring and local bypass capacitors. Only the RP2350 task has [pre-order qualification](https://pcbbench.dev/tasks/rp2350-devboard#qualification), independent of the score.

One point measures the fraction of priced BOM lines confirmed active. [Pricing](RUNNING.md) records current LCSC prices and flags manual estimates. Neither inventory nor price affects the score.

## Work offline

From the repository root, install dependencies and prepare a task. These commands do not start an agent.

```sh
nix develop -c bun install --frozen-lockfile
nix develop -c bun bench/suite/cli.ts list
nix develop -c bun bench/suite/cli.ts show usb-nvme
nix develop -c bun bench/suite/cli.ts prepare usb-nvme /tmp/nvme-work --model NAME
```

`prepare` writes the brief to a new directory outside the repository. Replace `NAME` with the model under test. Every brief uses the same subagent rule, with `--effort` defaulting to `medium`.

Keep `runs/*/*/output/` unchanged. Work on copies and keep reviewer evidence separate from agent inputs.

Run `nix develop -c bun run test` and `nix develop -c prek run -a` before committing. The [harnesses](bench/harnesses/) start agent runs. You don't need them for offline evaluation.
