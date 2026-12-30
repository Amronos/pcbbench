# RP2350B Wireless LiPo Dev Board (rev A)

A 33 x 83 mm RP2350B board with flash, PSRAM, Wi-Fi/Bluetooth LE, USB-C, LiPo charging, microSD, Qwiic and an RGB LED. It is designed for full fabrication and assembly by PCBWay. **It has not been built or tested on hardware.**

![Top view](docs/top.png)

## What is on it

| Function | Part | Notes |
|---|---|---|
| MCU | RP2350B (QFN-80) | 12 MHz crystal, internal 1.1 V switching regulator |
| Flash | W25Q128JV, 16 MB | QSPI, boot device |
| PSRAM | APS6404L, 8 MB | Shares the QSPI bus, chip select GP0 (XIP CS1) |
| Wi-Fi + BLE | Raspberry Pi RM2 (CYW43439) | Same GPIOs as Pico 2 W |
| USB-C | USB4105 | 5 V in, USB 1.1 full speed; ESD protection; 5.1 k CC resistors |
| Charger | BQ24074 | Power path; 500 mA USB limit; about 495 mA charge current |
| 3.3 V supply | TPS631000 buck-boost | Holds 3.3 V over the whole battery range |
| microSD | Hirose DM3AT | 4-bit SDIO or SPI, card detect |
| Qwiic / STEMMA QT | JST SH 4-pin | I2C0, 3.3 V, 4.7 k pull-ups |
| RGB LED | WS2812B-2020-V6 | GP20 |
| Other | BOOT, RESET, user LED, power and charge LEDs, SWD (JST SH 3-pin), two 1x20 headers | |

## Pinout
Headers point down for a breadboard; the rows are 25.4 mm apart. Pin 1 is nearest the USB connector.

| J6 (left) | | J7 (right) | |
|---|---|---|---|
| 1 | GP4 / SDA | 1 | VBAT |
| 2 | GP5 / SCL | 2 | VSYS |
| 3-6 | GP6-GP9 | 3 | VBUS |
| 7 | GND | 4 | +3V3 |
| 8-13 | GP10-GP15 | 5 | 3V3_EN (pull low to switch 3.3 V off) |
| 14 | GND | 6 | GND |
| 15-18 | GP16-GP19 | 7-13 | GP46/A6 down to GP40/A0 |
| 19 | GP21 | 14 | GND |
| 20 | GP22 | 15 | RUN |
| | | 16-20 | GP32, GP31, GP30, GP28, GP27 |

SWD connector J5: 1 SWCLK, 2 GND, 3 SWDIO (Raspberry Pi debug probe order). Qwiic J4: 1 GND, 2 3.3 V, 3 SDA, 4 SCL.

GPIOs used on the board:

| GPIO | Use | GPIO | Use |
|---|---|---|---|
| 0 | PSRAM chip select | 24 | Radio data / IRQ |
| 1 | Battery sense enable (high = on) | 25 | Radio chip select |
| 2 | Charging, active low | 26 | User LED (high = on) |
| 3 | USB power good, active low | 29 | Radio clock |
| 4, 5 | I2C0 (Qwiic and header) | 33 | microSD card detect |
| 20 | RGB LED data | 34, 35, 36-39 | microSD CLK, CMD, D0-D3 (SPI: SCK 34, MOSI 35, MISO 36, CS 39) |
| 23 | Radio power on | 47 | Battery voltage (ADC7) |

### Firmware notes
- Build for the RP2350**B** (48 GPIO). For the Pico SDK: `PICO_RP2350A=0`, 16 MB flash, PSRAM CS on GP0, default CYW43 pins.
- GP2 and GP3 come from open-drain outputs: enable the internal pull-ups to read them. The LEDs work without firmware.
- Battery: set GP1 high, wait a few tens of ms, read ADC7, multiply by 2, set GP1 low.
- 4-bit SDIO needs PIO with its GPIO base set to 16, because the pins are above GP31.
- Bootloader: hold BOOT, tap RESET, release BOOT.

## Key decisions
- **RP2350B, not A.** PSRAM, radio and 4-bit SD use many pins; the B version still leaves 30 GPIOs on the headers, seven of them analogue.
- **RM2 module.** It has its own antenna and radio certification work, and works with the standard Pico W drivers. A chip-level radio would need RF tuning. It is a radio component, not a development board.
- **Buck-boost supply.** A linear or buck regulator would lose 3.3 V while the cell still has charge left.
- **Conservative USB current.** The input limit is fixed at 500 mA, which any USB port can supply. The system has priority; charging slows down when the board needs power, and the battery helps with peaks.
- **Battery sense is switched**, so the divider does not drain the cell.
- **RP2350 core regulator** follows the datasheet: the recommended polarised Abracon inductor, capacitor placement and copper cut-out.
- **Stack-up:** signals / solid ground / 3.3 V and supply rails / signals. No blind vias, no filled vias, 5 mil minimum.
- **All SMD parts on top.** Only the two headers are on the bottom.
- The circuit follows the chip makers' datasheets and hardware design guides. The layout is original.

## Limits and warnings
- **Check battery polarity.** J2 pin 1 is +, the one nearer the USB connector (marked + and - on both sides). This matches Adafruit packs; some other packs are reversed. **There is no reverse-polarity protection.**
- Use a protected single-cell 4.2 V LiPo of **at least 500 mAh**. Charging is not temperature-controlled: the charger's sensor input has a fixed resistor.
- The header VBAT pin is connected directly to the cell. VBUS is the unprotected USB rail; do not feed it while USB is plugged in.
- Header GPIOs are 3.3 V logic. Avoid more than 3.3 V on GP40-GP46.
- Keep metal and the battery away from the antenna end. The RM2 datasheet asks for clear space 13.5 mm beyond the board edge too.
- There are no mounting holes.
- A finished product may still need its own EMC/radio approval, even with a certified module.

## What was checked
| Check | Result |
|---|---|
| ERC | 0 errors, 0 warnings |
| DRC with PCBWay limits, including schematic match | 0 errors, 0 unconnected |
| DRC warnings | 5 cosmetic silkscreen overlaps; 47 "differs from library" (thicker silkscreen lines, connection settings, tiny rounding). Pads were compared with the libraries and match |
| Gerbers against schematic netlist | 0 shorts, 0 opens, all 104 nets |
| BOM against centroid | Same 91 parts |
| By eye | Every copper layer, silkscreen, assembly drawings, 3D views |

**Not checked:** no simulation, thermal, signal-integrity or RF measurement was done. USB traces are not impedance controlled (full speed only). The APS6404L pinout was compared with the equivalent ESP-PSRAM64H datasheet, because its own could not be downloaded. Five parts (J2, U1, U4, U6, D1) have no 3D model, so they are missing from the STEP file and 3D views.

Suggested bring-up: power from a current-limited 5 V source without battery, check 3.3 V and 1.1 V, load firmware over USB, then test the battery.

## Files
| Path | Content |
|---|---|
| `boards/rp2350-devboard/` | KiCad project, with project library in `lib/` |
| `fab/` | Order package. Start with `fab/PCBWAY-NOTES.md` |
| `fab/export.py` | Rebuilds the package; stops if ERC or DRC reports an error |

The project was saved with KiCad 10.99 (development build). **KiCad 10.0 or older may refuse to open it**; use a 10.99/11 build. The PDFs, Gerbers and STEP open anywhere.
