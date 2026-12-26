# USB-C 10 Gb/s hub with 100 W charge-through

A 100 x 60 mm, 6-layer hub board for PCBWay fabrication and full assembly. One USB-C cable goes to the laptop. A USB-C charger can feed the hub and charge the laptop through that same cable.

![Top](fab/docs/top.png)

**Status: designed and checked on a computer only. No board has been built, and the firmware has never run on hardware.** Build a few prototypes before a volume order.

| Requirement | How it is met |
|---|---|
| USB-C upstream, USB 3.2 Gen 2 | J2, orientation mux U3 (TMUXHS4212), hub U1 (USB7206C, 10 Gb/s on every port used) |
| PD input that charges the laptop, up to 100 W | J1 to J2 at 9, 12, 15 or 20 V and up to 5 A. **The hub's own power comes out of the same charger**, see "Charging power" |
| Two USB-C and two USB-A downstream ports, 10 Gb/s | J3, J4 (USB-C, with HD3SS3220 muxes U4, U5) and J5, J6 (USB-A) |
| Overcurrent protection on each downstream port | One TPS2553 per port (U17-U20), 1.61-1.80 A limit, each reporting to its own hub port |
| Fabrication and assembly by PCBWay | `fab/`, every part has a manufacturer part number and is fitted by the assembler |

## Folders

- `boards/usb-c-hub/`: KiCad 10 project (schematic on five sheets, PCB, project symbols, footprints and 3D models)
- `fab/`: what PCBWay needs. Start with `FABRICATION_AND_ASSEMBLY_NOTES.md`. `usb-c-hub-pcbway-package.zip` holds all of it
- `firmware/`: USB-PD firmware for U2. `make` builds it, `make test` runs the simulation
- `tools/make_fab.sh`: rebuilds `fab/` from the sources

Open the project with KiCad 10. It was made with a KiCad 10.99 development build, so an older KiCad 10 release may refuse the files. The Gerbers do not depend on this.

## How it works

**Without a charger** the hub runs from the laptop's 5 V through U9.

**With a charger of 9 V or more:**
1. U2 (STM32G0B1, two PD ports) negotiates with the charger. U6 and the buck converter U10 make 5.1 V for the hub and its ports.
2. The laptop port disconnects for about 0.3 s and returns as a power source. Drives attached to the hub disconnect for a moment.
3. The laptop chooses from 5 V / 3 A (through U8) or the charger's own voltages (through U7).
4. The two ends swap data roles so that the laptop stays the USB host.

When the charger is unplugged the hub loses power briefly, then restarts from the laptop. Eject drives first.

### Charging power

- The path from J1 to J2 is rated for 20 V / 5 A, 100 W. More than 3 A needs a 5 A (e-marked) cable, which the firmware checks.
- With a 100 W charger the hub keeps 5 W for itself, so the laptop is offered 95 W (20 V / 4.75 A). When downstream devices draw more, the offer shrinks. In simulation it was 67 W with the hub drawing 30 W.
- The full 100 W at the laptop is therefore not available while the hub runs from the same charger. The PD standard limits the input to 100 W at these voltages.
- A charger that offers only 5 V is not used.

## Main decisions

| Decision | Reason |
|---|---|
| USB7206C | Real 10 Gb/s on all ports, works from straps without external memory. Ports 5 and 6 are disabled |
| Pass-through of the charger's voltage | Fewer losses and parts than a second 100 W converter |
| STM32G0B1 with own firmware | One part handles both PD ports, and the policy can be changed. Fixed-function PD chips could not coordinate both ports as needed |
| TPS259474L eFuses (U6-U9) | They limit current and block reverse current, so no supply can feed another. After a fault they stay off until the firmware restarts them |
| 1.5 A advertised on the USB-C ports | Matches the 1.7 A switches. The hub returns to default current when it is bus powered |
| Two TPD6S300A | Protect the CC pins against contact with 20 V VBUS |
| ESD arrays at every connector, 0.25 pF type on the 10 Gb/s lines | Little signal loss |
| Six layers, ground on layers 2 and 5 | Every fast pair runs over an unbroken ground plane |
| Swapped mux channels and inverted pairs | Shorter routes without crossings. The muxes are passive, and USB 3 receivers correct polarity |

## Checks made

| Check | Result |
|---|---|
| ERC, all severities | 0 |
| DRC with PCBWay's limits, all severities, with schematic comparison | 0 violations, 0 unconnected, 0 differences |
| Gerbers and drills against the schematic netlist | Match: 0 shorts, 0 opens, 265 nets |
| 10 Gb/s pairs | Length mismatch within a pair up to 0.06 mm |
| Differential impedance | 88-89 ohm by my own field calculation for the listed stackup |
| Firmware policy against a simulated charger and laptop | 305 checks passed: PD 2 and PD 3, both plug directions, cable types, lost messages, hard reset, latched eFuse, charger removal |
| Part availability, 25 Dec 2026 | ICs, connectors, magnetics and unusual resistor values found in stock at LCSC or Mouser |

## What a reviewer should know

1. **The firmware is the largest risk.** It is new, not certified, and the simulation does not cover the STM32 register code. Test with a current-limited supply and a USB-PD analyser first. Without firmware the laptop gets USB 2.0 only and there is no charging.
2. **No signal-integrity simulation was run.** Check the 10 Gb/s ports with an eye-diagram or bit-error test on the prototype. The upstream path passes a mux, an ESD part and vias without a redriver, so use short, good cables.
3. **Impedance** must be confirmed by PCBWay for their actual stackup.
4. **Bus power is limited.** A laptop port may supply only 4.5-15 W for the hub and everything attached. The hub does not enforce this limit, so use a charger for hungry devices. With all four ports fully loaded the charger must also supply about 35 W.
5. **Via filling is required** (0.20 mm vias, some in pads). It adds cost. See the fab notes.
6. **J2-J6 footprints:** the USB-C footprint is KiCad's own for this part. The USB-A footprint (GSB4111312HR) follows two published CAD library patterns that agree with each other. I could not open the maker's drawings for either connector, so compare both with the real parts before ordering.
7. If the laptop refuses the data-role swap, it charges but the hub's USB data stays off.
8. USB 2.0 pairs differ by up to about 2.5 mm within a pair, which is harmless at 480 Mb/s.
9. Extra 3D models are simple shapes for fit checks. Some 0402 parts have no printed designator, but the assembly drawings show all of them.
10. No EMC, thermal or safety tests were done, and no enclosure is included. J2 and J1 carry up to 5 A, so check their temperature at full load.
11. `firmware/cmsis/` holds unmodified ST and Arm header files (Apache 2.0).
