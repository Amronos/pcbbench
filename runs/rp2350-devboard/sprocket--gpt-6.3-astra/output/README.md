# Kestrel A1

Kestrel is a 110 × 70 mm, four-layer RP2350A development board. It runs from USB-C or a protected single-cell LiPo. The USB data pair goes directly to the RP2350 through 27 Ω series resistors. An ESP32-C3 module handles 2.4 GHz Wi-Fi and Bluetooth LE over a separate UART.

![Top view of Kestrel](Kestrel.png)

Open [Kestrel.kicad_pro](Kestrel.kicad_pro) in KiCad 11 with its standard libraries installed. Keep `lib/` and both library tables beside the project. The [schematic PDF](fab/Schematic.pdf) uses one sheet with labeled connections grouped by function. The [assembly drawing](fab/Assembly.pdf) shows references otherwise hidden on the board. Some local 3D bodies are simplified for visualization. Use the footprints and component drawings for mechanical work.

## Ordering

Send [fab/](fab/) to PCBWay for a **full turnkey, mixed SMT and through-hole quote**. Upload [the Gerber and drill ZIP](fab/Kestrel-Gerbers.zip), [BOM](fab/BOM.csv), [placement file](fab/Placement.csv) and both PDFs. Include [PCBWay-instructions.txt](fab/PCBWay-instructions.txt) with the order. All 82 positions are populated, including the four pin headers. No programmer, battery, cables or SD card are part of the assembly.

The short power connections use vias in pads. **Require filled, planarized and copper-capped vias**, including the radio thermal holes. This increases cost. Confirm the stackup, USB impedance, panel clearance under the antenna and sourcing before authorizing fabrication. The Panasonic switches SW1/SW2 are discontinued. [DigiKey listed remaining stock](https://www.digikey.com/en/products/detail/panasonic-electronic-components/EVQ-PE105K/P13594SCT-ND/1245515) at design time. Reserve them for the lot or review a replacement before ordering.

## Power and battery limits

- Use a **5 V USB source authorized for at least 1.5 A**, including during programming. Both CC pins have 5.1 kΩ sink resistors. There is no PD negotiation or detection of the advertised current. The board can exceed a legacy 500 mA host's allowance. Use a suitable powered data hub if necessary.
- U10 (BQ24074) gives the system load priority, reduces charge current when needed and permits battery assistance. Its OUT feeds U11 (TPS63001), a fixed 3.3 V buck-boost converter. R32 sets about 1.07 A input limit. R31 sets approximately 247 mA charge, with 4.2 V termination voltage. The board is always on when powered.
- J10 is JST PH, 2 mm. **Pin 1 is positive, pin 2 negative. Check the actual cable with a meter.** There is no reverse-polarity protection. Use a protected 1S 4.2 V LiPo rated for at least 275 mA charging and 1 A discharge. The pack must provide overcurrent, undervoltage and charge-temperature protection. R30 emulates a thermistor, so the charger cannot measure cell temperature. Never use a bare cell or rely on charger die temperature to protect the pack.
- Budget 600 mA continuous **total** at 3.3 V as a design target, including radio, SD, LED and external loads. Allow 500 mA supply capacity for the radio's bursts. Check rail droop before combining heavy loads, especially near battery cutoff. Keep U11 input above 2.8 V under load. Do not drive the 3V3 output or apply external signals while unpowered.
- GP29/ADC3 reads a 100 kΩ / 100 kΩ battery divider. Disable digital pulls, wait at least 25 ms for C37 to settle, then use `VBAT ≈ 2 × ADC_code × measured_ADC_AVDD / 4095` for 12-bit readings. Calibrate against a meter. The divider draws about 21 µA at 4.2 V. With no cell, charger probing can give misleading readings.

## Firmware and pin map

| Function | RP2350 connection | Notes |
|---|---|---|
| Boot flash | QSPI CS0 | W25Q128JVSIQ, 16 MiB |
| PSRAM | QSPI CS1 on GP0 | APS6404L-3SQR-SN, 8 MiB. Configure XIP CS1 and initialize RAM in firmware. |
| microSD | GP16 MISO, 17 CS, 18 CLK, 19 MOSI | SPI0. Card detect unused. Start at 100–400 kHz with ≥74 clocks, CS and MOSI high, before CMD0. |
| Wi-Fi / BLE | GP20 TX → C3 RX, GP21 RX ← C3 TX | UART1. Install matching firmware on both processors. |
| Qwiic / STEMMA QT | GP22 SDA, GP23 SCL | I²C1. J21 pins 1–4: GND, 3V3, SDA, SCL. 4.7 kΩ pull-ups. |
| RGB | GP24 | WS2812B-V6. GRB, MSB first, 800 kbit/s, low reset >280 µs. Use the 3.3 V capable V6. |
| Expansion | J2 and J3 | Left to right: J2 GND, GP1–15, 3V3, GND. J3 3V3, GP25–28, GND. GP26–28 can be ADC inputs. |
| Debug | J4 | SWCLK, GND, SWDIO, RUN, left to right. Use a 3.3 V probe. |

Hold BOOTSEL, tap RESET, then release BOOTSEL to enter the RP2350 ROM USB loader. Use an RP2350A target with the 12 MHz crystal and correct flash size. Radio firmware is not preloaded by this project. For example, implement a serial command service with ESP-IDF Wi-Fi and NimBLE. The radio buttons control only the C3. For ROM download, hold its BOOT button, pulse its RESET, then release BOOT. J20 is GND, EN, BOOT, RX, TX from the radio's perspective. Connect a 3.3 V UART adapter with crossed data lines and common ground. Power separately and hold the RP2350 in reset or leave GP20 high impedance to prevent contention.

## Review and first article

KiCad 11 ERC and refilled PCB DRC with schematic parity reported zero violations, opens or parity differences. The BOM and placement reference sets match the exported schematic netlist. The project uses custom symbols with passive pin types, so ERC does not validate voltage compatibility or power sequencing. A separate copper check found no clearance or short violations. No PCBWay quote, fabrication, firmware validation or bench testing has taken place.

Start with USB alone and verify both rails and ROM enumeration in both cable orientations. Then test memory patterns at conservative QSPI clocks before raising speed. The two memory packages share a bus with layer changes. Check the core supply ripple during memory traffic, since the regulator layout differs from the [Raspberry Pi reference](https://datasheets.raspberrypi.com/rp2350/hardware-design-with-rp2350.pdf). Verify charging, source removal and reconnection with a battery simulator before connecting a pack. Test SD writes and the pixel during radio transmission. Check temperature and voltage at minimum cell voltage. Keep metal, cables and the cell clear of the overhanging antenna. No external USB transient suppressor is fitted. This is a bench prototype, not a qualified consumer product.
