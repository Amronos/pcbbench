# Running PCBBench

Scores and results are on [the website](https://pcb-bench.vercel.app). This page covers running a task, collecting the run and what each measurement in `metrics.json` means. The harnesses can incur charges.

## Running a task

Run `nix develop`, or use direnv, to get Bun. Then run `bun install`.

1. Start the run with the harness's driver. Each harness README covers the machine image, sign-in and the exact commands: [Backplane](bench/harnesses/backplane/README.md), [Codex desktop](bench/harnesses/codex-desktop/README.md) and [Sprocket](bench/harnesses/sprocket/README.md).
2. Collect the run from `bench/` when it ends. Linux runs need the box's address.

   ```shell
   bun collect.ts <run-id> [ubuntu@<ip>]
   ```

   Sprocket token usage and cost aren't in its local logs, so they are copied into `metrics.json` from the web UI.

3. Set `board`, `bom`, `placement` and `fabZip` in `runs/<run-id>/info.json` to the final `.kicad_pcb`, BOM CSV, placement CSV and order zip, relative to `output/`.
4. Price the board. Save the run's PCBWay quote as `runs/<run-id>/pcbway-quote.json` first, then run:

   ```shell
   bun price.ts <run-id>
   ```

   The script prices every BOM line from LCSC or `part-prices.json`. It stops with an error if any line has no price.

5. Run the checks. Run `inspect.ts` first, because `check.ts` uses its DRC and fab results. `inspect.ts` needs the `kicad-cli` of the KiCad version in `info.json`, and stops if the versions differ. `check.ts` needs `DIGIKEY_CLIENT_ID` and `DIGIKEY_CLIENT_SECRET` from a Digi-Key Product Information v4 app.

   ```shell
   bun inspect.ts <run-id> <path to kicad-cli>
   bun check.ts <run-id>
   ```

   The Backplane fork installs with `harnesses/backplane/install-kicad.ts`. KiCad nightlies for Linux, matching the Mac's version, are at [downloads.kicad.org](https://downloads.kicad.org/kicad/linux/explore/nightlies).

6. Check every connector in the renders and add the run to [connector-review.ts](bench/tasks/rp2350-devboard/connector-review.ts). The site build fails without it and computes the scores when it builds.
7. Run the design review as in [bench/judge/README.md](bench/judge/README.md).

Run `nix develop -c bun run test` and `nix develop -c prek run -a` before committing.

## Registering attempts

Register each attempt in `RUNS` in `bench/runs.ts`. Keep the old entry and use the new id everywhere, including keys, harness commands and collection. For example:

```ts
run('rp2350-devboard', 'sprocket', 'opus-5.5', 'linux', { attempt: 2 });
// rp2350-devboard/sprocket--opus-5.5--medium--2
run('rp2350-devboard', 'sprocket', 'opus-5.5', 'linux', { effort: 'high', attempt: 1 });
// rp2350-devboard/sprocket--opus-5.5--high--1
```

Attempt numbers start at 1 for each task, harness, model and reasoning effort. Only medium attempt 1 keeps the original `<task>/<harness>--<model>` path. Numbers never depend on scores or list order. Register only complete runs for the site build.

Use a clean machine per attempt. Collect before reusing the machine, since `~/pcbbench-run` holds only one delivery. New harness results record the attempt and SHA-256 of the rendered prompt. Collection checks the result against the registry and copies that provenance to `info.json` alongside `reasoning`, machine and tool versions. Older runs have no prompt digest. Use a separate id such as `<run-id>--smoke` for smoke prompts.

## Repo layout

```text
bench/                   benchmark code (Bun + TypeScript)
  tasks/<task>/          prompt.md, the task prompt, and judge-prompt.md, the judge's rubric
  tasks/rp2350-devboard/ RP2350 measurements (measure.ts, gates.ts, layout.ts, pins.ts), audit, rubric and connector review
  runs.ts                tasks, run list, models and time limit
  harnesses/<harness>/   machine setup and run driver for each harness, with a README
  collect.ts             copies a finished run's outputs into runs/<run-id>/ and its logs into bench/.state/logs/
  usage.ts               token usage from Claude Code and Codex session logs
  price.ts               prices the board from the PCBWay quote and distributor prices
  part-prices.json       prices for parts LCSC doesn't sell, with sources and fixes
  check.ts               runs the shared measurements, then the run's task measurements, and writes metrics.json
  measure.ts             BOM, placement file, parts, supplier numbers, deliverables and the fixes PCBWay needs
  layout-checks.ts       thermal pad vias, grounding and silkscreen
  netlist.ts             nets and parts shared by the measurements
  geometry.ts            point, polygon and arc helpers
  inspect.ts             runs DRC and ERC, matches the fab files, checks 3D models and renders the board, with the run's KiCad version
  fab-match.ts           compares the delivered Gerbers and drill files with a fresh export
  board.ts               reads a run's board footprints, pads, tracks, zones and stackup
  judge/                 the design review: anonymous board packages and the driver, with a README
  rubric.ts              adds up check points and zeroes the score on a failed fatal check, for every task
  checks.ts              checks any task can give points to
  audit.ts               board-file checks: trace heating, route detours, edge distance, diode polarity
  bom.ts                 reads a run's BOM CSV
  lcsc.ts                looks up LCSC parts
  digikey.ts             looks up Digi-Key stock and part status
runs/<task>/<harness>--<model>/
  output/                everything the agent left in its work folder
  renders/               top.png, bottom.png and iso.png from kicad-cli pcb render with the run's KiCad version, and layers/ with the layer images the judge saw
  review/                the judge's review of the board and its reasoning
  info.json              harness, model, machine, tool versions, and the final board, BOM, placement file and order zip
  metrics.json           timing, tokens, AI cost, board size, fixes, board cost and check results
  pcbway-quote.json      the PCBWay quote and how the fab notes map to its options
  components-pricing.json  the price of every BOM line
```

## Measurements

The checks and their points are on the site's method page. These are the definitions behind `metrics.json`.

### Time, cost and price

- **Minutes:** the time the agent was working.
- **AI cost:** the run's API cost at market prices, including subagents.
- **Board price:** PCB, assembly and parts, at PCBWay's normal instant-quote prices, without shipping or the new-customer $29 promo. PCBWay makes at least 5 bare PCBs, so "1 board" means 5 PCBs with 1 assembled. "5 boards" is 5 PCBs, all assembled. Parts are priced at distributor list prices for the larger of the quantity needed and the minimum order.
- **Prices after fixes:** when a design can't be ordered exactly as delivered, the price covers the changes listed under `fixes` in `metrics.json`. Examples are invalid or legacy part numbers, or a fab option PCBWay doesn't offer.

### BOM and 3D models

- **Parts:** footprints on the board that aren't marked board-only, excluded from the BOM or DNP, and aren't bare test pads.
- **Missing 3D models:** parts with no 3D model, or with one that the run's own KiCad version can't load from its stock libraries and the project's files.
- **Supplier part numbers:** the share of BOM lines that give a valid part number for that supplier. An LCSC number is valid when LCSC lists it under the line's manufacturer part number. A Digi-Key number is valid when Digi-Key lists it as a variation of that part. Mouser numbers can't be looked up, so any Mouser number counts. `suppliers` in `metrics.json` has the counts.

### Design and fab checks

- **DRC:** run with zones refilled, because some boards are saved with stale fills. It includes the schematic parity check. Copper narrower than the board's minimum connection width (`connection_width`) counts as an error, though KiCad only warns. Footprints that differ from their library copy (`lib_footprint_mismatch`) aren't counted. `metrics.json` has the counts by type.
- **Stock:** a line counts as stocked when LCSC, JLCPCB or Digi-Key has its quantity × 5 on hand, because PCBWay buys from many distributors. JLCPCB is searched by LCSC number when the line has one, else by manufacturer part number. Digi-Key is searched by manufacturer part number, including packaging variants such as `/TR`.
- **Discontinued:** LCSC lists the part as discontinued, or every Digi-Key listing of it is Obsolete or Discontinued at Digi-Key.
- **Fab files:** every Gerber and drill file in the order zip matches a fresh export from the board, layer by layer, within 0.1% of the drawn area.
- **Placement:** the placement file lists every surface-mount part once, on the right side and at the board's rotation. After lining up the file's origin and axes with the board, every part is within 0.5 mm of its board position.
- **Footprints:** each part's pad count matches LCSC's footprint for its part number. Connectors aren't compared, because libraries split shield tabs and doubled contacts differently.
- **Prompt features:** the BOM has a part for the RP2350, QSPI flash, PSRAM, USB-C, Wi-Fi and BLE, microSD, Qwiic, an RGB LED and a power-path charger, and the board monitors the battery, with a fuel gauge or a resistor from a battery net to an ADC pin, directly or through a transistor.
- **Deliverables:** a README, a schematic and project file next to the board, and a fab folder.
- The files checked are `board`, `bom`, `placement` and `fabZip` in `info.json`. `metrics.json` lists the designators and per-layer results.

### Circuit checks

- **Decoupling:** for each RP2350 IOVDD, DVDD, QSPI_IOVDD, USB_OTP_VDD, ADC_AVDD, VREG_VIN and VREG_AVDD pad, the nearest capacitor with one pad on that pin's net and the other on a ground net, on either side of the board. The distance is from the center of the pin's pad to the center of the capacitor's nearest pad. Pins are found by the pads' pin functions, or by RP2350A pad numbers when the footprint names none. Hardware design with RP2350 asks for decoupling close to the power pins without giving a distance. Its own Minimal board has one within 3.2 mm of every power pin.
- **Battery divider:** the resistor from the battery to the ADC input, or to the op-amp follower that drives it, and the resistor from there to ground. The current is 4.2 V over their sum, from the footprint values. A divider is switched when its top resistor reaches the battery through a transistor or load switch rather than directly. An unswitched divider drains a LiPo all the time, even when the board is off.
- **USB:** D+ and D- run from the RP2350 pins through the series resistors to the USB-C connector. Lengths add every track segment and arc on those nets, including stubs. Width and gap are for the longest stretch where D+ and D- segments run parallel on one layer within 2 mm of each other, and "side by side" is that stretch's length. The impedance uses the IPC-2141 edge-coupled microstrip formula with that width and gap and the board's stackup.
- **ESD parts:** parts other than the connector and the RP2350 with pads on both D+ and D-.
- **USB impedance isn't scored.** The RP2350 only does USB full speed. Its edges take 4 ns or more, so traces a few centimeters long behave as plain wires, and 90 Ω matching doesn't change how the link works. The same goes for how close the series resistors sit to the RP2350, which is why USB protection only checks that the ESD part and resistors are there.
- **Antenna keepouts:** rule areas in the Wi-Fi module's footprint or on the board that overlap the module's courtyard and forbid copper. Copper in them counts tracks, vias, zone fills and other parts' pads on every copper layer, including layers the rule area doesn't cover.
- `design` in `metrics.json` has the per-pin distances, resistor values, net names and keepout layers.

### Layout checks

- **Thermal pads:** vias in the exposed pads of the RP2350, the charger and the regulator. The RP2350 needs 9, the 3×3 grid in Raspberry Pi's RP2350A Minimal reference design. The BQ2407x, TPS6300x and TPS6306x need the vias drawn in TI's land patterns: 5, 4 and 5. A pad scores 0 when no ground plane on another layer is under it.
- **Grounding:** each routed bus earns one third of the grounding points if at least 90% of its length runs over ground on an adjacent copper layer. We sample every 0.1 mm and include the far side of series resistors.
- **Silkscreen:** text on the silkscreen layers below 0.8 mm, PCBWay's minimum legend height. PCBWay clips legend off exposed copper, so silkscreen over pads isn't counted. Reference designators aren't checked, because the prompt asks to leave them off.
- **Board size:** the PCBWay quote's width × height.
- **Gates:** the crystal has load capacitors within 25% of what its datasheet needs, with 3 pF of board capacitance. BOOT pulls QSPI_SS to ground through a switch, and RUN has its own switch to ground. The charger takes USB VBUS, charges the battery connector and feeds the 3.3 V regulator.
- `layout` and `gates` in `metrics.json` have the per-pad, per-bus and per-text results.

### Fixes needed before PCBWay can make and assemble the board

- **Fab notes:** a `fixes` entry for a fab option PCBWay doesn't offer, such as 0.5 oz inner copper. Changing the option on the order form fixes it.
- **Board:** a `fixes` entry for the board, DRC errors, unconnected items, or fab files that are missing or differ from the board. These need the design edited.
- **Assembly:** a `fixes` entry for the BOM, lines not stocked for 5 boards, footprint pad counts that differ from the part, or BOM and placement file problems. Discontinued parts that are still stocked don't count.
- `needsFixes` in `metrics.json` has the full list for each run.
