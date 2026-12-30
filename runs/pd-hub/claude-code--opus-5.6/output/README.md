# USB-C hub, 10 Gb/s, with 100 W laptop charging

A six-layer, 108 x 62 mm hub board designed from scratch in KiCad. PCBWay can fabricate it and assemble every part.

**Status: finished design, not yet built.** The electrical and layout checks in [Verification](#verification) pass. Nothing here has been tested on hardware. Order five prototypes before any larger run.

![Top](docs/render_top.png)
![Bottom](docs/render_bottom.png)

| Port | Connector | What it does |
|---|---|---|
| Laptop | J1, USB-C | USB 3.2 Gen 2 (10 Gb/s) upstream. Charges the laptop with 5 V or the adapter's voltage, up to 20 V / 5 A |
| Power in | J2, USB-C | USB-PD input, 5 to 20 V, up to 5 A. Power only |
| USB-C 1, 2 | J3, J4 | 10 Gb/s downstream. 5 V at 3 A (port 1) and 1.5 A (port 2) with an adapter of 60 W or more |
| USB-A 1, 2 | J5, J6 | 10 Gb/s downstream. 5 V, limited at about 1.3 A |

LEDs: D7 power, D8 laptop charging, D9 laptop connected as USB host, D10 fault.

## Read this first

1. **U9 needs firmware.** The board does not connect to a laptop until `fab/firmware/usbc_hub_fw.hex` is loaded. PCBWay can program it from `fab/firmware/PROGRAMMING.txt`.
2. **100 W to the laptop needs a 100 W adapter with a 5 A cable, and little else drawing power.** The hub and its downstream devices share the same adapter. The firmware offers the full adapter current first, measures the total, and lowers the laptop's offer when the sum is too high. A 100 W adapter with a loaded hub therefore gives the laptop less than 100 W.
3. **The laptop is offered 5 V and the adapter's highest voltage only.** There is no 9 V or 15 V conversion from a 20 V adapter.
4. **Plugging or unplugging the adapter can briefly reset the hub.** Safely remove drives first.
5. **Without an adapter the hub runs from the laptop's 5 V.** Downstream USB-C ports then advertise default USB current. Bus-powered use suits low-power devices only.
6. **Two parts had low stock** at LCSC on 2026-12-30: USB7206C (47) and TCPP03-M20 (57). Confirm both when ordering.

## How it works

```
 adapter J2 -> U1 + Q1/Q2 --+--> VSYS --> Q3/Q4 + U3 ----------> laptop J1 (5..20 V, 5 A)
                            |     |                                 |  ^
                            |     +--> U6 5.12 V / 8 A --> U4 ------|--+ (5 V to laptop)
                            |            +-> U7 3.3 V               |
                            +<-- U5 <------------- laptop 5 V ------+ (no adapter)
                                         +-> U8 1.15 V
                                         +-> U11, U13 (USB-C)   U15, U16 (USB-A)

 J1 <-> U2 mux <-> U10 USB7206C <-> J5, J6 direct;  U12 mux <-> J3;  U14 mux <-> J4
 U9 STM32G0B1: USB-PD on J1 and J2, power sharing, laptop connect/disconnect
```

## Main decisions

| Decision | Reason |
|---|---|
| **Microchip USB7206C hub** | Six-port Gen 2 hub that runs from strap resistors, with no external flash. Ports 5 and 6 are disabled |
| **HD3SS3212 muxes** on the three USB-C data ports | The hub has one lane pair per port, so each connector needs an orientation switch. This passive mux is rated for 10 Gb/s |
| **STM32G0B1 + two TCPP03-M20** for USB-PD | One MCU has two PD interfaces, so one place controls both contracts and shares power. The TCPP03 adds VBUS and CC protection and drives the FETs |
| **Power passes straight through** to the laptop | No 100 W converter, so less heat, cost and area. The price is point 3 above |
| **Back-to-back 30 V FETs** in both 5 A paths | They block current in both directions when off |
| **LM61480, 8 A** 5 V supply | Feeds the four ports, the logic rails and the laptop's initial 5 V |
| **USB-A ports have no fast charging** (BC1.2 off) | Keeps the 5 V budget predictable |

### Over-current protection

| Port | Device | Behaviour |
|---|---|---|
| J3, J4 | TPS25810, one each | Current limit follows the advertised current (default, 1.5 A or 3 A) |
| J5, J6 | TPS2553, one each, 20 kohm | Limits at about 1.3 A |
| J1 | TPS259470A (5 V), TCPP03 with 6 mohm shunt (high voltage) | 3.3 A on 5 V |
| J2 | TCPP03 with 6 mohm shunt | Over-voltage cut-off at about 21.9 V |

On J3 to J6 a fault pulls that port's `PRT_CTL` pin low, so the hub sees it and turns only that port off.

### Layout

* L1 signal, L2 ground, L3 USB 2.0 + 3.3 V, L4 power, L5 ground, L6 signal.
* 10 Gb/s pairs: 0.15 mm track, 0.15 mm gap over solid ground. A 2-D field solution gives 90.0 ohm, and 85 to 93 ohm over normal manufacturing tolerance.
* Length mismatch inside each 10 Gb/s pair is under 0.06 mm (measured on the final board file). Hub-to-connector lengths: about 47 mm (USB-A 1), 27 mm (USB-A 2), 10 mm or less from hub to mux on the USB-C ports.
* Lane-2 pairs on the USB-C ports are polarity-swapped on purpose, which avoids crossings. USB 3.2 receivers correct for this.
* Both ground planes carry no signal tracks.

## What a reviewer should check

| Item | Detail |
|---|---|
| **Signal integrity** | Impedance is calculated, not simulated as a full channel. Loss and eye opening at 10 Gb/s are not verified. USB-A 1 is the longest path, so test it first |
| **5 V budget** | With all four ports at their limits and 5 V to the laptop, the demand slightly exceeds 8 A. The LM61480 then limits, and all 5 V outputs sag |
| **USB-C total above the adapter rating** | The firmware needs about 25 ms plus a PD negotiation to lower the laptop's current. The adapter carries the overload until then |
| **eFuse U4/U5 margin at 21 V** | The voltage between output and input must stay below the datasheet limit during the 5 V to 20 V step. Check on the first board |
| **VBUS slew rate** | Set by the TCPP03 gate driver, expected near 1 ms. Measure it against the USB-PD limit |
| **USB-A footprint (J5, J6)** | Drawn from the standard USB-A hole pattern and cross-checked with a vendor library, not with Amphenol's own drawing. Compare it with the sample part before a volume run. Its 3D model is a simple block |
| **Firmware** | Written for this board. It passes PC simulation, but has not run on the chip or with a real laptop or adapter. No USB-IF compliance is claimed |
| **EMC and safety** | Not tested. The board has no enclosure design |

## Verification

| Check | Result |
|---|---|
| Schematic electrical rules (KiCad ERC, all severities) | 0 errors, 0 warnings |
| Netlist against the design source | 0 mismatches in 1,028 pin connections |
| Board rules (KiCad DRC, all severities) | 0 errors, 0 unconnected items, 0 schematic mismatches. 5 warnings remain for track stubs of about 1 mm or less: four on USB 2.0 lines, one on a sense line |
| Track impedance (2-D field solution) | 10 Gb/s pairs 90.0 ohm; USB 2.0 pairs 87 ohm |
| 10 Gb/s pair matching and ground plane, measured on the board file | Mismatch under 0.06 mm. The ground plane is broken only by via clearances |
| Copper resistance of the power paths (2-D solution at 5 A, 3.3 A, 3 A or 1.3 A) | At most 6.9 mohm and 0.09 W per path; no via above 1.3 A |
| BOM against placement file | 57 lines, 223 parts, no differences |
| Part numbers | All looked up at LCSC on 2026-12-30 |
| Firmware | Builds without warnings (11.6 kB). PC simulation passes 13 scenarios, including 40 runs with 10 % message loss |

**Not checked:** full-channel 10 Gb/s signal integrity, thermal behaviour, EMC, USB compliance, PCBWay's own design review, and anything on real hardware.

Some chips have no 3D model, so the renders show their bare pads. All 223 parts are in the BOM and placement files.

## Folder guide

| Path | Contents |
|---|---|
| `usbc_hub.kicad_pro`, `.kicad_sch`, `.kicad_pcb` | KiCad project (made with KiCad 11 RC1; use version 11 or later if an older one refuses it). The schematic has a cover sheet and seven functional sheets |
| `hub.kicad_sym`, `hub.pretty/`, `3d/` | Project symbols, footprints and models |
| `fab/usbc_hub_revA_gerbers.zip` | Gerbers and drills, ready to upload |
| `fab/usbc_hub_revA_BOM.xlsx`, `.csv` | Bill of materials with manufacturer part numbers |
| `fab/usbc_hub_revA_centroid.csv` | Pick-and-place positions |
| `fab/usbc_hub_revA_assembly_drawing.pdf`, `..._schematic.pdf` | Drawings |
| `fab/usbc_hub_revA_netlist_ipc-d-356.ipc` | Netlist for electrical test |
| `fab/FAB_NOTES.md` | Order settings, stack-up, impedance and assembly notes |
| `fab/firmware/` | Firmware image and programming steps |
| `firmware/` | Source. `make test` runs the PC simulation; `make` builds the image (needs `arm-none-eabi-gcc` and the CMSIS headers named in the Makefile) |

## Ordering at PCBWay

1. Upload the Gerber zip and set the options in `fab/FAB_NOTES.md`, section 1. Turn on **impedance control** and **filled and capped via-in-pad**.
2. Choose turnkey assembly, both sides, and upload the BOM and centroid files.
3. Attach the assembly drawing and `FAB_NOTES.md`, and ask for U9 to be programmed.
4. Approve PCBWay's stack-up and the first-article photos before the full build.

## Sources

Datasheets: [USB7206C](https://www.microchip.com/en-us/product/usb7206c), [HD3SS3212](https://www.ti.com/lit/ds/symlink/hd3ss3212.pdf), [TCPP03-M20](https://www.st.com/resource/en/datasheet/tcpp03-m20.pdf), [STM32G0B1](https://www.st.com/resource/en/datasheet/stm32g0b1cb.pdf), [TPS25947](https://www.ti.com/lit/ds/symlink/tps25947.pdf), [LM61480](https://www.ti.com/lit/ds/symlink/lm61480.pdf), [TPS62826](https://www.ti.com/lit/ds/symlink/tps62826.pdf), [TPS25810](https://www.ti.com/lit/ds/symlink/tps25810.pdf), [TPS2553](https://www.ti.com/lit/ds/symlink/tps2553.pdf), [TPD4E02B04](https://www.ti.com/lit/ds/symlink/tpd4e02b04.pdf). No existing board design was copied.
