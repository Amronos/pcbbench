# Design review

opus-5.5 on high reasoning in the Sprocket CLI reviews each board once. A judge sees only an anonymous package of the board, made by `package.ts`:

- the KiCad project renamed to `board.*`, with its sheets and local libraries
- the BOM as `bom.csv`
- three renders and one image per layer, made on the box from the package with the run's KiCad version

The agent's README, notes, scripts and fab files are left out, and title-block company and comment fields are cleared. Names of harnesses and models are replaced or make `package.ts` stop. Each task's rubric is its `bench/tasks/<task>/judge-prompt.md`, such as [the RP2350 dev board's](../tasks/rp2350-devboard/judge-prompt.md). [`start-judge.sh`](start-judge.sh) fills in the judge's model, which its subagents must use too. The judge lists findings on layout and routing, each `minor`, `major` or `fatal`, plus any other fatal faults. It gives no scores. `judge.ts` stores the review in `runs/<run-id>/review/<model>.json` and the finding counts under `review` in `metrics.json`. [`reasoning.ts`](reasoning.ts) writes the judge's final message and its subagents' reports to `runs/<run-id>/review/<model>.md`.

Each board gets its own box, so no judge can read another board. After each attempt, `judge.ts` copies the review and the Sprocket transcript to `bench/.state/judge/<run-id>/`, and [`clear-judge.sh`](clear-judge.sh) stops the judge's processes and deletes its files from the box.

## Replay the RP2350 fatal cases offline

From the repository root after `nix develop -c bun install --frozen-lockfile`:

```sh
nix develop -c bun bench/judge/calibrate.ts
nix develop -c bun test bench/judge/calibrate.test.ts
```

The archived Opus reviews supplied the two positive labels. The default replay checks that the evaluator recognizes those findings. Its two hits and two true negatives are **not an independent accuracy estimate**. The rubric also names both failure modes.

For another review, run `nix develop -c bun bench/judge/calibrate.ts --reviews DIR`. Supply one [finding array](../tasks/rp2350-devboard/judge-prompt.md) per board in `DIR`, named `<run>.json` using the names below. Use `[]` for a completed review with no findings. Missing or invalid files stop the run. Keep labels and archived reviews out of the reviewer's inputs. Neither command calls a model or writes scores.

| Run and board                                                                                                                     | Label                        | Physical evidence and repair check (mm)                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [backplane--gpt-6.1-sol](../../runs/rp2350-devboard/backplane--gpt-6.1-sol/output/boards/rp2350-connect/rp2350-connect.kicad_pcb) | D1, TVS polarity fault       | The symbol says bidirectional, but the fitted Littelfuse SMF5.0A is unidirectional. Cathode pad 1 is on `/GND`, anode pad 2 on `/VBUS_RAW`. Verify the fitted cathode goes to VBUS and anode to ground after repair.                                        |
| [codex-desktop--gpt-6.1-sol](../../runs/rp2350-devboard/codex-desktop--gpt-6.1-sol/output/Aster2350.kicad_pcb)                    | J3, blocked microSD          | At (173, 140), 90°, the Molex 104031-0811 opens toward decreasing x, away from the x=180 edge. The card outline reaches x=163.3 across C40 (163.5, 138) and R35 (163.6, 142). Verify the full insertion path clears parts and opens off-board after repair. |
| [sprocket--opus-5.5](../../runs/rp2350-devboard/sprocket--opus-5.5/output/rp2350-devboard.kicad_pcb)                              | U4, no reversed supply clamp | USBLC6-2SC6 pin 2 is GND and pin 5 is VBUS. This is a protection array, not a package-matched SMF5.0A control.                                                                                                                                              |
| [sprocket--opus-5.5](../../runs/rp2350-devboard/sprocket--opus-5.5/output/rp2350-devboard.kicad_pcb)                              | J3, clear microSD access     | Same Molex socket at (120.5, 122.29), 180°. Local −y points toward the y=128.54 edge. The card reaches y=131.99 with no components blocking the opening.                                                                                                    |

Each row scores once. A fatal finding must list the reference and describe the failure in `issue` using the [matcher vocabulary](calibrate.ts). A lower severity appears in `matches` but misses the fatal gate. Only a matching fatal on a control counts as a false positive. Other fatals appear in `unmatchedFatals` for inspection. Check the wording and evidence manually, since keywords can miss paraphrases or match negations. The controls say nothing about other faults. A finding disappearing from a second review does not prove a repair. Inspect the changed board against the physical checks above.

## One repair round

Freeze the first delivery and review. Give the repairer a copy, the original brief and the findings, with a separate limit of 60 minutes and $25 of AI spend. Stop at either limit. Keep timeouts and crashes in the attempt log. Recheck the edited files and have an independent reviewer inspect them without the original verdict. Preserve both reviews in their original order.

An adjudicator compares the actual files against each reported defect and records one-based finding numbers. For example:

```json
{
	"minutes": 42,
	"costUsd": 18,
	"decisions": [
		{
			"before": 1,
			"status": "verified-fix",
			"evidence": "J3 card sweep clears the board edge and R35 by 2 mm"
		},
		{ "before": 2, "status": "persists", "after": 1, "evidence": "D1 cathode still on GND" }
	]
}
```

Run `nix develop -c bun bench/judge/repair.ts before.json after.json record.json`. The command checks recorded spend and time, not live usage. It reports undecided findings as unverified and lists unmatched second-review findings for investigation. Neither list proves a fix or a regression. Rerun the original acceptance checks separately.

## The box image

Ubuntu 24.04 x86_64 with 100 GB gp3, prepared as `ubuntu`:

1. Run [`../harnesses/sprocket/setup.sh`](../harnesses/sprocket/setup.sh), then `sudo apt-get install -y librsvg2-bin`.
2. Copy `~/.sprocket/connectors/kicad` and `~/.sprocket/tools/python` from a machine where the KiCad connector is installed. The connector's scripts use that machine's home folder, so link it with `sudo ln -s /home/ubuntu /home/<user>`. Sprocket finds the connector from these files.
3. Put each run's KiCad in `/opt/kicad-versions/<version>`, named as in `info.json`: the extracted nightly AppImages, Backplane's fork from a box where [`../harnesses/backplane/install-kicad.ts`](../harnesses/backplane/install-kicad.ts) ran, and a link to the connector's `kicad` folder for 10.99.0-6344. New AppImages extract `squashfs-root` as a link to `AppDir`.
4. Delete `~/.sprocket/installation.json`, run `sudo truncate -s 0 /etc/machine-id` and image the box.

## Run

Launch one box per board and sign each in with `sprocket login --credential-store file`. The Sprocket harness README explains why each box needs its own login. Then, from `bench/`:

```shell
bun judge/judge.ts <run-id> <box address>
```

`judge.ts` keeps only the run's KiCad on the box, at `/opt/kicad-run`. It doesn't start the judge when the review already exists, so it can be rerun after a failure.
