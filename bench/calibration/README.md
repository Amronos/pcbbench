# Reference-board calibration

This runs the RP2350 task's evaluator on published, known-good boards. Then it injects one defect at a time and checks whether the score moves. The boards are calibration data, not benchmark entries. They are fetched by URL and SHA-256 into the gitignored `bench/.state/references/`, and nothing under `runs/` refers to them.

```sh
nix develop -c bun bench/calibration/calibrate.ts   # fetches, runs DRC and writes results.json
nix develop -c bun test ./bench/calibration         # reruns DRC and all injections on cached boards
```

[`results.json`](results.json) is the record behind every number below. It was made with kicad-cli 11.0.0.

## References

| Id                             | Board                                     | Source                                                             | License | Layers |
| ------------------------------ | ----------------------------------------- | ------------------------------------------------------------------ | ------- | ------ |
| `raspberry-pi-rp2350a-minimal` | RP2350A Minimal, R4/S1 (RP-010328-CA-1)   | [Raspberry Pi](https://pip.raspberrypi.com/categories/1214-rp2350) | MIT     | 2      |
| `raspberry-pi-rp2350b-minimal` | RP2350B Minimal, R4/S1 (RP-010329-CA-1)   | [Raspberry Pi](https://pip.raspberrypi.com/categories/1214-rp2350) | MIT     | 2      |
| `olimex-rp2350-pico2-bb48`     | RP2350-PICO2-BB48 Rev A, commit `74b0303` | [Olimex](https://github.com/OLIMEX/RP2350-PICO2-BB48)              | MIT     | 4      |

URLs, checksums and part roles are in [`references.ts`](references.ts). Crystal MPNs come from each published BOM. Olimex's board is KiCad 7, so it is upgraded with `kicad-cli pcb upgrade` before parsing. Its `NA(...)` parts are counted as unfitted, which models the BB48 variant. SparkFun's Thing Plus RP2350 was rejected because it is Eagle and CC BY-SA, and its KiCad import has no pin functions, stackup or zone fills.

## Method

- Only checks a minimal board can be held to are scored: DRC, decoupling, thermal vias, USB ESD and series resistors, direct routes, bus return paths, silkscreen, edge connectors, and the crystal, button, diode, short and unconnected fatal checks. The charger, Wi-Fi, battery, circuit wiring, order-file and render-review checks are left out.
- [`evaluate.ts`](evaluate.ts) runs `checkDecoupling`, `checkUsb`, `checkLayout`, `checkGates`, `audit` and `rubric` unchanged on each board as published. [`drc.ts`](drc.ts) runs DRC with the PCBWay floor from `bench/drc.ts`, as `inspect.ts` does.
- The CLI and tests require zero published DRC errors and a pass on each of the five applicable fatal checks. Every defect must lower its target share or produce a confirmed failure. A zero baseline masks a defect and fails calibration. The correctly fitted TVS must still pass. The CLI exits before replacing `results.json` if any assertion fails.
- Tests skip boards without a cache. Run the CLI once to fetch and verify the references before testing offline.

## Defect detection

| Defect                                                | RP2350A Minimal | RP2350B Minimal | Olimex BB48   |
| ----------------------------------------------------- | --------------- | --------------- | ------------- |
| QSPI clock segment narrowed to 0.06 mm (DRC)          | 1 → 0.9         | 1 → 0.9         | 1 → 0.9       |
| GND track from QSPI clock to a ground pad (No shorts) | pass → fail     | pass → fail     | pass → fail   |
| Only decoupling cap of a power pin moved 4 mm         | 1 → 0.929       | 1 → 0.938       | 0.938 → 0.875 |
| Half the RP2350 exposed-pad vias removed              | 1 → 0.444       | 1 → 0.444       | 0.556 → 0.222 |
| Ground pours removed from every layer but the USB one | 0.615 → 0       | 0.488 → 0.004   | 0.287 → 0.117 |
| 30 mm stub on D+                                      | 1 → 0.834       | 1 → 0.829       | 1 → 0.713     |
| USB connector moved 3 mm inboard                      | 1 → 0           | 1 → 0           | 1 → 0         |
| All silkscreen set to 0.6 mm                          | 1 → 0           | 1 → 0           | 0.84 → 0      |
| Crystal load caps set to 47 pF                        | pass → fail     | pass → fail     | pass → fail   |
| BOOTSEL button removed                                | pass → fail     | pass → fail     | pass → fail   |
| VBUS TVS reversed                                     | pass → fail     | pass → fail     | pass → fail   |
| VBUS TVS fitted correctly (control)                   | held            | held            | held          |

Result: all 33 defects are detected and all 3 controls hold. Every published board passes all five fatal checks it can be held to. The short injections must trip the fatal check, not just lose DRC points. `drc.defects[].shorts` lists the connected nets.

## Evaluator fixes

The first calibration run found five naming bugs that made these known-good boards fail or stay unverified. Each is fixed, and the boards are now evaluated as published.

| Bug                                                     | Effect on the references                                                                                  | Fix                                                                                 |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `checkCrystal` accepted only `Y` refs                   | The crystal gate missed Raspberry Pi's X1 and Olimex's Q1                                                 | Find the part between XIN and XOUT by its wiring, falling back to an `X` or `Y` ref |
| `rp2350Pin` read only plain pin names                   | Olimex's `USB_DP/UART1_TX/…`, `RUN(RESET#)` and `QSPI_SSn` resolved to `''`, so routes and buttons failed | Keep the first name and any `ADCn` alternate, drop a trailing `(…)`, map `QSPI_SSn` |
| `checkUsb` followed an empty net                        | ESD credit went to every part with an unconnected pad                                                     | Fail with `CheckError` when the RP2350 USB pin has no net                           |
| `checkButtons` accepted only `SW`, `S`, `K`, `BTN` refs | Olimex's BOOT1 and RST1 were not seen                                                                     | Also accept `BOOT`, `RST` and `RESET`                                               |
| `CRYSTAL_LOAD_PF` had one crystal                       | Olimex's ABM8-12.000MHZ-D2Y-T was unknown                                                                 | Add it at 18 pF, from Abracon's listing. Its 27 pF caps fall inside 22.5–37.5 pF    |

The audit uses the archived bus net lists but recomputes return paths from each board. The old aggregate grounding lengths in `metrics.json` are no longer used or emitted.

## Threshold changes

| Threshold             | Evidence                                                                                                                    | Change                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DECOUPLING_MAX_MM`   | 3.2 mm sat just above the RP2350A Minimal's worst pin at 3.19 mm. The RP2350B Minimal has IOVDD pad 76 at 3.63 mm.          | Raised to 3.7 mm so both official boards pass. Archived runs keep their counts: backplane 14/14, sprocket 9/14 with its failing pins at 4.5–7.1 mm |
| 90% grounded net      | The RP2350B Minimal's QSPI coverage is 60.8% on 2 layers. Olimex's USB coverage is 11.6%, with B.Cu USB over a +3.3V plane. | No change. Each net earns `min(1, coverage / 0.9)` times a detour factor that falls linearly from 1 at 10.16 mm to 0 at 20.32 mm.                  |
| 9 RP2350 thermal vias | Olimex ships 5 and gets 0.556.                                                                                              | No change: the share is already proportional, and one board isn't enough evidence for a lower count                                                |
| 0.8 mm silkscreen     | Olimex sizes 12 of 75 texts at 30 mil, which is 0.762 mm, and gets 0.84.                                                    | No change: 0.8 mm is PCBWay's stated minimum, and the deduction is proportional                                                                    |

## Limits

- The object-level defects edit the parsed board, so they test measurement and scoring, not KiCad's file parsing. DRC defects edit the file and go through KiCad.
- KiCad reassigns a track's net from the pads it touches when it loads a board. A short therefore has to join two pads, which is why the DRC short adds a track instead of renaming a net.
- The reversed TVS is a synthetic part, because none of the references has VBUS protection.
- None of the three variants fits microSD. Olimex marks `MICRO_SD1` as `NA(...)`, so its footprint stays in DRC but counts neither as an edge connector nor as a source of bus nets. The rubric still gives the absent bus zero credit, so each board's return-path score tops out at 0.667. In `measured.returnPaths`, coverage is the fraction of bus length over ground. Share is the mean of individual net scores. Each bus contributes equally.
- The circuit wiring check isn't calibrated here. The minimal boards have no USB-C, charger, PSRAM, Qwiic or RGB LED.
