# USB-C to NVMe adapter

A bus-powered board that connects an M.2 NVMe SSD to a computer over USB 3.2 Gen 2 (10 Gb/s). Every part is chosen for PCBWay to fabricate, source and assemble.

![Top](images/top.png)

| | |
|---|---|
| Status | Rev A. Design checks pass. No board has been built or tested. |
| USB | USB-C receptacle, 10 Gb/s, works in both plug orientations |
| Drive | M.2 key M, NVMe, 2230, 2242, 2260 and 2280. PCIe Gen3 x2. SATA drives don't work. |
| Bridge | JMicron JMS583-QHFA3A |
| Drive supply | 3.33 V, 3 A, from USB VBUS |
| Board | 124 x 28 mm, 4 layers, 1.6 mm, parts on both sides |

## Read this before ordering

1. **The bridge needs special sourcing.** JMS583-QHFA3A isn't stocked by LCSC or JLCPCB. PCBWay must buy it from a broker. Get its price, stock and date code confirmed before approving the order.
2. **The firmware is unproven on this board.** The `A3` in the part number is the version of the chip's internal mask ROM. The datasheet doesn't say whether that ROM alone runs an NVMe drive. The board has a 4 Mbit flash (U3) for vendor firmware, and it ships blank.
3. **Build two to five boards first.** Test them with the steps under [First power-up](#first-power-up).

## Block diagram

```mermaid
flowchart LR
  J1[USB-C J1] -->|"10 Gb/s pairs, both orientations"| ESD[ESD U4 to U6] --> U1[JMS583 U1]
  U1 -->|"PCIe Gen3 x2"| J2[M.2 socket J2]
  J1 -->|"VBUS 5 V"| U2[TPS62130 U2] -->|"3.33 V, 3 A"| J2
  J1 -->|"VBUS through 1 ohm"| U1
  U3[Flash U3] --- U1
  U1 --> D3[Activity LED D3]
```

The [schematic](fab/schematic.pdf) shows the full circuit.

## Design decisions

| Decision | Reason |
|---|---|
| JMS583 bridge | A full datasheet is available. The chip includes the 1.0 V converter, the 3.3 V regulator, the USB-C orientation switch and an LED output. RTL9210B was rejected because of reports that its ROM fallback is unstable. ASM2362 was rejected because its documents weren't available. |
| Separate TPS62130 for the drive | SSD current peaks are far above what the bridge's own regulator can supply. |
| 1 ohm resistors R4 and R5, TVS diode D1 | The bridge's 5 V pins are rated for 5.5 V absolute maximum. A simulated hot plug reached 7.5 V without the resistors and 5.25 V with them. |
| 250 ms reset delay | The datasheet allows 120 to 500 ms. The delay also powers the SSD before the bridge starts PCIe. |
| Movable drive spacer | Fixed posts at the shorter positions would press on parts under longer double-sided drives. One spacer moves between four holes and is fitted at 2280. |
| Parts on both sides | Bypass capacitors sit directly under the bridge pins. The top is full of high-speed pairs. |
| Green solder mask | PCBWay can keep narrower mask strips between the bridge's 0.4 mm pitch pads than with black. |

## Power

| USB port | Available | Left for the drive, estimated |
|---|---|---|
| USB 3 default, 900 mA | 4.5 W | About 3.3 W |
| USB-C 1.5 A | 7.5 W | About 6 W |
| USB-C 3 A | 15 W | 9.9 W, limited by U2 |

The estimates use the bridge's typical 0.66 W operating load and 85 to 90 % converter efficiency. The board doesn't measure or limit its current by port type. A high-power drive can overload a 900 mA port, so use a USB-C port rated 1.5 A or more for fast 2280 drives.

## Layout

| Layer | Use |
|---|---|
| F.Cu | Parts, USB and PCIe pairs, ground |
| In1.Cu | Unbroken ground |
| In2.Cu | VBUS, 1.0 V and 3.3 V areas, ground elsewhere |
| B.Cu | Bypass capacitors, slow signals, short USB sections, ground |

- USB pairs are 90 ohm (0.22 mm track, 0.18 mm gap). PCIe pairs are 85 ohm (0.24 mm track, 0.16 mm gap). The widths were solved for PCBWay's standard stackup.
- The KiCad routing tools' simpler formula estimates 88 to 90 ohm for PCIe and 94 to 101 ohm for USB, so the order asks PCBWay to control and adjust both impedances.
- P and N lengths match within 0.35 mm on every USB 3 and PCIe path, including the parts on each side of the capacitors.
- PCIe runs only on the top layer. One USB transmit pair and one USB receive pair cross to the bottom for a short distance, with ground vias beside the layer changes.

## Checks

| Check | Result |
|---|---|
| Schematic rules (ERC) | 0 findings |
| Layout rules (DRC), using PCBWay's limits | 0 findings |
| Unconnected items | 0 |
| Board against schematic | 0 differences |
| Signals crossing gaps in their reference plane | 0 |
| LCSC or JLCPCB stock on 2026-12-29 | All parts except U1 and the two screws |

The high-speed channels weren't simulated. Signal quality, heat, drive compatibility and USB certification need testing on real boards.

## What a reviewer should check

- **CC resistors.** R1 and R2 are external 5.1 kohm pull-downs. The datasheet describes the CC pins only as voltage inputs. If the chip also has internal pull-downs, a host won't see the correct resistance, and R1 and R2 must be removed.
- **LED behaviour.** D3 lights when the bridge pulls GPIO4 low. GPIO4 is the default LED pin, but the firmware decides when it blinks and its idle state.
- **Crystal resistor.** R12 (1 Mohm) is fitted because the datasheet doesn't say whether the chip has its own.
- **Vias in thermal pads.** U1 and U2 have open 0.2 mm vias in their centre pads. They are covered by solder mask on the bottom.
- **Assembly rotations.** Rotations in the centroid file follow KiCad's convention. PCBWay should confirm them against the assembly drawing.

## First power-up

1. Without a drive, power the board from a supply set to 5.0 V and limited to 0.5 A.
2. Measure the test pads on the bottom against TP5 (ground):

   | Pad | Net | Expected |
   |---|---|---|
   | TP1 | VBUS | 5.0 V |
   | TP2 | +3V3 | 3.2 to 3.45 V |
   | TP3 | +1V0 | 0.95 to 1.1 V |
   | TP4 | +3.3VA | 3.0 to 3.6 V |

3. Connect the board to a computer and check that a JMicron USB device appears.
4. If nothing appears, load firmware into U3. Its pads accept an SOIC-8 test clip. JMicron's utility can update the firmware over USB once the bridge is running. The firmware is proprietary and isn't included here.
5. Fit a drive, check that it connects at 10 Gb/s in both plug orientations, then run a long write test while watching the temperature of U1 and U2.

## Fitting a drive

1. Unplug the USB cable.
2. If the drive isn't a 2280, remove the bottom screw and move the spacer to the hole marked with the drive's length.
3. Remove the top screw, insert the drive at a slight angle, press it down onto the spacer and refit the screw.

## Files

| Path | Contents |
|---|---|
| `nvme_adapter.kicad_pro` | KiCad project. It was saved with KiCad 11.0.0-rc1, and older versions can't open it. |
| `lib/` | Custom symbols, footprints and 3D models |
| [`fab/`](fab/) | Everything to send to PCBWay |
| [`fab/fabrication_notes.md`](fab/fabrication_notes.md) | PCBWay order settings, stackup and impedance |
| [`fab/assembly_instructions.md`](fab/assembly_instructions.md) | Soldering and hardware instructions for PCBWay |
| [`fab/bom.csv`](fab/bom.csv) | Bill of materials |
