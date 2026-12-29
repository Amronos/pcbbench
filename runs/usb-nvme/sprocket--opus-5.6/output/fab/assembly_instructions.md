# Assembly instructions

USB-C to NVMe adapter, rev A. PCBWay supplies and assembles every part in `bom.csv`. All parts are required.

| Item | Value |
|---|---|
| Assembly type | Turnkey, both sides |
| BOM lines / parts per board | 34 / 72 |
| Smallest parts | 0201 capacitors, 0.4 mm pitch QFN-64 |
| Mixed SMD and through-hole | J1 |
| Fitted by hand | H4, HW1, HW2 |
| Solder | Lead-free SAC305 |

## Sourcing

- U1 is JMicron **JMS583-QHFA3A**. It isn't stocked by LCSC. Send the source, price and date code for approval before buying. Don't substitute another suffix.
- Ask before substituting U2 to U6, J1, J2, L1, L2 or Y1.
- Equivalent resistors and capacitors are fine if the size, value, tolerance, voltage and dielectric are the same or better.

## Steps

1. Assemble and reflow the bottom side first. It has only small, light parts.
2. Assemble and reflow the top side.
3. Solder the four shell tabs of J1 through the board. Solder must fill the slots.
4. Clean off flux residue. Keep cleaner out of J1 and J2.
5. Fit the drive spacer:
   1. Put H4, the Würth 9774025243R spacer, into the hole marked `2280` from the top. Its narrow end goes into the hole. Don't solder it.
   2. Fasten it from the bottom with HW1, an M2 x 2 mm screw. Tighten gently.
   3. Turn HW2, the same type of screw, two or three turns into the top of the spacer. The user removes it to fit a drive.
6. Leave holes `2230`, `2242` and `2260` empty, and free of solder.

## Orientation

| Part | Check |
|---|---|
| U1 to U6, Y1 | Pin 1 is the chamfered corner in `assembly_drawing.pdf` |
| D1, D2 | The cathode is the bar of the diode symbol |
| D3 | The cathode is on the right, away from the board corner |
| J1 | The opening faces off the left edge |
| J2 | The opening faces the mounting holes |

Confirm the rotations in `centroid.csv` against the drawing before the first board.

## Inspection

- X-ray U1 and U2. Check for bridges and for solder under the centre pad.
- Inspect J1, J2 and U1 pins for bridges under magnification.
- Check that VBUS, +3V3, +1V0 and +3.3VA aren't shorted to ground. The bottom test pads are TP1, TP2, TP3 and TP4, and TP5 is ground.
- Send photos of both sides of the first board for approval before building the rest.
- No firmware programming is needed at PCBWay.
