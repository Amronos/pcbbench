# NVMe_Adapter rev 1.0: fabrication and assembly notes for PCBWay

## 1. Files

| File | Use |
|---|---|
| `NVMe_Adapter-gerbers.zip` | Gerber X2 (6 copper, mask, paste, silk, outline), Excellon drills (plated and non-plated separate), drill maps, job file, IPC-D-356 netlist |
| `NVMe_Adapter-BOM.csv` | Bill of materials, 35 lines, 73 parts |
| `NVMe_Adapter-centroid.csv` | Pick-and-place, 69 placements (50 top, 19 bottom) |
| `NVMe_Adapter-assembly-top.pdf`, `-bottom.pdf` | Reference, pin 1 and polarity drawings, standoff section |
| `NVMe_Adapter-schematic.pdf` | Reference |

Gerbers, drills and centroid share one origin: the lower-left board corner, millimetres, Y up.
Bottom-side X is **not** mirrored. Rotations follow the KiCad convention. Check them against the
assembly drawings; if they disagree, the drawings are correct.

## 2. PCB order settings

| Setting | Value |
|---|---|
| Size | 123 x 30 mm, single pieces. Add panel rails if assembly needs them; keep J1's overhanging edge (left) clear |
| Layers / thickness | 6 / 1.6 mm |
| Material | FR-4, TG 150 or higher |
| Copper | 1 oz finished outer, **1 oz inner** |
| Min track / space | 0.15 / 0.115 mm |
| Min hole | 0.2 mm (via 0.45 / 0.2 mm) |
| Finish | ENIG |
| Mask / silk | Green / white |
| Vias | Tented both sides. Via-in-pad only in the U1 and U2 ground pads; no filling required |
| Impedance control | **Yes**, see section 3 |
| Edge plating, castellations, gold fingers | None |
| Electrical test | 100 %, against the IPC-D-356 netlist |
| Order number | Print at the `WayWayWay` text on the bottom silkscreen |

## 3. Stackup and impedance

| Layer | Use | Thickness (mm) | Dk |
|---|---|---|---|
| L1 F.Cu | Signal + GND | 0.035 | |
| prepreg 2116 | | 0.1195 | 4.45 |
| L2 In1.Cu | GND | 0.035 | |
| core | | 0.43 | 4.6 |
| L3 In2.Cu | 3V3 / VBUS / 1V0 | 0.035 | |
| prepreg 7628 | | 0.175 | 4.74 |
| L4 In3.Cu | GND + a few slow signals | 0.035 | |
| core | | 0.43 | 4.6 |
| L5 In4.Cu | GND | 0.035 | |
| prepreg 2116 | | 0.1195 | 4.45 |
| L6 B.Cu | Slow signals + GND | 0.035 | |

| Nets | Layer | Reference | Width / gap (mm) | Target |
|---|---|---|---|---|
| `USB_*`, `U_TX*` pairs | L1 | L2 | 0.16 / 0.155 | 90 ohm diff, +/-10 % |
| `PCIE_*`, `U_PTX*`, `REFCLK_*` pairs | L1 | L2 | 0.18 / 0.15 | 85 ohm diff, +/-10 % |

You may adjust trace width, gap and dielectric thickness to meet the targets with your own material.
Please send any change of layer order or total thickness for approval.

## 4. Assembly

- SMT on **both sides**. Assemble the bottom first (19 small parts), then the top. Lead-free.
- **U1** and **U2** have soldered ground pads. X-ray them after reflow.
- **J1** overhangs the left board edge by about 0.8 mm. Its shell tabs are through-hole; make sure they are filled with solder.
- **J2** has two locating pegs.
- **HW1 to HW4 are mechanical parts, fitted by hand after reflow and cleaning. Do not solder them.**
  1. Put the HW1 spigot into hole **H4** (marked 2280) from the top.
  2. From the bottom, fit washer HW4 and screw HW2 into HW1. Hand tight, about 0.15 N.m.
  3. Put screw HW3 into HW1 from the top, finger tight.
- H1, H2, H3 and H5 to H8, test pads and fiducials stay empty.
- No SSD is supplied or fitted.

## 5. Please confirm before production

1. **U1, JMicron JMS583-QHFA3A.** LCSC showed zero stock on 2026-12-28. Please quote it through your brokers,
   with source and date code. If you cannot get it, contact the customer to consign it. **Do not substitute.**
2. **U3, firmware.** U3 ships blank. If the customer supplies a firmware file, program U3 before placement and quote that service.
   Without a file, fit U3 blank.
3. **J1, USB connector.** Check the land pattern and edge position against the drawing of the received part.
4. **HW1, standoff.** Check that its M2 thread is open at the spigot end; HW2 needs this. If it is not, stop and ask.
5. **D5, D6.** LCSC had 26 pieces on 2026-12-28. Any green 0603 LED with the same polarity marking is acceptable.

## 6. Test after assembly

No SSD or firmware is needed for these. Supply 5 V, current limit 500 mA, through J1 (VBUS and GND):

| Check | Expected |
|---|---|
| Before power: VBUS, TP3, TP4, TP5 to TP6 (GND) | No short |
| TP3 (3V3) | 3.2 to 3.4 V |
| TP4 (3VA) | 3.1 to 3.5 V |
| TP5 (1V0) | 0.95 to 1.1 V |

TP5 comes from U1's own regulator. If only TP5 is wrong, check the soldering of U1 and L2.
