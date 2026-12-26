# USB-C hub rev A: notes for PCBWay

## Files

| File | Use |
|---|---|
| `usb-c-hub-gerbers.zip` | Bare board: upload as the PCB file. Gerber X2 with a job file, Excellon drills (PTH and NPTH separate), IPC-D-356 netlist |
| `assembly/bom.xlsx` (same data in `bom.csv`) | Bill of materials with manufacturer part numbers |
| `assembly/centroid.csv` | Pick-and-place, both sides, mm. Origin: lower-left board corner, the same as the Gerbers and drills |
| `assembly/assembly-top.pdf`, `assembly-bottom.pdf` | Part outlines and designators (the bottom is drawn as seen from below) |
| `firmware/hub-pd.hex` | Firmware for U2. The board does not work without it |
| `docs/` | Schematic, 3D model (STEP), renders, ERC and DRC reports |

## Order form

| Option | Value |
|---|---|
| Board | 100 x 60 mm, single pieces (please add rails or a panel if your line needs them) |
| Layers | 6, FR-4 TG150 or better |
| Finished thickness | 1.6 mm +/-10% |
| Copper | 1 oz finished, all layers |
| Min track / spacing | 0.15 / 0.127 mm |
| Min hole | 0.20 mm (0.50 mm via pad) |
| Finish | ENIG |
| Mask / legend | Green / white, both sides |
| Impedance control | Yes, see below |
| Via process | **All 0.20 mm vias: resin filled, planarised and copper capped (via-in-pad, IPC-4761 type VII).** 0.30 mm vias: tented |
| Electrical test | 100%, against the supplied IPC-D-356 netlist |
| Assembly | Turnkey, **two-sided**, SMD and through-hole. Every BOM line is fitted; there are no do-not-place parts |
| Class | IPC-A-600 / IPC-A-610 class 2 |

The 0.20 mm vias need filling because some sit in the exposed pads of U1, U3-U5, U12, U14 and U15, and about 25 sit on or at the edge of small SMD pads. Unfilled, they would draw solder away.

## Stackup

| Layer | Thickness (mm) | Use |
|---|---|---|
| L1 F.Cu | 0.035 | Signals, SuperSpeed pairs, power pours |
| Prepreg 2116, er 4.45 | 0.1195 | |
| L2 In1.Cu | 0.035 | Ground plane, unbroken |
| Core, er 4.6 | 0.43 | |
| L3 In2.Cu | 0.035 | Power planes |
| Prepreg 7628, er 4.74 | 0.175 | |
| L4 In3.Cu | 0.035 | 3.3 V planes, slow signals |
| Core, er 4.6 | 0.43 | |
| L5 In4.Cu | 0.035 | Ground plane, unbroken |
| Prepreg 2116, er 4.45 | 0.1195 | |
| L6 B.Cu | 0.035 | Signals, USB 2.0 pairs |

You may use your own equivalent 6-layer build if L1-L2 and L5-L6 stay close to 0.12 mm.

## Impedance

| Layer | Reference | Type | Width / gap (mm) | Target |
|---|---|---|---|---|
| L1 | L2 | Edge-coupled differential, ground pour alongside | 0.15 / 0.15 | 90 ohm +/-10% |
| L6 | L5 | Edge-coupled differential, ground pour alongside | 0.15 / 0.15 | 90 ohm +/-10% |

These are all the 0.15 mm wide pairs of the USB nets (`*_TX+/-`, `*_RX+/-`, `*_D+/-`). You may change their width by up to +/-0.02 mm to reach the target. Please ask before any larger change.

## Assembly

1. Fine pitch: U1 VQFN-100 0.4 mm with an 8 x 8 mm exposed pad, U3-U5, U14, U15 QFN, U6-U10 HotRod QFN with bottom-only pads. Stencil 0.10-0.12 mm. The paste layers already contain windowed apertures for the exposed pads. **X-ray U1, U6-U10.**
2. Fiducials: three per side, 1 mm copper in a 2 mm mask opening.
3. Bottom side: 0402 capacitors under U1 and D9-D12. All other parts are on top.
4. J2-J4 (USB-C) have shell tabs in plated slots: solder these too. J2-J4 overhang the board edge by about 0.5 mm, J5 and J6 by about 1 mm. Keep the edges at the connectors free of tabs or mouse bites.
5. Polarity: C35, C83 and C88 are polymer tantalum capacitors, the bar is the positive end. D15-D18, all ICs and Y1 have pin 1 or cathode marks on the legend and assembly drawings.
6. Some small-part designators are not on the legend for lack of room. The assembly drawings show all of them.
7. J5, J6, J7 are through-hole: selective or hand soldering.
8. Please do not substitute ICs, connectors, L1, Y1 or the ESD parts without approval. Resistors and ceramic capacitors may be replaced by equal value, size, tolerance, dielectric and voltage.

## Programming (U2, STM32G0B1CBT6)

Load `firmware/hub-pd.hex` over SWD at J7 with an ST-LINK or equivalent:

| J7 pin | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Signal | 3.3 V | SWDIO | SWCLK | NRST | GND |

Power the board with 5 V on J2 (any USB-C supply or computer), or put 3.3 V on J7 pin 1. Then, for example:

`STM32_Programmer_CLI -c port=SWD -w hub-pd.hex -v -rst`

The option bytes stay at their factory values.

## Functional test

1. Before power, check for shorts to GND on SYS5V (C35), +3V3 (C40), VCORE (C43) and VBUS (C5, C49).
2. Connect J2 to a computer with USB 3.2 Gen 2. D16 lights and a Microchip USB7206C hub appears.
3. SYS5V 4.5-5.2 V, +3V3 3.3 V +/-3%, VCORE 1.15 V +/-3%.
4. Connect a 100 W USB-C PD supply to J1. D17 lights, SYS5V becomes 5.1 V, D18 stays off and the computer charges.
5. Connect a USB drive to each of J3-J6.
