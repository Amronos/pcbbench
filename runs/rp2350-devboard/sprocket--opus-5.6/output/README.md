# Kestrel RP2350

A 26 × 78 mm RP2350B development board with wireless, LiPo power and a microSD slot. PCBWay can make the board and fit every part. Designed in KiCad 11.

![Kestrel, angled view](docs/angle.png)

> Rev 1.0 has not been built or simulated. Order a small first batch and run the [first power-up test](fab/ASSEMBLY.md#first-power-up-test) on it.

## What is on the board

| Function | Part | Notes |
|---|---|---|
| Microcontroller | RP2350B | 48 GPIO version, 12 MHz crystal |
| Flash | W25Q128JVSIQ | 16 MB QSPI |
| PSRAM | APS6404L-3SQR | 8 MB QSPI, chip select on GPIO19 |
| Wireless | Raspberry Pi RM2 | Wi-Fi 4 and Bluetooth 5.2 including LE, built-in antenna |
| USB-C | USB4105 with USBLC6 ESD protection | Power and USB 1.1 full-speed data |
| Charger | BQ25185 | Power path, 500 mA USB input limit, 300 mA charge, 4.2 V |
| 3.3 V supply | TPS631000 buck-boost | 3.3 V stays regulated as the cell drains |
| Battery input | JST PH, 2 pin | Reversed-battery protection |
| microSD | Molex 104031-0811 | 4-bit SDIO or SPI, card detect |
| I²C | JST SH, 4 pin | Qwiic / STEMMA QT, 2.2 kΩ pull-ups fitted |
| RGB LED | WS2812B-2020-V6 | One addressable LED |
| Debug | JST SH, 3 pin | Matches the Raspberry Pi Debug Probe cable |
| Headers | 2 × 20 pins, 2.54 mm pitch | 30 GPIO, 6 of them ADC inputs |

BOOT and RST buttons and a red charge LED complete the board.

## Files

| Path | Contents |
|---|---|
| `kestrel.kicad_pro` | KiCad project. The schematic has a root sheet and four subsheets. |
| `lib/` | Project symbols, footprints and 3D models |
| `docs/schematic.pdf` | Schematic for reading without KiCad |
| `fab/ORDER_NOTES.md` | Board specification and PCBWay order settings |
| `fab/ASSEMBLY.md` | Assembly instructions and first power-up test |
| `fab/kestrel-gerbers.zip` | Gerber and drill files. `fab/gerbers/` holds the same files unzipped. |
| `fab/kestrel-bom.xlsx`, `.csv` | Bill of materials |
| `fab/kestrel-centroid-top.csv`, `-bottom.csv` | Pick-and-place positions in mm |
| `fab/kestrel-assembly-drawing.pdf` | Part locations and pin 1 marks |
| `fab/kestrel-netlist.ipc` | IPC-D-356 netlist for the bare-board electrical test |

## Pins

Pin 1 of each header is at the antenna end. The bottom silkscreen labels every pin.

| Pin | Left header (J6) | Right header (J7) |
|---|---|---|
| 1 | GND | GND |
| 2 | GPIO26 | GPIO17 |
| 3 | GPIO27 | GPIO16 |
| 4 | GPIO28 | GPIO15 |
| 5 | GPIO30 | GPIO14 |
| 6 | GPIO31 | GPIO13 |
| 7 | GPIO32 | GPIO12 |
| 8 | RUN | GPIO11 |
| 9 | GND | GPIO10 |
| 10 | GPIO41 / ADC1 | GND |
| 11 | GPIO42 / ADC2 | GPIO9 |
| 12 | GPIO43 / ADC3 | GPIO8 |
| 13 | GPIO44 / ADC4 | GPIO7 |
| 14 | GPIO45 / ADC5 | GPIO6 |
| 15 | GPIO46 / ADC6 | GPIO5 / I²C SCL |
| 16 | GND | GPIO4 / I²C SDA |
| 17 | 3V3 | GPIO3 |
| 18 | 3V3_EN | GPIO2 |
| 19 | VSYS | GPIO1 |
| 20 | VBUS | GPIO0 |

- VBUS and VSYS are outputs. Do not feed power into them.
- VSYS is about 4.5 V on USB and follows the battery otherwise.
- Pull 3V3_EN to GND to switch off the 3.3 V supply.
- GPIO4 and GPIO5 are shared with the Qwiic connector.

### GPIO used on the board

| GPIO | Function | Firmware needs to know |
|---|---|---|
| 18 | USB power present | High with USB power |
| 19 | PSRAM chip select | Select the XIP_CS1n function |
| 20, 40 | Charger STAT2, STAT1 | Enable the internal pull-ups |
| 21 | Charger disable | Pulled low, so charging is on. Drive high to stop charging. |
| 22 | RGB LED data | |
| 23, 24, 25, 29 | Radio ON, data, CS, clock | Same pins as Pico 2 W |
| 33 | microSD card detect | Low with a card. Enable the internal pull-up. |
| 34, 35, 36–39 | microSD CLK, CMD, D0–D3 | Enable the internal pull-ups on CMD and D0–D3 |
| 47 | Battery voltage, ADC7 | Reads half the battery voltage |

For SPI access to the card, SPI0 has SCK on GPIO34, TX on GPIO35 and RX on GPIO36. Use GPIO39 as the chip select.

Pico SDK projects need a custom board header, because the SDK's `pico2_w` board assumes the smaller RP2350A and 4 MB of flash. Set `PICO_RP2350A` to 0 and `PICO_FLASH_SIZE_BYTES` to 16 MB.

### Charger status

| STAT1 (GPIO40) | STAT2 (GPIO20) | Red LED | Meaning |
|---|---|---|---|
| High | High | Off | Charged, disabled or no USB power |
| High | Low | On | Charging |
| Low | High | Off | Temporary fault, such as overheating |
| Low | Low | On | Latched fault, such as the 6-hour charge timer |

With no battery connected, STAT2 toggles and the LED can blink.

## Battery

Use a protected single-cell 4.2 V LiPo of about 300 mAh to 1500 mAh.

- **Check polarity first.** Pin 1 is +, as on Adafruit and SparkFun boards, but JST PH polarity is not standardized. The board marks + and − at the connector. Q1 and Q2 are there to block a reversed cell.
- Charging at 300 mA is too fast for many cells below 300 mAh.
- A safety timer stops charging after 6 hours, so cells above roughly 1500 mAh may not fill in one cycle.
- The board does not measure battery temperature. Do not charge below 0 °C or above 45 °C.

## Key design decisions

| Decision | Reason |
|---|---|
| RP2350B instead of RP2350A | The onboard functions use 18 GPIO. The larger chip still leaves 30 for the headers. |
| RM2 radio module | It uses the Pico 2 W software driver and has modular radio approvals, so the board needs no antenna design. |
| Buck-boost 3.3 V supply | A LiPo falls below the input a buck or linear regulator needs for 3.3 V. |
| 500 mA USB input limit | Within what a standard USB 2.0 port supplies. The battery covers higher peaks. |
| 4 layers | Ground sits directly under the top layer. The third layer distributes 3.3 V. |
| No SD pull-up resistors | The RP2350's internal pull-ups do the job and save five parts. |
| 10 kΩ / 18 kΩ USB sense divider | Low enough to overcome the GPIO leakage in RP2350 erratum E9. |
| No mounting holes | The antenna clearance and the connectors take the corners. The headers hold the board. |
| Headers under the board | It plugs into a breadboard with the buttons and connectors on top. |

The layout is original. The parts and copper around the RP2350's core regulator follow Raspberry Pi's published guidance, because that circuit is sensitive to layout and inductor direction. No existing board was copied.

## Notes for reviewers

### Checks run

| Check | Result |
|---|---|
| KiCad electrical rules (ERC) | 0 findings |
| KiCad design rules (DRC), all severities | 0 findings, 0 unconnected |
| Schematic against board | 0 differences |
| Exported Gerbers and drills | Rendered back and inspected |
| Parts availability, 28 December 2026 | Every part in stock at one or more suppliers |

### Worth a second look

- **RM2 supply:** LCSC does not stock it. PCBWay has to buy it from Digi-Key or Mouser.
- **Other supply gaps:** LCSC itself showed no stock of the flash, USB connector and core inductor. JLCPCB's parts store had all three. PCBWay should confirm its source when it quotes.
- **Core inductor L2:** it must be fitted with its marked end toward the dot. A reversed part can disturb the 1.1 V core supply.
- **USB impedance:** I estimate 90 to 92 Ω for the pair, based on an assumed stackup. PCBWay must confirm the stackup. The link runs at 12 Mbit/s, so it tolerates some error.
- **Signal return paths:** 16 of the 55 signal vias have no ground via within 2 mm. Most carry slow signals. A few carry microSD and radio signals, which are the first place to look if emissions tests fail.
- **Bottom layer reference:** bottom tracks run next to the 3.3 V plane, not ground.
- **Antenna:** keep metal, batteries and wiring away from the antenna end. The top 5 mm of the board has no copper.
- **Compliance:** the RM2 has modular approvals. A finished product still needs its own assessment.
- **KiCad version:** the files were saved by KiCad 11.0.0-rc1. KiCad 10 and older cannot open them.

The parts cost about $20 per board at single-unit prices, before PCBWay's fabrication, assembly and shipping.
