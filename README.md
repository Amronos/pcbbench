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

Each task assigns 70 points to its required circuitry, operating scenarios and layout. Another 10 cover [EMC layout checks](bench/emc.ts) and 20 cover [electrical integrity, manufacture and handoff](bench/common.ts).

The raw score adds up `points × share`. The most severe confirmed functional failure determines how much of that score counts: 70% for a major requirement failure, 35% for a fundamental blocker, 10% for a catastrophic fault. Without a confirmed blocker, the full raw score counts. Unverified checks can lose raw points but never trigger a multiplier. Coverage measures how many rubric points have a verdict, not the probability of working hardware.

The USB tasks trace routed copper and review firmware and power budgets. The RP2350 checks include boot, power sources, regulator startup and peripheral wiring. Its [pre-order qualification](https://pcbbench.dev/tasks/rp2350-devboard#qualification) is separate. These are design reviews, not hardware tests or FCC/CE assessments.

See the [scoring experiment](bench/scoring.md), [reference-board fault injections](bench/calibration/README.md) and [ngspice load-step experiment](bench/simulation/README.md).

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
