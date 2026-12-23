# Reference-board calibration

This runs the RP2350 task's evaluator on published, known-good boards. Then it injects one defect at a time and checks whether the score moves. The boards are calibration data, not benchmark entries. They are fetched by URL and SHA-256 into the gitignored `bench/.state/references/`, and nothing under `runs/` refers to them.

```sh
nix develop -c bun bench/calibration/calibrate.ts   # fetches, runs DRC and writes results.json
nix develop -c bun test ./bench/calibration         # reruns the object-level defects on fetched boards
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

- Only checks a minimal board can be held to are scored: DRC, decoupling, thermal vias, USB ESD and series resistors, direct routes, grounded buses, silkscreen, edge connectors, and the crystal, button, diode and unconnected fatal checks. The charger, Wi-Fi, battery, order-file and render-review checks are left out.
- [`evaluate.ts`](evaluate.ts) runs `checkDecoupling`, `checkUsb`, `checkLayout`, `checkGates`, `audit` and `rubric` unchanged. [`drc.ts`](drc.ts) repeats `inspect.ts`'s PCBWay floor, because `inspect.ts` runs its command when imported.
- Published: the evaluator's output on the board as released. Adapted: the same board after [adapters](defects.ts) that rename parts or pins the evaluator misreads, without touching copper. Defects are injected on the adapted board, so naming false positives can't hide them.
- Each defect names the check it should lower or fail, and is either detected or missed. It is masked when the board already scores 0 on that check. A control either holds or raises a false alarm.

## Defect detection

| Defect                                                | RP2350A Minimal | RP2350B Minimal | Olimex BB48                           |
| ----------------------------------------------------- | --------------- | --------------- | ------------------------------------- |
| QSPI clock segment narrowed to 0.08 mm (DRC)          | 1 → 0.9         | 1 → 0.9         | 1 → 0.9                               |
| GND track from QSPI clock to a ground pad (DRC)       | 1 → 0           | 1 → 0           | 1 → 0                                 |
| Only decoupling cap of a power pin moved 4 mm         | 1 → 0.929       | 0.938 → 0.875   | 0.875 → 0.813                         |
| Half the RP2350 exposed-pad vias removed              | 1 → 0.444       | 1 → 0.444       | 0.556 → 0.222                         |
| Ground pours removed from every layer but the USB one | 0.667 → 0       | 0.333 → 0       | masked: 0 → 0, USB grounded 0.142 → 0 |
| 30 mm stub on D+                                      | 1 → 0.834       | 1 → 0.829       | 1 → 0.713                             |
| USB connector moved 3 mm inboard                      | 1 → 0           | 1 → 0           | 0.5 → 0                               |
| All silkscreen set to 0.6 mm                          | 1 → 0           | 1 → 0           | 0.84 → 0                              |
| Crystal load caps set to 47 pF                        | pass → fail     | pass → fail     | masked: fails already                 |
| BOOTSEL button removed                                | pass → fail     | pass → fail     | pass → fail                           |
| VBUS TVS reversed                                     | pass → fail     | pass → fail     | pass → fail                           |
| VBUS TVS fitted correctly (control)                   | held            | held            | held                                  |

Result: 31 of 33 defects are detected, 2 are masked, none are missed, and all 3 controls hold. Both masked defects are on Olimex, in checks its published board already fails. The grounding measurement still sees the plane removal, and the crystal gate fails because `CRYSTAL_LOAD_PF` lacks the part.

## Evaluator bugs found

These make known-good boards fail for naming reasons. Each was confirmed by an adapter that changes only names.

| Bug                                                       | Effect on the references                                                                                                                                                                                                               | Fix                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `checkCrystal` accepts only `Y` refs                      | The fatal crystal gate fails on both official Raspberry Pi boards, whose crystal is X1, and on Olimex, whose crystal is Q1                                                                                                             | Also accept `X`, or find the crystal by its XIN and XOUT connections and MPN. `Q` alone is ambiguous with transistors |
| `rp2350Pin` reads only plain pin names                    | Olimex's KiCad library lists alternates such as `USB_DP/UART1_TX/…`, notes such as `RUN(RESET#)`, and `QSPI_SSn`, so every RP2350 net resolves to `''`. Routes score 0 of 0 nets, series resistors score 0, and the buttons gate fails | Use the first `/` name, drop a trailing `(…)` and map `QSPI_SSn` to `QSPI_SS`, as `plainPinName` in `defects.ts` does |
| `checkUsb` follows an empty net                           | On published Olimex, ESD scores 1 by crediting RST1, BOOT1, L1, L2, U2 and MICRO_SD1, because every part with an unconnected pad is "on" net `''`                                                                                      | Fail with `CheckError` when the RP2350 USB pin isn't found                                                            |
| `checkButtons` accepts only `SW`, `S`, `K` and `BTN` refs | Olimex's BOOT1 and RST1 fail the fatal buttons gate even though they are wired like Raspberry Pi's: QSPI_CSn → 1k → BOOT1 → GND                                                                                                        | Accept any fitted part with a switch footprint, or add `BOOT`, `RST` and `RESET`                                      |
| `CRYSTAL_LOAD_PF` has one crystal                         | Olimex's ABM8-12.000MHZ-D2Y-T is unknown                                                                                                                                                                                               | Add `['ABM8-12.000MHZ-D2Y-T', 18]`. Its 27 pF caps fall inside 22.5–37.5 pF, so the gate would pass                   |

## Threshold recommendations

Archived runs were read from `runs/*/metrics.json` without changes.

| Threshold                      | Evidence                                                                                                                                                                          | Recommendation                                                                                                            | Archived runs                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `DECOUPLING_MAX_MM = 3.2`      | It sits just above the RP2350A Minimal's worst pin at 3.19 mm, and backplane's 14 distances match that board's exactly. The official RP2350B Minimal has IOVDD pad 76 at 3.63 mm. | Raise to 3.7 mm so both official references pass                                                                          | No change: backplane stays 14/14 and sprocket 9/14, with its failing pins at 4.5–7.1 mm |
| 90% grounded bus, pass or fail | The official RP2350B Minimal's QSPI is 60% grounded on 2 layers. Olimex's USB is 14%, with B.Cu USB over a +3.3V plane.                                                           | Grade each bus as `min(1, grounded / 0.9)`, keeping 90% as full credit. This also unmasks the Olimex plane-removal defect | backplane 0.333 → 0.813, sprocket 0.333 → 0.703; order kept                             |
| 9 RP2350 thermal vias          | Olimex ships 5 and gets 0.556.                                                                                                                                                    | No change: the share is already proportional, and one board isn't enough evidence for a lower count                       | —                                                                                       |
| 0.8 mm silkscreen              | Olimex sizes 12 of 75 texts at 30 mil, which is 0.762 mm, and gets 0.84.                                                                                                          | No change: 0.8 mm is PCBWay's stated minimum, and the deduction is proportional                                           | —                                                                                       |

## Limits

- The object-level defects edit the parsed board, so they test measurement and scoring, not KiCad's file parsing. DRC defects edit the file and go through KiCad.
- KiCad reassigns a track's net from the pads it touches when it loads a board. A short therefore has to join two pads, which is why the DRC short adds a track instead of renaming a net.
- The reversed TVS is a synthetic part, because none of the references has VBUS protection.
- A minimal board has no microSD, so its grounded-bus score tops out at 0.667. The per-bus shares in `results.json` show the measurement itself.
- Olimex's microSD socket sits 2.9 mm inboard. The files don't show whether that is intended.
