# Check reviewer measurements

From the repository root with workspace dependencies installed:

```sh
nix develop -c bun test bench/high-speed
nix develop -c bun bench/high-speed/check.ts usb-nvme bench/high-speed/fixtures/usb-nvme.json
nix develop -c bun bench/high-speed/check.ts pd-hub bench/high-speed/fixtures/pd-hub.json
```

Both examples should print `{"pass":true,"issues":[]}` and exit 0. For a review, choose the task independently of the report. Replace the last argument with your JSON file outside `runs/`. Only exit 0 counts as a pass.

## Trace each path

Record the board revision, KiCad version, stack dimensions, connector designators and IC pad map alongside the report. Start with the IC function in the datasheet. Trace both legs through the populated circuit to the actual connector contacts. Use the mating drawing to convert vendor pad numbers to standard contact numbers. Don't rely on net names.

Use one row per `path` in the task's example. Omit missing paths so the checker flags them. Trace each mux selection separately and include shared copper in each route.

- `host` is the upstream Type-C receptacle. TX and RX refer to the local device. CC1 selects TX1/RX1 and CC2 selects TX2/RX2. Record `usb2a` and `usb2b` from the A and B contacts separately even if they join at the receptacle.
- For the hub, keep `cam1` and `cam2` assigned to the same physical ports across all signals and loads.
- For M-key, `pet0` transmits from the host, `per0` receives at the host and `refclk` runs to the SSD.

## Measure each leg

Write each `p` and `n` as `[contact, planar, paired, viaTravel]`. Use a string for `contact` and round distances to the nearest µm.

| Field       | What to measure                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `planar`    | Sum line and arc centerlines between pad centers. Include escapes and exclude component interiors.         |
| `paired`    | Count each interval alongside the mate on the same layer with an edge gap ≤500 µm once. Exclude crossings. |
| `viaTravel` | List the layer-to-layer distance traveled in each via, excluding unused barrel. Use `[]` for no vias.      |

The checker requires at least 80% paired length on each leg. It includes vertical travel in P/N skew but excludes it from the paired fraction.

## Measure power

Record each output's required full-load `mA`. Measure `min_mV` and `max_mV` at the enabled output contacts relative to local ground. Cover the specified input and load range, including simultaneous full load. Set `peakInput_mA` to the highest steady input current including support circuits and losses. Round extrema outward. Keep calculations, tolerance sources and corner cases with the report.

This checks the recorded numbers and contact assignments. It does not extract copper, verify the IC map, prove that loads were simultaneous, or establish signal integrity or protocol compliance. Apply the task's manual gates too.
