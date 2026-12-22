# Design review

opus-5.5 on high reasoning in the Sprocket CLI reviews each board once. A judge sees only an anonymous package of the board, made by `package.ts`:

- the KiCad project renamed to `board.*`, with its sheets and local libraries
- the BOM as `bom.csv`
- three renders and one image per layer, made on the box from the package with the run's KiCad version

The agent's README, notes, scripts and fab files are left out, and title-block company and comment fields are cleared. Names of harnesses and models are replaced or make `package.ts` stop. Each task's rubric is its `bench/tasks/<task>/judge-prompt.md`, such as [the RP2350 dev board's](../tasks/rp2350-devboard/judge-prompt.md). [`start-judge.sh`](start-judge.sh) fills in the judge's model, which its subagents must use too. The judge lists findings on layout and routing, each `minor`, `major` or `fatal`, plus any other fatal faults. It gives no scores. `judge.ts` stores the review in `runs/<run-id>/review/<model>.json` and the finding counts under `review` in `metrics.json`. [`reasoning.ts`](reasoning.ts) writes the judge's final message and its subagents' reports to `runs/<run-id>/review/<model>.md`.

Each board gets its own machine, so no judge can read another board. After each attempt, `judge.ts` copies the review and the Sprocket transcript to `bench/.state/judge/<run-id>/`, and [`clear-judge.sh`](clear-judge.sh) stops every process of the judge's user and deletes its files, so use a dedicated machine.

## Set up

On each Ubuntu 24.04 or newer x86_64 machine:

1. Set up Sprocket as in [its README](../harnesses/sprocket/README.md#set-up), then `sudo apt-get install -y librsvg2-bin`.
2. Put the run's KiCad in `/opt/kicad-versions/<version>`, named as in `info.json`: an extracted nightly AppImage, Backplane's build from [`install-kicad.ts`](../harnesses/backplane/install-kicad.ts), or a link to the connector's `kicad` folder. New AppImages extract `squashfs-root` as a link to `AppDir`.

## Run

From `bench/`:

```shell
bun judge/judge.ts <run-id> <user@host>
```

`judge.ts` keeps only the run's KiCad on the machine, at `/opt/kicad-run`. It doesn't start the judge when the review already exists, so it can be rerun after a failure.
