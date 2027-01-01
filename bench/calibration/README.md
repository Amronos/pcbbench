# Reference-board calibration

The RP2350 evaluator responded to all 36 fault injections on three published boards and accepted all three correctly wired controls. Calibration compares individual checks, not total benchmark scores. The CLI downloads the boards into the gitignored `bench/.state/references/` and verifies their SHA-256 hashes. They are not benchmark entries.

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

- The CLI requires zero published DRC errors and four passing qualification checks: crystal, diode polarity, shorts and unconnected items. BOOTSEL and RUN are scored separately and no longer gate qualification.
- [`evaluate.ts`](evaluate.ts) runs `checkDecoupling`, `checkUsb`, `checkLayout`, `checkGates`, `audit` and `rubric` unchanged on each board as published. [`drc.ts`](drc.ts) runs DRC with the PCBWay floor from `bench/drc.ts`, as `inspect.ts` does.
- Each defect must lower its target share or produce a confirmed failure. A zero baseline cannot demonstrate a drop. The correctly fitted TVS must still pass. The CLI exits before replacing `results.json` if any assertion fails.
- Tests skip uncached boards. Run the CLI once before testing offline. Each board gets five minutes for four sequential KiCad runs with zone refills and the in-memory injections.

The rubric dropped silkscreen height, connector inset, USB ESD presence and series resistors as standalone scores. The two retired injections (shrunk text and an inset connector) are replaced by a QSPI open circuit and a separate QSPI return-path fault. `measured.usbEsd` is diagnostic only. The shared USB grounding and clamp layout checks report `unverified` on these references because they identify no matching contacts or clamps.

## Defect detection

| Defect                                                 | RP2350A Minimal | RP2350B Minimal | Olimex BB48   |
| ------------------------------------------------------ | --------------- | --------------- | ------------- |
| QSPI clock segment narrowed to 0.06 mm (DRC)           | 1 → 0           | 1 → 0           | 1 → 0         |
| QSPI clock segment removed (unconnected items)         | pass → fail     | pass → fail     | pass → fail   |
| GND track from QSPI clock to a ground pad (No shorts)  | pass → fail     | pass → fail     | pass → fail   |
| Only decoupling cap of a power pin moved 4 mm          | 1 → 0.929       | 1 → 0.938       | 0.938 → 0.875 |
| Half the RP2350 exposed-pad vias removed               | 1 → 0.444       | 1 → 0.444       | 0.556 → 0.222 |
| Ground pours removed except on USB layers (USB return) | 0.846 → 0       | 0.888 → 0       | 0.192 → 0     |
| All ground pours removed (QSPI return)                 | 1 → 0           | 0.575 → 0.013   | 0.667 → 0.348 |
| 30 mm stub on D+                                       | 1 → 0.834       | 1 → 0.829       | 1 → 0.713     |
| Crystal load caps set to 47 pF                         | 1 → 0           | 1 → 0           | 1 → 0         |
| XIN pin disconnected from the crystal network          | pass → fail     | pass → fail     | pass → fail   |
| BOOTSEL button removed                                 | pass → fail     | pass → fail     | pass → fail   |
| VBUS TVS reversed                                      | pass → fail     | pass → fail     | pass → fail   |
| VBUS TVS fitted correctly (control)                    | held            | held            | held          |

All three published boards pass the four qualification checks above. A short must fail both `No shorts` and `Copper isolation`. `drc.defects[].shorts` lists the connected nets. A reversed TVS must fail the diode check and trigger a catastrophic supply isolation blocker.

The 47 pF capacitors fall outside the target range, which depends on assumed stray capacitance. The rubric withholds credit and reports `unverified`. Disconnecting XIN instead produces a confirmed crystal failure.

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

## Limits

- The object-level defects edit the parsed board, so they test measurement and scoring, not KiCad's file parsing. DRC defects edit the file and go through KiCad.
- KiCad reassigns a track's net from the pads it touches when it loads a board. A short therefore has to join two pads, which is why the DRC short adds a track instead of renaming a net.
- The reversed TVS is a synthetic part, because none of the references has VBUS protection.
- USB, QSPI and microSD return paths are scored independently. In `measured.returnPaths`, coverage is the fraction of bus length over ground. Share is the mean of individual net scores. None of the variants fits microSD, so that check is `unverified` with zero share and null coverage. Olimex's unfitted `MICRO_SD1` footprint remains in DRC.
- These references do not validate the full task circuit, order files or connector mating review. The evaluator receives no render review.
