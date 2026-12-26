# Order and assembly instructions

Board: `rp2350-devboard` rev 1.0. Service: PCB fabrication plus turnkey assembly by PCBWay.

## Files

| Upload as | File |
|---|---|
| Gerber and drill | `rp2350-devboard-gerbers.zip` |
| BOM | `rp2350-devboard-bom.xlsx` |
| Centroid | `rp2350-devboard-centroid.csv` |
| Assembly drawing | `rp2350-devboard-assembly-top.pdf` |
| Reference | `rp2350-devboard-schematic.pdf`, `rp2350-devboard-ipc-d-356.ipc` (test netlist) |

`gerbers/` holds the same files as the zip. Gerbers, drills and centroid share one origin at the bottom-left board corner, in millimeters.

## PCB order settings

| Setting | Value |
|---|---|
| Size | 56 × 80 mm |
| Layers | 4: L1 signal, L2 GND, L3 +3V3, L4 signal |
| Material, thickness | FR-4, 1.6 mm, standard 7628 stackup |
| Copper | 1 oz outer, 1 oz inner |
| Minimum track and spacing | 5/5 mil |
| Minimum hole | 0.2 mm |
| Finish | ENIG |
| Solder mask, silkscreen | Any mask color, green recommended for the fine-pitch mask bridges. White silkscreen. |
| Vias | Tented |
| Controlled impedance | Not required |
| Electrical test | 100 % |

## Assembly order settings

| Setting | Value |
|---|---|
| Type | Turnkey, one side (top) |
| Unique parts | 39 |
| SMD placements | 84, including J1, which also has through-hole shell tabs |
| Through-hole parts | 3: J2, J6, J7 |
| Solder | Lead-free |
| Do not populate | None |
| Firmware loading | None |

## Panel

PCBWay may panelize with tab routing and rails along the two long edges.
The J1 and J3 openings are at the bottom edge, so keep tabs off that edge.
J2, J4, J6, J7 and U7 have bodies within 2.5 mm of the board edge.

## Placement points to check

1. L2 is a polarized inductor. Its dot goes to the silkscreen dot, at the right end.
2. U1 is rotated 180°. Pin 1 is at the lower right.
3. D1 cathode is at the left.
4. D2 pin 1 is at the chamfered corner, upper left.
5. U7 is a castellated module. Its antenna end faces the top board edge.
6. U1, U3, U4 and U6 have hidden or bottom-only joints. X-ray them on the first boards.
7. Fit J2, J6 and J7 after reflow, from the top side.
8. U1, U7 and D2 are moisture sensitive. Follow the dry-pack label before reflow.

Send a photo of the first assembled board for approval before building the rest.
Rotations use KiCad's convention, counter-clockwise from the library orientation. If the centroid and the assembly drawing disagree, follow the drawing and ask.

## Bring-up after delivery

1. With nothing connected, check that VBUS, VSYS and 3V3 are not shorted to GND.
2. Power USB-C from a supply limited to 200 mA. Expect 4.4 V on VSYS and 3.3 V on 3V3.
3. Connect to a computer. A blank board appears as an `RP2350` drive. If it does not, hold BOOT and tap RUN.
4. Load a test program for flash, PSRAM, radio scan, SD card, I²C and RGB LED.
5. Check the battery plug's polarity against the `+` and `−` marks, then connect the battery. CHG lights while it charges.
6. Unplug USB and confirm the board keeps running.
