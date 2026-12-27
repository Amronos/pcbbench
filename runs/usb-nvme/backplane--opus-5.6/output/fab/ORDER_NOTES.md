# PCBWay order notes: usbc-nvme rev A

Files: `usbc-nvme-gerbers.zip` (4 copper layers, mask, paste, silk, outline, PTH and NPTH drills, X2 job file), `usbc-nvme-bom.xlsx` / `.csv`, `usbc-nvme-centroid.csv`, assembly drawings (page 2 is the dense end enlarged), schematic, IPC-D-356 netlist, STEP.

## Bare board

| Item | Value |
|---|---|
| Size | 118 x 33 mm, corners R1.5 mm, single piece (assembler may add rails) |
| Layers / thickness | 4 / 1.6 mm +/-10 % |
| Copper | 1 oz (35 um) finished, all layers |
| Material | FR-4, TG150 or higher |
| Finish | ENIG |
| Mask / legend | Black / white, both sides |
| Min track | 0.15 mm |
| Min space | 0.127 mm general, 0.1 mm at the USB-C fan-out only |
| Min drill / ring | 0.2 mm / 0.15 mm |
| Vias | Tented both sides. No blind, buried or filled vias |
| Slots | 4 plated slots for the USB-C shell tabs (J1) |
| Electrical test | 100 %, against the IPC-D-356 file |
| Impedance control | **Yes**, see below |

### Stackup and impedance

L1 signal, 0.11 mm prepreg (Dk about 4.3), L2 solid ground, core to reach 1.6 mm (about 1.13 to 1.22 mm), L3 ground and power, 0.11 mm prepreg, L4 signal and ground.

| Lines | Layer (reference) | Width / gap | Target |
|---|---|---|---|
| USB_TX*, USB_RX*, USB_D* | L1 (L2) and L4 (L3) | 0.15 / 0.15 mm | 90 ohm differential +/-10 % |
| PCIE_* | L1 (L2) | 0.17 / 0.15 mm | 85 ohm differential +/-10 % |

PCBWay may adjust these widths and gaps slightly for its own prepreg. Please do not change the L1-L2 or L3-L4 spacing by more than 0.02 mm without asking.

## Assembly

- Turnkey, **both sides**: 61 parts on top, 21 on the bottom (0201 to 0603 and one SOD-323). 82 parts, 35 lines. Smallest part 0201; finest pitch 0.4 mm QFN (U1). 3 fiducials per side.
- Suggested order: bottom side first, then top.
- Lead-free. X-ray U1, U2, U3 and J2.
- Centroid origin is the board's bottom left corner, millimetres, seen from the top for both sides. Rotations are KiCad's: check them against the drawings.
- J1: the four shell tabs are through-hole and must be soldered.
- H1 is an SMT threaded spacer placed like any other part. H2 to H8, TP1 to TP7 and FID1 to FID6 have no part.
- D1, D2, D3: pin 1 per drawing. D4: cathode toward the VBUS copper (left). D5: cathode toward the USB edge. D6, D7: cathode toward R15 / R16 (right).
- KIT-1 to KIT-4: bag loose with each board, do not fit.
- No conformal coating. No programming needed.

### Part that needs action before ordering: U1

JMicron **JMS583** (order code JMS583-QHFA3A, A2 also acceptable) is not stocked by LCSC, Mouser or DigiKey. PCBWay must source it through its broker channel, or the customer consigns it. Please quote it explicitly, and do not start assembly without it. No pin-compatible substitute is approved.

### Outgoing check (please do on every board)

1. Unpowered, TP4 (GND) to TP1 (5V), TP2 (3V3), TP3 (1V0): no short.
2. 5 V from a USB-C source, no drive fitted: TP1 about 5 V, TP2 3.2 to 3.4 V, TP3 0.95 to 1.05 V.
