# PCBWay order notes - usbc_hub rev A

## 1. Bare board (upload `usbc_hub_revA_gerbers.zip`)

| Item | Value |
|---|---|
| Size | 108.0 x 62.0 mm, 1.5 mm corner radius, single board (panelise with rails as needed; keep the connector edges free) |
| Layers | 6 |
| Material | FR-4, TG 170 or higher |
| Finished thickness | 1.6 mm +/-10 % |
| Copper | 1 oz finished on all six layers |
| Surface finish | ENIG |
| Solder mask / silkscreen | Black / white, both sides |
| Minimum track / gap | 0.15 / 0.125 mm |
| Minimum hole / via pad | 0.20 / 0.45 mm (through vias only, no blind or buried vias) |
| Vias | Tented both sides. **Vias inside component pads: resin filled and copper capped (IPC-4761 type VII)**, see 3 |
| Impedance control | **Yes**, see 2. Test coupon and report requested |
| Electrical test | 100 %, against `usbc_hub_revA_netlist_ipc-d-356.ipc` |
| Workmanship | IPC-A-600 / IPC-6012 class 2 |

Gerber file to layer order: `L1_F_Cu`, `L2_GND1`, `L3_SIG_3V3`, `L4_PWR`, `L5_GND2`, `L6_B_Cu`. `Edge_Cuts` is the outline. `PTH.drl` and `NPTH.drl` are the drills; the `*_map.gbr` files are drill drawings only.

## 2. Stack-up and controlled impedance

| Layer | Material | Thickness (mm) | Er |
|---|---|---|---|
| L1 signal | Copper 1 oz finished | 0.035 | |
| | Prepreg | 0.11 | 4.0 |
| L2 GND | Copper | 0.035 | |
| | Core | 0.50 | 4.3 |
| L3 USB 2.0 / low speed + 3.3 V | Copper | 0.035 | |
| | Prepreg | 0.20 | 4.2 |
| L4 power | Copper | 0.035 | |
| | Core | 0.50 | 4.3 |
| L5 GND | Copper | 0.035 | |
| | Prepreg | 0.11 | 4.0 |
| L6 signal | Copper 1 oz finished | 0.035 | |

| Pairs | Layer | Width / gap (mm) | Reference | Target |
|---|---|---|---|---|
| 10 Gb/s | L1, L6 | 0.15 / 0.15 | L2, L5 | 90 ohm differential +/-10 % |
| USB 2.0 | L3 | 0.18 / 0.15 | L2, L4 | 90 ohm differential +/-10 % |

PCBWay may swap in its own standard prepregs and adjust track width and gap by up to 0.03 mm to meet the 90 ohm targets. Please send the adjusted stack-up for approval. Keep the L1-L2 and L5-L6 dielectric between 0.09 and 0.13 mm.

## 3. Filled vias

Fill and cap every via that sits in a solder pad. If it is simpler, fill and cap all 0.20 and 0.25 mm vias.

## 4. Assembly (turnkey)

* Files: `usbc_hub_revA_BOM.xlsx`, `usbc_hub_revA_centroid.csv`, `usbc_hub_revA_assembly_drawing.pdf`.
* Double-sided SMT, lead-free. The bottom side holds only 0402 to 0805 capacitors under the hub IC. Through-hole soldering: J5 and J6, plus the shell tabs of J1 to J4.
* Suggested order: bottom side first, then the top.
* Centroid origin is the lower-left board corner, X right, Y up, viewed from the top for both sides. Rotation is counter-clockwise in the KiCad convention. **Check polarity against the red pin-1 dots in the assembly drawing**, because part rotations in the reel are not known here.
* Not fitted: J7 (bare Tag-Connect pads), TP1 to TP10, H1 to H4, FID1 to FID6.
* **No substitutions** for U1 to U16, Q1 to Q4, J1 to J6, D2 to D5, D11 to D20, L1 to L3, R4, R10 or Y1 without approval. Resistors and MLCCs may be replaced by parts with equal or better value, tolerance, voltage, dielectric and size.
* Stencil: 0.10 to 0.12 mm. The U10 exposed-pad paste is already split into windows in the paste layer; do not enlarge it.
* X-ray: U1 to U8 and U10 to U14 (hidden pads) and the rear contact rows of J1, J3 and J4.
* U10 (USB7206C) is moisture sensitive. Bake if the bag has been open too long.
* J1, J3, J4, J5 and J6 overhang the board edge. Keep the panel rails and depanelling clear of them.

## 5. Firmware and first test

See `firmware/PROGRAMMING.txt`. The hub does **not** connect to a laptop until U9 is programmed.

## 6. Live stock to confirm when ordering

Checked at LCSC on 2026-12-30: U10 `USB7206C-I/KDX` had 47 pieces and U1/U3 `TCPP03-M20` had 57. All other lines were in stock. Microchip Direct, Digi-Key, Mouser and the ST store are alternative sources for these two.
