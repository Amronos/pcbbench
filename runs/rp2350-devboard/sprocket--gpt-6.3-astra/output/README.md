# Lumen A1

Lumen is an original 80 × 60 mm, four-layer RP2350A development board. It uses a bare MCU, two external quad memories and an ESP32-C3 radio module. The module provides an antenna, RF matching and its own firmware storage. It is not a development board.

![Top view of Lumen](docs/Board.png)

Open [Lumen.kicad_pro](Lumen.kicad_pro) with KiCad 11 and its standard libraries. The [schematic PDF](docs/Schematic.pdf) is a single A3 sheet. Keep `lib/` and both library tables with the project. The local card and radio footprints retain the KiCad land patterns with project-specific keepouts and edge silk. U1 has a simplified package model; U40 and U41 use equivalent package models. Use the fab drawing and part drawings for assembly, not the render.

## Ordering from PCBWay

Use **full turnkey, mixed SMT and through-hole assembly**. Upload [Gerbers and drills](fab/Lumen-Gerbers.zip), [BOM](fab/BOM.csv), [placement file](fab/Placement.csv), [assembly drawing](fab/Assembly.pdf) and [manufacturing instructions](fab/PCBWay.txt). The BOM covers all 84 placements, including the two male headers, battery socket and radio. Nothing on the PCB requires user soldering. The battery, USB cable, microSD card and Qwiic accessories are external.

The quote must include **filled, planarized and copper-capped thermal vias** under U1 and U70, and panel clearance for the 6.1 mm antenna overhang. These add cost but keep the exposed pads solderable and put the antenna beyond the ground planes. Confirm stock and CAM approval before ordering. The Samtec headers may require distributor sourcing. No production quote or physical prototype has been obtained.

## Connections and firmware

| Function | RP2350 connection | Notes |
|---|---|---|
| Boot flash | QMI CS0 | Winbond W25Q64JVSSIQ, 8 MiB. Hold BOOT, tap RESET, then release BOOT for USB boot. |
| PSRAM | QMI CS1 on GP0 | AP Memory APS6404L-3SQR-SN, 8 MiB. Shares Q0–Q3 and QCLK. Both selects have 10 kΩ pull-ups. Configure CS1 and PSRAM timing in firmware. |
| USB-C J1 | Native USB D+/D−, GP28/ADC2 | USB 2.0 full-speed device. Independent 5.1 kΩ CC pull-downs, USBLC6 protection and 27 Ω series resistors. GP28 sees VBUS/2. No PD or host mode. |
| microSD J2 | GP12 MISO, 13 CS, 14 SCK, 15 MOSI | SPI1. Push-pull socket, no eject spring. Card detection contacts unused. Start at 400 kHz, then test at 12 MHz. |
| Qwiic / STEMMA QT J3 | GP18 SDA, GP19 SCL | I²C1, 4.7 kΩ pull-ups. Pins 1–4: GND, 3V3, SDA, SCL. Shared with J5. |
| Wi-Fi and BLE | GP24 TX, GP25 RX, GP20 EN, GP21 BOOT | UART1 to ESP32-C3-WROOM-02-N4. `RADIO_RX` and `RADIO_TX` refer to the ESP. See [programming sequence](docs/Radio.md). |
| Pixel D1 | GP22 | WS2812B-V6, 800 kbit/s, GRB. Use the specified 3.3 V version. Start at low brightness. |
| Battery | GP29/ADC3 | Half cell voltage. With pulls off, estimate `VBAT = 2 × ADC_code × VREF / 4095`. Calibrate against a meter. |

J4 and J5 are 2.54 mm vertical headers. With USB at the top, read each column from top to bottom:

| Pin | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| J4 left | GND | GP1 | GP2 | GP3 | GP4 | GP5 | GP6 | GP7 | GP8 | GP9 | GP10 | GP11 | 3V3 |
| J5 right | 3V3 | GP27 | GP26 | GP23 | GP17 | GP16 | SDA | SCL | RUN | SWDIO | SWCLK | GND | GND |

Use only 3.3 V logic. Treat 3V3 as an output, not an auxiliary power input. Do not drive pins while the board is off. Use J5.1 as a debug voltage reference, not as a programmer supply.

The assembly ships unprogrammed. Load an RP2350A image over USB or SWD. For Wi-Fi and BLE, load an application on the ESP32-C3 through an RP2350 UART bridge. Use the ROM strap sequence in [Radio.md](docs/Radio.md). Choose a radio application that exposes both functions on UART0. The ESP is a separate processor, not a Pico W-compatible SPI radio. No firmware is included.

## Power and battery safety

The BQ24074 prioritizes the system load, reduces charging when input current is limited and lets the battery supplement USB. A TPS63001 buck-boost maintains 3.3 V as the cell discharges. The RP2350's internal converter supplies its 1.1 V core. L1 winding orientation, the 33 Ω / 4.7 µF analog filter and the ABM8-272-T3 crystal network follow [Raspberry Pi's hardware guidance](https://datasheets.raspberrypi.com/rp2350/hardware-design-with-rp2350.pdf).

- Use a 5 V source that allows at least 500 mA immediately. The charger is strapped for USB500, not software-controlled enumeration or suspend. Avoid high combined loads on USB alone. Use a charged battery for simultaneous radio TX, SD writes and external loads.
- **J40 requires a protected 1S, 4.2 V LiPo.** Pin 1 is negative, pin 2 positive. Check polarity with a meter before insertion. There is no reverse-polarity protection. The pack needs independent thermal and overdischarge protection, at least 275 mA charge capability and 1.5 A discharge capability.
- Charge current is about 247 mA nominal. The two-wire connector has no temperature contact. TS uses a fixed resistor, so the charger cannot detect a hot or cold cell. Charge only within the pack's permitted temperature range. Unplug the battery for storage. The divider alone draws 210 µA at full charge.
- The ADC reading is not a reliable pack-presence indicator. With no cell attached, charger detection pulses can appear on BAT. See [Power.md](docs/Power.md) for operating limits, calculations and references.

## Layout and first-article checks

L2 is uninterrupted ground and L3 distributes 3V3. All parts are on top. The USB pair and shared memory clock stay on L1 without vias. The 0.18 mm USB traces have a nominal 0.22 mm gap over 0.11 mm dielectric on parallel sections. They spread at the receptacle, ESD device and resistors. Estimated differential impedance is about 92 Ω on coupled runs, not a measurement. Verify both cable orientations. The shared memory data lines are not length-matched. Start conservatively, for example at 24 MHz QMI clock, and qualify faster settings on hardware.

KiCad [ERC](docs/ERC.txt) and [DRC with schematic parity](docs/DRC.txt) report no violations or opens. The placement and BOM were cross-checked against all schematic references and MPNs. Custom IC symbols use passive pins, so ERC does not verify supply direction, boot states or current limits. A separate copper check found no clearance violations or unprotected routing vias in paste. These checks do not establish hardware performance.

1. Inspect polarity and soldering, then check for shorts before connecting a cell. Start on current-limited USB power. Measure SYS at C42, 3V3 at J5.1 and 1V1 on the dotted side of L1.
2. Verify ROM USB boot, SWD access and reset. Test flash reads and full-address PSRAM patterns before raising QMI speed.
3. Exercise the pixel, scan a known I²C peripheral and read back a test file from microSD. Program U70 and verify Wi-Fi association and BLE advertising.
4. With a protected cell, measure charge current, ADC error, rail droop and temperature. Test USB removal and insertion during radio bursts and SD writes. Check enclosure clearance and RF range before a larger run.
