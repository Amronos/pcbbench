# USB-C to NVMe SSD adapter

A 123 x 30 mm board that connects one M.2 Key M NVMe SSD (2230, 2242, 2260 or 2280) to a USB-C port at up to 10 Gb/s.
It is powered only from the USB port.

![Top](images/top.png)
![Bottom](images/bottom.png)

J2 and L1 have no 3D model in KiCad's library, so the render shows only their pads.

**Status:** the design is complete and passes KiCad's checks. No prototype has been built.
Settle these three points before you order:

1. **Supply of the bridge chip (U1, JMS583).** LCSC listed it with zero stock on 2026-12-28. PCBWay must find it through a broker, or you must send it to them.
2. **Firmware for U3.** The flash chip arrives blank and the firmware belongs to JMicron. I can't supply it. See [Firmware](#firmware).
3. **CC resistors R1 and R2.** JMicron's documents don't say clearly whether these are needed. See [Points to review](#points-to-review).

## Files

| Path | Content |
|---|---|
| `NVMe_Adapter.kicad_pro`, `.kicad_sch`, `.kicad_pcb` | KiCad 11 project |
| `lib/` | Project symbols and footprints |
| `fab/NVMe_Adapter-gerbers.zip` | Gerbers, drills, IPC-D-356 netlist |
| `fab/NVMe_Adapter-BOM.csv`, `-centroid.csv` | BOM (35 lines, 73 parts) and placements (69) |
| `fab/NVMe_Adapter-assembly-*.pdf`, `-schematic.pdf` | Drawings |
| `fab/PCBWay-fab-and-assembly-notes.md` | Order settings, stackup, impedance, assembly steps, questions for PCBWay, electrical test. **Send this with the order** |

## How it works

```
USB-C J1 -- ESD D1-D3 -- JMS583 U1 -- PCIe Gen3 x2 -- M.2 socket J2
    |                       |
    |                       +-- SPI flash U3, 25 MHz crystal, ACT LED D5
    +-- VBUS 5 V --+-- U1 on-chip regulators: 1.0 V and 3.3 V (bridge only)
                   +-- TPS62130 buck U2: 3.31 V, 3 A --> SSD, flash, LEDs
```

| Item | Value |
|---|---|
| USB | USB 3.2 Gen 2 (10 Gb/s), both plug orientations; also USB 2.0 |
| SSD | NVMe only (no SATA), PCIe Gen3, 2 lanes |
| Input | 5 V from USB-C, no Power Delivery |
| D5 "ACT" | Bridge activity output |
| D6 "SSD" | The SSD's own LED signal (M.2 pin 10); stays dark on drives without it |

## Using it

- The standoff is fitted at 2280. For another length, undo the bottom screw and washer and move the standoff to the marked hole.
- Remove the top screw, insert the SSD at an angle, press it down and refit the screw.
- Use a port rated for 1.5 A or 3 A with power-hungry SSDs. A basic USB 3 port guarantees only 900 mA (4.5 W), and a fast SSD can exceed that when writing.
- The board has no heatsink. Long writes may make the SSD slow down.

## Key design decisions

| Decision | Reason |
|---|---|
| **JMS583** bridge | It has a full public datasheet, a built-in USB-C orientation switch and its own regulators. Its pins line up with both connectors, so the fast pairs need no layer changes. The generic ASM2362 and RTL9210B listings on LCSC were also out of stock |
| **TPS62130, 3 A** for the SSD | M.2 SSDs can draw up to about 3 A in peaks. 5 ms soft start limits the inrush current |
| **6 layers** | Every fast pair runs on the top layer over an unbroken ground plane. Power has its own layer |
| **All fast pairs on L1** | USB: 90 ohm, 0.16 mm track, 0.155 mm gap. PCIe: 85 ohm, 0.18 / 0.15 mm |
| **ESD parts** | TPD4E02B04 (0.25 pF) on the 10 Gb/s pairs, TPD4E05U06 on CC and D+/D-, SMF5.0A on VBUS |
| **Two activity LEDs** | The datasheet names GPIO4 as the LED pin but gives no polarity. D5 should blink on activity either way; only its idle state (on or off) may differ. D6 is a second source |
| **Clamped, movable standoff** | One standoff serves four lengths. It isn't soldered, because a soldered one could not be moved and would sit under longer drives |
| **4.2 mm M.2 socket** | Leaves about 2.5 mm under the SSD, enough for double-sided drives. No parts are placed below the drive beyond the capacitors next to the socket (0.9 mm or lower) |
| **Parts on both sides** | The bridge's decoupling capacitors sit directly beneath it |

## Points to review

| # | Point | What to do |
|---|---|---|
| 1 | **R1/R2 (5.1 kohm on CC).** JMicron's brief says no extra parts are needed for Type-C; the datasheet describes CC1/CC2 only as voltage detection inputs. I fitted them because a USB-C port gives no power without them. If the chip also has internal ones, the port should still connect, but the bridge may misread the available current | Ask JMicron. If internal ones are confirmed, leave R1 and R2 out |
| 2 | **MODE0/MODE1 (GPIO11/10)** aren't explained in the datasheet. Left open on their internal pull-ups | Compare with JMicron's reference schematic, which I could not get |
| 3 | **1.0 V output capacitors.** The datasheet gives the inductor (4.7 uH) but not the capacitor. I used 2 x 10 uF | Same reference schematic |
| 4 | **J1 position.** The connector overhangs the edge by about 0.8 mm. I could not open Amphenol's drawing | Compare the footprint and overhang with the drawing |
| 5 | **M.2 hole distance.** 78.25 mm from the socket pegs to the 2280 hole. Three secondary sources agree, but I could not open TE's customer drawing | Compare with the drawing |
| 6 | **HW1 standoff thread.** I could not confirm that it is open at the spigot end, which the bottom screw needs | Check the Würth drawing or a sample |
| 7 | **Flash type.** W25X10CL (1 Mbit) has not been checked against JMicron's supported list | Ask with the firmware |

## Firmware

U3 is blank after assembly. The bridge has a mask ROM, but I found no confirmation that the board will appear on USB
with an empty flash. Options, best first:

1. Get the JMS583 A3 firmware from JMicron or your chip supplier, and have PCBWay program U3 before placement.
2. Program over USB with JMicron's production tool. This works only if the blank board appears on USB.
3. Program U3 on the board with an SOIC-8 clip. 3.3 V must be present and TP7 (RST) held to ground.

## Checks

| Check | Result |
|---|---|
| Schematic ERC | 0 errors, 2 warnings. Both are U3's WP# and HOLD# pins tied to 3.3 V, which is intended |
| PCB DRC, connections, schematic match | 0 violations, 0 unconnected, 0 differences |
| Netlist against the design table | 309 of 309 pin connections match |
| Pair length difference | USB: 0.2 mm or less. PCIe: 0.01 mm or less |
| 3.3 V drop on the power layer at 3 A | 27 mV calculated (1 oz copper) |
| VBUS drop on the power layer at 3 A | 7 mV calculated |
| Impedance | Calculated with my own 2D solver: 90.1 ohm at 0.16/0.15 mm, 85.7 ohm at 0.18/0.15 mm. The USB gap in the layout is 0.155 mm, which I did not solve separately. PCBWay's impedance control has the final say |
| Fab files | BOM and placement list match; drill count matches the board; mask, paste and drawings inspected by eye |

**Not done:** signal integrity simulation, thermal analysis, USB compliance testing, any hardware test.

The stackup uses PCBWay's 2116, 7628 and core values. The layer thicknesses for 6 layers came from a third-party copy
of their table, so PCBWay should confirm them. Part numbers and stock were read on 2026-12-28.

## Sources

JMicron JMS583 datasheet PDS-17001 rev 1.0 and product brief; TI datasheets for TPS62130, TPD4E02B04 and TPD4E05U06;
TE M.2 connector documents; KiCad standard libraries. The schematic, placement and routing are my own; no existing board was copied or adapted.
