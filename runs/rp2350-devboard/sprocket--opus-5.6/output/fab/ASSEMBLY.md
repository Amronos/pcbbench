# Assembly instructions: Kestrel RP2350, rev 1.0

Use `kestrel-assembly-drawing.pdf` for part locations. The board has no reference designators on its silkscreen.

## Order of work

1. Fit and reflow all top-side SMD parts, including J1. Use a lead-free profile.
2. Solder the four shell tabs of J1 if reflow did not fill them.
3. Insert J6 and J7 from the **bottom**, long pins pointing down. Solder them on the top side.
4. Clean flux from around U7, Y1 and J1. Do not immerse the board, SW1, SW2 or the connectors.
5. Inspect. X-ray U2, U4 and U6, whose center pads are hidden.

## Parts with a direction

| Part | How to orient it |
|---|---|
| L2 | **Marked end toward the silkscreen dot.** The part works only one way round. |
| D1 | Cathode at the closed end of the silkscreen outline |
| D2 | Pin 1 at the cut corner of the outline |
| U1, U2, U3, U4, U5, U6, Q1, Q2 | Pin 1 at the silkscreen triangle |
| U7 | Pin 1 at the silkscreen dot, antenna at the board edge |
| J1, J2, J4, J5 | Opening faces the board edge |
| J3 | Opening faces up |

## Handling

- D2 is rated MSL 5a. Bake it before reflow if its bag has been open for more than 24 hours.
- Follow the moisture label on the bag for U2 to U7.
- Keep glue, labels and conformal coating off the antenna end of U7.

## First power-up test

Run this without a battery first. A new board has empty flash, so it starts in USB boot mode.

| Step | Expected result |
|---|---|
| Measure 3V3, VSYS and VBUS to GND, unpowered | No short circuit |
| Connect USB-C to a computer | VBUS about 5 V, VSYS about 4.5 V, 3V3 between 3.2 V and 3.4 V |
| Look at the computer | A USB drive named RP2350 appears |
| Press RST while holding BOOT | The drive disconnects and returns |
| Look at the red LED | It may blink with no battery connected. This is normal. |
| Check battery polarity against the + and − marks, then connect it | The red LED stays on while the cell charges |
| Unplug USB | 3V3 stays between 3.2 V and 3.4 V |

Stop if any part gets hot or 3V3 is out of range.
