# USB-C hub

A four-port USB 3.2 Gen 2 (10 Gb/s) hub that charges the laptop through the same cable it uses for data. The project has the KiCad design, the files PCBWay needs to build and assemble it, and the firmware for its Power Delivery controller.

**Status:** design complete, never built. ERC and DRC report no violations. The firmware passes a simulator but has never run on a real chip. Order a small first batch and test it before ordering more.

| Top | Bottom |
|---|---|
| ![Top](docs/top.png) | ![Bottom](docs/bottom.png) |

| Connector | Purpose | Limits |
|---|---|---|
| LAPTOP (USB-C) | 10 Gb/s data and laptop charging | 20 V, 5 A |
| CHARGER (USB-C) | Power Delivery input, no data | 20 V, 5 A |
| 1, 2 (USB-C) | 10 Gb/s ports | 1.5 A each, cut off at about 1.9 A |
| 3, 4 (USB-A) | 10 Gb/s ports | 0.9 A each, cut off at about 1.2 A |

The board is 100 x 58 mm with 6 layers and parts on both sides. It works from 0 to 70 °C, the range of the hub chip. It has four M3 mounting holes and no enclosure.

## Files

| Path | Contents |
|---|---|
| `usb-c-hub.kicad_pro` | KiCad 11 project. Older KiCad versions cannot open it. |
| `docs/schematic.pdf` | Schematic, 10 pages |
| `fab/` | Everything PCBWay needs |
| `firmware/` | Power Delivery firmware source and simulator |
| `lib/` | Symbols, footprints and 3D models that KiCad's libraries lack |

## Ordering from PCBWay

1. Start a 6-layer PCB order and set the options in `fab/fabrication-notes.txt`. Impedance control and filled, capped vias are required.
2. Add turnkey assembly on both sides, and ask for programming of U501.
3. Upload `usb-c-hub-gerbers.zip`, `bom.csv` and both centroid files. Attach the assembly drawings, both notes and the `programming/` folder.

Parts for one board cost about $65 at low quantity. All 67 parts were in stock on 29 December 2026. These could delay an order:

| Part | Stock |
|---|---|
| USB7206C/KDX (hub) | None at LCSC. DigiKey 83, Newark 119. |
| TCPP03-M20 | About 60 at LCSC |
| TCPP01-M12 | About 275 at LCSC |
| TVS2200DRVR | About 460 at JLCPCB, none at LCSC |

If PCBWay does not program the chip, you can do it over USB. See `fab/programming/programming.txt`.

## How it works

```mermaid
flowchart LR
    CH["Charger port"] --> P1["TCPP01 protection"] --> SW["Charging switch"] --> LP["Laptop port"]
    P1 --> E1["eFuse 3.5 A"] --> BB["5 V converter"]
    LP --> E2["eFuse 3 A"] --> BB
    BB --> PS["4 port switches"]
    LP <-->|"data"| HUB["USB7206C hub"]
    HUB <--> PORTS["Ports 1 to 4"]
    PS --> PORTS
    MCU["STM32G0B1"] -.->|"Power Delivery"| CH
    MCU -.->|"Power Delivery"| LP
```

**Charging.** The laptop and the charger agree on a voltage through the hub, and the charger's output then goes straight to the laptop. The hub keeps at least 5 W for itself, so a 100 W charger gives the laptop up to 95 W while the ports are idle. Busy ports lower that figure. More than 3 A needs a cable marked for 5 A, and the hub checks this first.

**Without a charger.** The laptop powers the hub, limited to what the laptop offers, 15 W at most.

**Overcurrent.** Each port has its own TPS25221 switch. A short on one port turns that port off and the hub reports it to the computer. The other ports keep working.

**Too little power.** If the ports draw more than the source can give, the firmware turns ports off one at a time, from 4 to 1.

**LEDs.** Green means the hub has power. Orange is steady while charging. It blinks for a fault, for ports turned off, or when the laptop refuses the charger.

## Design decisions

| Decision | Reason |
|---|---|
| USB7206C hub | It has four 10 Gb/s downstream ports. USB7252C has three. GL3590 and VL822 lack public documentation or stock. |
| Pass-through charging | The laptop's power needs no conversion, so there is little heat. |
| 20 V limit, no 28 V range | You asked for 100 W, which 20 V at 5 A reaches. |
| STM32G0B1 with own firmware | It handles both Power Delivery ports and updates over USB. The alternatives needed a vendor's configuration tool or were poorly documented. |
| ST TCPP01 and TCPP03 | They protect the USB-C pins from 20 V faults and let the board start with a blank or crashed controller. |
| eFuses on both hub supplies | Either source can run the hub and neither can feed back into the other. |
| 5 mΩ current shunt, not ST's 7 mΩ | At the worst tolerance, 7 mΩ could trip at 5.0 A. This one trips at 7 A or more. |
| No fast role swap | Unplugging the charger restarts the hub for a moment. Avoiding this adds much complexity for little gain. |
| No fast charging of phones | The ports follow the normal USB current limits only. |
| Six layers, impedance controlled | Every 10 Gb/s pair runs next to an unbroken ground plane. |
| Filled and capped vias | Some vias must sit in pads, mainly in the USB-C connectors. |
| Green solder mask | The narrowest mask strip is 0.1 mm. I expected black to need more. |

## For the reviewer

Check these first on a real board:

- **10 Gb/s signal quality.** Impedance was calculated, not simulated or measured. The largest calculated error is 3.1%. Of the 34 pairs, 26 run less than 80% of their length side by side, mostly because they are short and fan out at the chips.
- **Heat.** Current paths were checked for width, not for temperature. Measure the hub chip, L401, Q201, Q202 and Q301 at full load.
- **Power Delivery.** No compliance test was done. Test with several laptops and chargers.
- **Firmware on hardware.** The simulator covers the protocol and policy code: 17 scenarios and 400 random runs with 5% of messages lost. The chip-specific code in `hw.c` has only been compiled.

Known limits:

- Chargers that offer only 5 V run the hub but do not charge the laptop.
- The laptop port powers cable marker chips, not active cables.
- If the laptop refuses to be charged, the hub stays a data hub until you unplug it.
- Most optional PD 3 messages are answered with "not supported", and PD test mode is ignored.
- The hub leaves its Rp level at 3 A when it starts a message sequence, and it does not cut its own load while the charger changes voltage. Both differ from the USB PD specification.

Accepted layout points:

- D604 and D704 get ground through the bottom copper only. Twelve USB 2.0 vias have no ground via within 2 mm.
- The lower right area is mostly empty. The connectors set the board's size.
- The smallest copper gap is 0.125 mm. One connector needs a 0.19 mm hole clearance, so PCBWay may ask about it.

## Firmware

Building needs Python with `ziglang` 0.17.1:

```sh
pip install ziglang==0.17.1
sh firmware/build.sh
```

The script runs the simulator, then writes `usb-c-hub.hex` and `usb-c-hub.bin` to `firmware/build/`. Copy them to `fab/programming/` if you change the code.
