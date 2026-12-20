# Check reviewer measurements

From the repository root with workspace dependencies installed:

```sh
nix develop -c bun test bench/high-speed
nix develop -c bun bench/high-speed/check.ts usb-nvme bench/high-speed/fixtures/usb-nvme.json
nix develop -c bun bench/high-speed/check.ts pd-hub bench/high-speed/fixtures/pd-hub.json
```

Both synthetic examples should print `{"pass":true,"issues":[]}` and exit 0. The tests introduce faults into those examples. For a review, replace the last argument with your own JSON outside `runs/`. Select the task independently of the report. Any nonzero exit, including a decode or file error, is not a pass.

## Measurement protocol

1. Record the board revision, KiCad version, stack dimensions, connector designators and IC pad map alongside the report. Start at the IC function in the datasheet, trace both legs through the populated circuit and record the contacts actually reached. Do not infer connectivity from net names or copy the example values. Trace each mux selection separately. Require exactly one row per active `path` in the corresponding example, including both USB 2 branches even if they join at the receptacle. Include common copper in each selected route. Omit a missing path so the checker flags it.
2. `host` is the upstream Type-C receptacle. TX and RX refer to the local device. CC1 selects TX1/RX1 and CC2 selects TX2/RX2. `usb2a` and `usb2b` start from the A and B contact sets. For the hub, assign `cam1` and `cam2` to the two downstream logical channels and keep the same physical assignments for all signals and loads. For M-key use host transmit `pet0`, host receive `per0` and clock to the SSD. Normalize vendor footprint numbers to standard connector contacts using the mating drawing.
3. Each `p` or `n` is `[contact, planar, paired, viaTravel]`, with a string contact and integer micrometres. Sum routed line and arc centerlines between pad centers, excluding component interiors. For `paired`, count only the overlapping run alongside the mate on the same layer at ≤500 µm edge gap. Count each interval once, not crossings. Include escapes in the denominator. `viaTravel` lists layer-to-layer distances traversed, excluding unused barrel, or `[]`. Round sums to the nearest µm. The checker compares each paired fraction with 80%, counts vias and calculates absolute P/N length difference including vertical travel.
4. Record each output's required full-load `mA` and worst `min_mV` and `max_mV` at its contacts relative to local ground over the specified input and load range while enabled. Include simultaneous full load. Use `peakInput_mA` for the largest steady input current including support circuits and losses. Round extrema outward. Keep calculations, tolerance sources and corner cases with the report.

This checks the recorded numbers and contact assignments. It does not extract copper, verify the IC map, prove that loads were simultaneous, or establish signal integrity or protocol compliance. Apply the task's manual gates too.
