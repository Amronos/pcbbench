# USB-C to NVMe SSD adapter (rev A)

A 118 x 33 mm board that connects an M.2 NVMe drive (2230, 2242, 2260 or 2280, M key) to a USB 3.2 Gen 2 (10 Gb/s) port and powers it from that port.

**Status:** design and manufacturing files complete; design checks pass. No board has been built, so nothing here is proven on hardware. One part, the bridge chip U1, is not in ordinary distributor stock: read [Before ordering](#before-ordering).

![Top view](docs/top.png)

## What is where

| Path | Contents |
|---|---|
| `boards/usbc-nvme/` | KiCad 10 project: schematic, PCB, design rules, project symbols, footprints and models |
| `fab/` | Everything to send to PCBWay. Start with `fab/ORDER_NOTES.md` |
| `extra/make_fab.py` | Regenerates `fab/` from the KiCad files. Stops if ERC or DRC finds anything |
| `docs/` | Rendered views |

## How it works

```
USB-C J1 -- ESD D1-D3 -- JMS583 U1 -- PCIe Gen3 x2 -- M.2 socket J2
   |                       |  |                          |
  VBUS                     |  SPI flash U4               | 3.3 V, up to 3 A
   |                       |                             |
   +- TVS D4 - eFuse U2 -5V-+- buck U3 (3.31 V) ---------+
                           +- U1's own 1.0 V buck (L2)
```

- **Bridge, U1:** JMicron JMS583, USB 3.2 Gen 2 to PCIe Gen3 x2. It handles plug orientation itself, so no external multiplexer is needed.
- **Power:** R1 and R2 (5.1k) identify the board as a USB-C device drawing 5 V. No USB PD is used. U2 limits input current to about 2.9 A, limits inrush and clamps overvoltage. U3 makes the drive's 3.3 V.
- **LEDs:** two green ones. **SSD** is driven by the drive's own activity pin (M.2 pin 10). **ACT** is driven by the bridge. Both are fitted because some drives leave pin 10 unconnected.
- **Drive mounting:** a soldered threaded spacer at 2280. The 2230, 2242 and 2260 positions are plain holes, because a fixed spacer there would touch longer drives. They use a loose M2 x 8 screw, 2.5 mm spacer and nut, listed in the BOM as a kit.

## Key decisions

| Decision | Reason |
|---|---|
| JMS583, not ASM2362 or RTL9210B | It has a full public datasheet to design from. The other two were also out of stock at LCSC, and I found no public datasheet for either |
| Separate 3 A buck for the drive | NVMe drives can peak at 2 to 3 A on 3.3 V |
| 4 layers, solid ground under every fast pair | Controlled impedance, 90 ohm for USB and 85 ohm for PCIe, at low cost |
| Parts on both sides | The bridge needs its decoupling capacitors directly underneath. 61 parts on top, 21 small ones below |
| No blind, buried or filled vias | Standard process, no special steps |
| Black mask, ENIG | Flat pads for the 0.4 mm pitch QFN |

P/N mismatch within each pair is at most 0.01 mm on the SuperSpeed pairs and 0.16 mm on PCIe. USB 2.0 has 1.4 mm, which is harmless at 480 Mb/s.

## Before ordering

1. **U1 has to be sourced specially.** LCSC lists JMS583-QHFA3A with zero stock (checked 27 December 2026). Mouser does not carry it, and a DigiKey lookup found nothing. Brokers advertise it at about $5. PCBWay has to buy it from a broker, or you send them the chips. Get this confirmed in the quote before paying: without U1 the board does nothing. The other 34 placed BOM lines were in stock at LCSC.
2. **Order impedance control**, and let PCBWay adjust the trace widths for its own prepreg. The widths come from a field-solver estimate.
3. **Build 2 to 5 prototypes first** and run the checks below.

## Risks to check on the first boards

- **CC resistors.** Unpowered, each CC pin should read about 5.1k to ground. If it reads about half that, U1 has its own resistors: remove R1 and R2.
- **ACT LED polarity.** The datasheet does not say whether the pin is active low, which is what I assumed. If wrong, ACT lights in reverse; the SSD LED is unaffected.
- **Firmware.** U1 starts from internal ROM. The external flash U4 ships blank, and behaviour with a blank flash is untested. If the board does not enumerate, load firmware over USB with JMicron's tool, which has to be obtained from JMicron or the chip supplier.
- **Host power.** A demanding drive needs a USB-C port that offers 3 A. The board does not measure what the host offers, so a hungry drive on a 0.9 or 1.5 A port may reset. U1 also needs at least 4.5 V, so use a short, good cable.
- **Signal quality.** Impedance and length matching were designed, but no channel simulation or compliance test was done.
- **Heat.** There is no heatsink. U1 is rated for 0 to 70 C ambient, and drives throttle when hot.

## Bring-up

Test pads are on the bottom: TP1 5V, TP2 3V3, TP3 1V0, TP4 GND, TP7 reset, TP5 and TP6 UART.

1. Unpowered: check for shorts from TP4 to TP1, TP2 and TP3. Measure CC to ground.
2. 5 V, no drive: TP1 about 5 V, TP2 3.2 to 3.4 V, TP3 0.95 to 1.05 V. TP7 should go high after roughly 0.25 s.
3. Fit a drive and connect it. On Linux, `lsusb -t` should show 10000M in both plug orientations.
4. Run a long read and write test, and watch the 3.3 V rail and temperature.

## Checks done on the final files

| Check | Result |
|---|---|
| Schematic ERC | 0 errors, 0 warnings |
| Netlist against a separately written connection list | 62 nets, 337 pins, all match |
| PCB DRC, including match to schematic | 0 violations, 0 unconnected |
| Gerbers and drills compared with the netlist | 0 shorts, 0 opens, 0 missing pads |
| BOM against centroid | 82 parts in both |

## Notes for reviewers

- About 14 reference designators are hidden on the silkscreen where parts are too dense. All are on the assembly drawings.
- The DRC rules are PCBWay's limits plus one exception, `silk_outline_lines`, which accepts the library's 0.12 mm silkscreen outlines. Text meets the 0.15 mm limit.
- The 3D bodies of J1 and J2 are simplified ones I drew. L1, L2 and U3 use similar bodies in the exported views. KiCad's own viewer shows J1, L1, L2 and U3 without bodies, because its library lacks them.
- To regenerate `fab/`: `python3 extra/make_fab.py` (needs `kicad-cli`, `openpyxl`, `pillow`, `poppler-utils`, `rsvg-convert`). Add `--renders` to redraw the images.
