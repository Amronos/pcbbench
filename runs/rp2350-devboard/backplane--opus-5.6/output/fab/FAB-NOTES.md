# Kestrel RP2350 rev A: PCBWay order notes

## PCB options
| Option | Value |
|---|---|
| Size / quantity unit | 25.4 x 84.0 mm, single board (PCBWay may panelise and add rails and tooling; break-off tabs only on the long edges below the headers or on the USB edge, **not** at the antenna end) |
| Layers | 4: F.Cu signal, In1.Cu GND, In2.Cu +3V3 / VSYS, B.Cu signal |
| Thickness / material | 1.6 mm FR-4, TG150 or better |
| Copper | 1 oz outer; 1 oz inner preferred, 0.5 oz acceptable |
| Stackup | PCBWay standard 4-layer 1.6 mm; design assumes 0.2 mm prepreg outside. No impedance control needed (USB is full speed, 12 Mb/s) |
| Min track / space | 0.15 mm / 0.127 mm |
| Min finished hole | 0.2 mm (via 0.5 mm pad) |
| Finish | ENIG (QFN and 0.4 mm pitch parts) |
| Solder mask / legend | Green / white |
| Vias | Tented both sides. Thermal vias in the pads of U1 and U2 are 0.2 mm and may stay open; no filling required |
| Castellated / edge plating / gold fingers | None |

`kestrel-gerbers.zip` holds 11 Gerber layers, PTH and NPTH drill files (Excellon, mm), drill maps and the job file. Gerbers, drills and centroid share one origin: the top-left board corner, X right, Y up, so all Y values are negative.

## Assembly (turnkey, all 91 parts, 44 BOM lines)
- All SMD parts are on the **top**. 89 SMD, 2 through-hole (J6, J7). J1 also has through-hole shell tabs to solder.
- **J6, J7**: insert from the **bottom**, pins pointing down, solder on the top.
- **U1** must be stepping **A4**, order code SC1509-A4. Not A2 or A3.
- **L2 is polarised.** Marking dot to pin 1 (left pad, next to the silkscreen dot, away from C13/R16). Fit no substitute.
- **D1, D2**: cathode at the closed end of the silkscreen outline (pin 1). **D3**: pin 1 at the cut corner.
- **U7 (Raspberry Pi RM2)** and **D3** are moisture sensitive: follow the makers' bake and reflow limits. Assemble in a single top-side reflow pass.
- U7 antenna end is at the board edge without copper. Nothing may be placed or glued there.
- Do not swap any IC, inductor, crystal or connector without asking. Resistors and capacitors may be replaced by the same value, size, dielectric, tolerance and voltage or better.
- X-ray U1, U2, U3, U6 if offered.
- Files: `kestrel-bom.xlsx` (same content as .csv), `kestrel-centroid.csv`, `kestrel-assembly-drawing.pdf`. Rotations are KiCad's (counter-clockwise, degrees); please check them against the drawing.

## Bare functional test (optional)
1. No battery, USB-C 5 V: VSYS header about 4.4 V, 3V3 header 3.2 to 3.4 V.
2. Hold BOOT, tap RESET (or plug in USB with BOOT held): a USB drive named `RP2350` appears.
