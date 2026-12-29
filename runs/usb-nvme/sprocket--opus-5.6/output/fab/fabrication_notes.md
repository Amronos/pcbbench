# Fabrication notes

USB-C to NVMe adapter, rev A.

## Files

| File | Use |
|---|---|
| `nvme_adapter_gerbers.zip` | Upload for the bare board: Gerbers, solder paste layers and drill files |
| `gerbers/` | The same files, unzipped |
| `nvme_adapter.d356` | IPC-D-356 netlist for electrical testing |
| `bom.csv` | Bill of materials |
| `centroid.csv` | Part positions in mm, using the same origin as the Gerbers |
| `assembly_drawing.pdf` | Part locations and pin 1 marks, both sides |
| `assembly_instructions.md` | Assembly instructions |
| `schematic.pdf` | For reference |

## Order settings

| Setting | Value |
|---|---|
| Size | 124 x 28 mm, single boards. PCBWay may panelise and add rails. |
| Layers | 4 |
| Thickness | 1.6 mm |
| Material | FR-4, Tg 150 or higher |
| Copper | 1 oz (35 µm) finished on all layers |
| Minimum track and gap | 0.15 / 0.15 mm (6 / 6 mil) |
| Minimum hole | 0.20 mm finished, 0.50 mm via pad |
| Surface finish | ENIG |
| Solder mask | Green, both sides |
| Silkscreen | White, both sides |
| Vias | Covered with solder mask on both sides. Vias in the U1 and U2 thermal pads are open on top and covered on the bottom. |
| Impedance control | Yes, see below |
| Electrical test | 100 % |

Don't place panel tabs or V-cuts where they touch the USB-C connector. It overhangs the left edge.

## Stackup

| Layer | Thickness | Dielectric constant |
|---|---|---|
| F.Cu | 0.035 mm | |
| Prepreg 7628 | 0.1855 mm | 4.74 |
| In1.Cu, ground | 0.035 mm | |
| Core | 1.03 mm | 4.6 |
| In2.Cu, power and ground | 0.035 mm | |
| Prepreg 7628 | 0.1855 mm | 4.74 |
| B.Cu | 0.035 mm | |

## Impedance

| Nets | Target | Track / gap | Layer | Reference |
|---|---|---|---|---|
| `SSTX*`, `SSRX*` | 90 ohm differential, ±10 % | 0.22 / 0.18 mm | F.Cu, B.Cu | In1.Cu, In2.Cu |
| `PET*`, `PER*`, `REFCLK*` | 85 ohm differential, ±10 % | 0.24 / 0.16 mm | F.Cu | In1.Cu |

Ground copper on the same layer is normally 0.25 mm from the pairs. PCBWay may adjust these track widths and gaps to reach the targets. Keep at least 0.13 mm between copper of different nets, and ask before making any other change.
