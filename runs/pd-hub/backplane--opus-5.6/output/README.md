# USB-C hub with 100 W charging input

A 82 × 61.6 mm USB hub board for a laptop. PCBWay can make the bare board and fit every part.

**Status:** the design is complete and passes its software checks. No board has been built, and the firmware has never run on hardware. Order a small first batch and test it before you order more.

![Top](docs/board-top.png)

| Connector | Function |
|---|---|
| J1 USB-C | Laptop: 10 Gb/s data, and charging power to the laptop |
| J2 USB-C | Charger input: USB Power Delivery (PD), 5–20 V, up to 5 A |
| J3, J4 USB-C | Downstream 10 Gb/s, up to 1.5 A each |
| J5, J6 USB-A | Downstream 10 Gb/s, about 1.2 A each |
| J7, SW1 | Debug pads (Tag-Connect TC2030-NL), firmware update button |

LEDs: PWR = 5 V present. CHG = steady while the laptop has a PD power contract, blinking while a charger is connected but the laptop has none. FLT = fault.

## Read this first

1. **The laptop gets 95 W at most, not 100 W.** The charger input takes 100 W (20 V, 5 A), and the hub keeps at least 5 W for itself. When devices on the hub draw more, the laptop's share falls in 5 W steps, to 55 W at worst. The power path is rated for 5 A; the limit is the firmware's power budget (`hub_reserve_mw` in `firmware/src/hub.c`). Setting it to zero would overload a 100 W charger.
2. **U9 needs firmware before charging works.** With a blank U9 the hub still works as a bus-powered USB hub, but it does not charge. See [Firmware](#firmware).
3. **The bare board needs filled and capped vias.** About 100 vias are in or at solder pads. This costs extra and is stated in `fab/PCBWAY-NOTES.txt`.
4. **The hub chip, USB7206C/KDX, is hard to find.** Mouser had 41 on 2026-12-24. Reserve it before you order boards.
5. **10 Gb/s signal quality is calculated, not measured or simulated.** Test it with an eye diagram or a long error-free transfer on the first boards.

## How it works

```
 J2 charger ─ TVS ─ Q1 ─ VSYS (5–20 V) ─ Q3/Q2 ─ 7 mΩ ─ VBUS to J1 laptop
              U10          │                U11             │
                      U12 eFuse                        U13 eFuse
                           │                                │
                      U14 buck 5.1 V ───────► +5V ◄─────────┘  (no charger)
                                               │
                     ┌──────────────┬──────────┴───────┬────────────────┐
                 U15 3.3 V     U16 1.15 V       U5, U6 USB-C      U7, U8 USB-A
                 hub, MCU      hub core         port switches     port switches

 J1 ─ U2 mux ─ U1 USB7206C ─┬─ U3 mux ─ J3        U9 STM32G0 runs PD on J2 and J1
                            ├─ U4 mux ─ J4        and measures the laptop and VSYS power
                            └─ J5, J6
```

- **Data.** U1 (Microchip USB7206C) is a USB 3.2 Gen 2 hub that runs from its internal ROM. A USB-C plug fits either way up, so each USB-C data port has an HD3SS3212 switch that selects the correct pair.
- **Charging.** U9 (STM32G0B1) has two PD controllers. It takes a contract from the charger and offers the same voltages to the laptop, less the hub's share. U10 (TCPP01) and U11 (TCPP03) protect the two connectors and drive the power MOSFETs.
- **Hub power.** With a charger, U14 makes 5 V. Without one, the laptop supplies 5 V through U13, with no firmware involved.

### Protection

| Where | Protection |
|---|---|
| J3, J4 | TPS25810 current limit per port, set for the 1.5 A advertisement |
| J5, J6 | TPS2553 current limit per port, about 1.2 A |
| All four downstream ports | Each switch has its own fault line to U1, so one overload does not stop the others |
| J1 power out | TCPP03: 6 A over-current and 22 V over-voltage cut-off; the firmware limit is lower and follows the contract |
| J2 power in | TVS diode, TCPP01 over-voltage switch, and eFuse U12 (3 A) for the hub supply |
| USB data and CC lines | ESD diodes at the connectors |

## Key design decisions

| Decision | Reason |
|---|---|
| Separate STM32G0 for PD | One chip handles both PD ports, so the laptop offer can follow the charger. The cost is that the board needs firmware. |
| PD 2.0, fixed voltages up to 20 V / 5 A | This covers 100 W. There is no 28 V or programmable-voltage (PPS) mode. |
| 5 A only with a 5 A cable | The firmware reads the cable's marker chip. With any other cable it offers 3 A (60 W). |
| 1.5 A on J3 and J4, not 3 A | It keeps the hub's 5 V load within the supply. |
| P and N crossed on some 10 Gb/s pairs | It gives straight, equal-length routes. It affects the RX pairs at U1, and RX1 and TX2 at J1, J3 and J4. USB 3.2 receivers must correct polarity, so this is **not** an error. USB 2.0 pairs are not crossed. |
| Six layers with two solid ground planes | Every 10 Gb/s pair has ground 0.12 mm away. The longest pair is about 20 mm; P/N length difference is 0.1 mm or less. |
| 90 Ω pairs: 0.16 mm track, 0.15 mm gap | Calculated for the stack in the notes. PCBWay may adjust them slightly to its own material. |
| All parts on the top side | One assembly pass; only J5, J6 and the USB-C shell tabs are through-hole. |

## Behaviour to expect

- Data reconnects briefly when you plug in or remove the charger. There is no fast role swap, so do not remove the charger during a file copy.
- A bus-powered hub depends on what the laptop supplies. For high-current devices, connect a charger.
- Chargers under 27 W or without PD do not charge the laptop; the laptop powers the hub.
- If a laptop refuses to stay the data host while it is charged, the firmware stops charging and keeps the data link.
- The board has not been through USB-IF, EMC or safety certification. Do not sell it on the basis of this design alone.

## Firmware

The source is in `firmware/`. The built files are `fab/usbc-hub-firmware.hex` and `.bin`.

First programming, or an update:

1. For an update, hold SW1 (DFU) while you connect power. A new board does not need this.
2. Connect J1 to a computer. It shows a USB device `0483:df11`.
3. Run `dfu-util -a 0 -s 0x08000000:leave -D fab/usbc-hub-firmware.bin`.

You can also use J7 with an SWD probe. To build, install `arm-none-eabi-gcc` and run `make` in `firmware/`. `make test` runs the PD logic on the computer against a simulated charger, cable and laptop.

**First power-up:** use a current-limited supply or a small charger first. Check 5.0–5.2 V, 3.3 V and 1.15 V as in the notes. Test charging with a PD tester before you connect a laptop.

## Checks done

| Check | Result |
|---|---|
| Schematic rules (ERC) | 0 errors, 0 warnings |
| Board rules (DRC, with PCBWay's published limits) | 0 errors, 0 unconnected, 0 differences from the schematic |
| Gerbers compared with the schematic | 0 shorts, 0 opens, 277 nets, 988 pads |
| Voltage drop, calculated | Charging path: about 15 mV in the copper at 5 A, without the MOSFETs and R3. Other supply rails: 17 mV or less |
| Firmware tests on a computer | 74 passed, 0 failed |

DRC leaves 317 warnings, all cosmetic or bookkeeping:

- 199: part outlines on the silkscreen are 0.12 mm wide; PCBWay publishes 0.15 mm for text lines. All text meets the limit.
- 114: footprints differ from their library copy. The pads were compared and agree to within 5 µm.
- 4: silkscreen marks touch each other.

Not done: signal-integrity simulation, thermal simulation and any hardware test. In the 3D files, J5 and J6 are plain blocks and a few parts use a similar package model.

## Files

| Path | Content |
|---|---|
| `boards/usbc-hub/` | KiCad 10 project: schematic, board, own symbols, footprints and 3D model |
| `fab/` | Everything for PCBWay. Start with `PCBWAY-NOTES.txt` |
| `firmware/` | PD firmware, tests, and ARM/ST header files with their licences |
| `docs/` | Board pictures |

After a board change, run `python3 boards/usbc-hub/plan/make_fab.py` to rebuild `fab/`. It keeps `PCBWAY-NOTES.txt`, so check by hand that the notes still apply.
