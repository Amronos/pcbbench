# PCBWay order notes: Kestrel RP2350, rev 1.0

## Files to upload

| PCBWay asks for | File |
|---|---|
| Gerbers | `kestrel-gerbers.zip` |
| BOM | `kestrel-bom.xlsx` |
| Centroid | `kestrel-centroid-top.csv` and `kestrel-centroid-bottom.csv` |
| Assembly files | `kestrel-assembly-drawing.pdf`, `ASSEMBLY.md` and this file |
| Netlist for electrical test | `kestrel-netlist.ipc` |

## Board settings

| Setting | Value |
|---|---|
| Size | 26 × 78 mm, 1.5 mm corner radius |
| Layers | 4 |
| Material and thickness | FR-4, 1.6 mm |
| Copper | 35 µm (1 oz) finished on all layers |
| Minimum track / space | 0.15 / 0.15 mm |
| Smallest drill | 0.2 mm |
| Finish | ENIG |
| Solder mask / silkscreen | Green / white |
| Vias | Tented on both sides, except the ten below |
| Via-in-pad | 10 vias, resin filled and copper capped |
| Impedance control | Yes, one 90 Ω pair |
| Electrical test | 100% |

## Layers

| Order | File | Use |
|---|---|---|
| 1 | `kestrel-F_Cu.gtl` | Top signals and ground |
| 2 | `kestrel-In1_Cu.g1` | Ground plane |
| 3 | `kestrel-In2_Cu.g2` | 3.3 V plane and power areas |
| 4 | `kestrel-B_Cu.gbl` | Bottom signals and ground |

The design assumes 0.2 mm prepreg, a 1.04 mm core and 0.2 mm prepreg, with a dielectric constant of 4.4.

## Please confirm before production

1. **Stackup.** Send your closest standard 4-layer stackup if it differs from the one above.
2. **USB pair.** Nets USB_D_P and USB_D_N on the top layer: 90 Ω differential, ±10%, referenced to layer 2. The tracks are 0.22 mm wide with a 0.15 mm gap. You may adjust the width to meet the target.
3. **Filled vias.** Fill and cap only the ten vias listed below.
4. **Sourcing.** Buy U7 from Digi-Key (2648-SC1169CT-ND) or Mouser. Ask before substituting any IC, inductor, crystal or connector.
5. **Placement.** Send a photo of the first assembled board, top and bottom, before building the rest.

### Vias to fill and cap

Positions are in mm from the lower-left corner of the board, matching the drill and centroid files.

| Part | Drill | X, Y |
|---|---|---|
| U4 | 0.3 mm | (11.600, 49.200) (14.400, 49.200) (13.000, 47.800) (13.000, 50.600) |
| U4 | 0.3 mm | (12.435, 48.635) (13.565, 48.635) (12.435, 49.765) (13.565, 49.765) |
| U2 | 0.2 mm | (9.900, 19.000) (9.900, 19.800) |

## Assembly settings

| Setting | Value |
|---|---|
| Service | Turnkey: PCBWay supplies all parts |
| Sides | Both. SMD parts are on top only. The bottom has two through-hole headers. |
| Parts per board | 87, across 38 BOM lines |
| Parts to leave off | None |
| Panel | PCBWay's choice. Keep tabs clear of J1, J2, J4, J5 and the antenna end of U7. |
| Firmware loading | None |
