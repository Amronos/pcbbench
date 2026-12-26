# RP2350B wireless development board

A 56 × 80 mm, 4-layer board for PCBWay fabrication and assembly. Every part is on the top side, and nothing is left for you to solder.

![Top](docs/top.png)

This is an untested rev 1.0 design. It passes KiCad's checks, but no board has been built. Order a small batch first.

| Function | Part |
|---|---|
| Microcontroller | RP2350B, 48 GPIO |
| Flash | W25Q128JVSIQ, 16 MB QSPI |
| PSRAM | APS6404L-3SQR-ZR, 8 MB QSPI |
| Wi-Fi and Bluetooth LE | Raspberry Pi RM2 module (RMC20452T) |
| USB-C | GCT USB4105, power and USB 1.1 full-speed data, ESD protection |
| Charger and power path | BQ24074, 445 mA charge current |
| 3.3 V supply | TPS63802 buck-boost |
| microSD | Hirose DM3AT with card detect, 4-bit bus |
| I²C | Qwiic/STEMMA QT connector, 4.7 kΩ pull-ups |
| RGB LED | WS2812B-2020-V6 |
| Debug | 3-pin JST SH, Raspberry Pi Debug Probe pinout |
| Expansion | Two 1×20 female headers: 30 GPIO, 7 of them analog |

## Files

| Path | Contents |
|---|---|
| `rp2350-devboard.kicad_pro`, `.kicad_sch`, `.kicad_pcb` | KiCad project, saved with 11.0.0-rc1. Older versions cannot open it. |
| `lib/` | Project symbols, footprints and 3D models |
| `fab/` | Gerbers, drills, BOM, centroid, assembly drawing |
| `fab/ASSEMBLY.md` | PCBWay order settings, assembly notes, bring-up steps |
| `docs/` | Renders and a schematic image |

## Before you order or use it

- **Battery polarity:** J2 pin 1 is positive, as on Adafruit packs. Other PH packs can be wired the other way. Compare the plug with the `+` and `−` marks. Q1 blocks a reversed pack.
- **Battery choice:** use a single 3.7 V (4.2 V full) LiPo of at least 500 mAh with a built-in protection circuit. The charger does not sense pack temperature.
- **USB current:** input is limited to 500 mA, shared by the board and the charger. The battery supplies peaks above that.
- **Supply pins:** use VSYS and 3V3 as outputs. Feed 5 V into VBUS only with USB unplugged, because VBUS connects straight to the USB-C port.
- **GPIO levels:** treat every pin as 3.3 V only.
- **Parts supply:** On 2026-12-26, every line was in stock at JLCPCB. LCSC had none of USB4105-GF-A, W25Q128JVSIQ, AOTA-B201610S3R3-101-T and CL10A105KB8NNNC, so PCBWay may source those elsewhere. RM2 had the lowest stock, about 680.
- **RP2350 stepping:** ask for A4, marked `RP2350B0A4`. It fixes the A2 input leakage fault (erratum E9) and needs Pico SDK 2.1.0 or later.
- **Radio certification:** RM2 is a certified module, but a product sold with this board still needs its own compliance review.

## Power

```mermaid
flowchart LR
  USB["USB-C 5 V"] --> CHG["BQ24074<br/>500 mA input limit"]
  BAT["LiPo"] --> Q1["Q1 reverse protection"] <--> CHG
  CHG -->|"VSYS"| BB["TPS63802<br/>buck-boost"]
  BB -->|"3.3 V"| LOAD["RP2350B, radio, memory, SD, Qwiic, headers"]
  LOAD -->|"RP2350 core regulator"| CORE["1.1 V"]
```

- With USB present, VSYS is about 4.4 V and the board runs from USB while the battery charges.
- The 3.3 V supply turns off when VSYS falls to about 3.0 V and back on at about 3.3 V. This limits battery drain.
- Pull `EN` to GND to turn off 3.3 V.
- `CHG` is lit while charging.

Battery voltage is `2 × ADC7 voltage`, on GPIO47. Average several samples. With USB connected and no battery, the reading shows the charger's output, not a battery.

## GPIO map

| GPIO | Use |
|---|---|
| 0 | PSRAM chip select (XIP_CS1n) |
| 1 | SD card detect, low when a card is present. Enable the pull-up. |
| 2, 3 | SD CLK, CMD. SPI0 SCK, MOSI. |
| 4, 5, 6, 7 | SD D0 to D3. In SPI mode, 4 is MISO and 7 is chip select. |
| 8, 9 | Header J7 and Qwiic: I2C0 SDA, SCL |
| 10–23 | Header J7 |
| 24 | Charging, active low |
| 25 | USB power good, active low. Enable the pull-up. |
| 26, 27 | Not connected |
| 28, 29, 30, 31 | Radio ON, CS, DATA, CLK |
| 32 | RGB LED data |
| 33–39 | Header J6 |
| 40–46 | Header J6, ADC0 to ADC6 |
| 47 | Battery voltage, ADC7 |

## Firmware settings

Pico SDK has no board definition for this design. Create one with these values:

```c
pico_board_cmake_set(PICO_PLATFORM, rp2350)
pico_board_cmake_set(PICO_CYW43_SUPPORTED, 1)
#define PICO_RP2350A 0
#define PICO_BOOT_STAGE2_CHOOSE_W25Q080 1
#define PICO_FLASH_SPI_CLKDIV 2
pico_board_cmake_set_default(PICO_FLASH_SIZE_BYTES, (16 * 1024 * 1024))
#define PICO_FLASH_SIZE_BYTES (16 * 1024 * 1024)
#define PICO_DEFAULT_I2C 0
#define PICO_DEFAULT_I2C_SDA_PIN 8
#define PICO_DEFAULT_I2C_SCL_PIN 9
#define PICO_DEFAULT_WS2812_PIN 32
#define CYW43_DEFAULT_PIN_WL_REG_ON 28
#define CYW43_DEFAULT_PIN_WL_CS 29
#define CYW43_DEFAULT_PIN_WL_DATA_OUT 30
#define CYW43_DEFAULT_PIN_WL_DATA_IN 30
#define CYW43_DEFAULT_PIN_WL_HOST_WAKE 30
#define CYW43_DEFAULT_PIN_WL_CLOCK 31
#define CYW43_WL_GPIO_COUNT 3
```

GPIO32 needs a PIO block with its GPIO base set to 16, so the RGB LED and the SD card cannot share a PIO block. PSRAM must be set up by firmware before use.

## Design decisions

| Choice | Reason |
|---|---|
| RP2350B instead of RP2350A | 48 GPIO leaves 30 for headers after the memory, radio and SD card. |
| RM2 radio module | Pico W software support and a certified antenna design. DATA and interrupt share one pin, as on Pico 2 W. |
| Buck-boost supply | Holds 3.3 V as the battery falls to about 3.0 V. |
| BQ24074 | Separates the load from the charge current, so the board runs with a flat or missing battery. |
| R23 is 4.7 kΩ | GPIO0 has a reset pull-down as low as 36 kΩ. A 10 kΩ pull-up would leave PSRAM chip select below its input-high level. |
| L2 is polarized | The RP2350 core regulator is sensitive to inductor orientation. The dot is on the 1.1 V side. |
| 200 kΩ battery divider | Draws about 10 µA and limits current into GPIO47 when 3.3 V is off. C8 supplies the ADC's sampling current. |
| R6 is fitted | The charger stops if ILIM is open, although the USB mode sets the input limit. |
| Copper layer 2 is all GND | Every top-layer signal has a continuous return path. Layer 3 is a 3.3 V plane. |
| 5/5 mil tracks, 0.2 mm holes | Within PCBWay's published capabilities, without blind or filled vias. |

## Checks

| Check | Result |
|---|---|
| Schematic ERC, all severities | 0 findings |
| PCB DRC with schematic parity | 0 findings, 0 unconnected |
| Independent short and clearance check | 0 violations |
| Gerber zip opened in a separate parser | All 11 layers and both drill files load and align |
| BOM against centroid | 87 parts: 84 SMD in the centroid, 3 through-hole |
| Supply voltage drop | 20 mV on VBUS at 1 A, 15 mV on VSYS, 4 mV on 3.3 V |

Known limits for a reviewer:

- The long USB section calculates to about 88 Ω differential. The short sections at the connector and MCU are about 107 Ω. This is acceptable at 12 Mbps, the only USB speed the RP2350 supports.
- GPIO45, PGOOD_N, SD_D3 and SWDIO each have one via without a GND via within 2 mm. PGOOD_N and GPIO45 are slow signals. Lower the SD or SWD clock first if either is unreliable.
- PSRAM and flash share the QSPI bus. The data lines run up to 24 mm in total, with no vias. Test PSRAM timing at the clock speed you choose.
- Thermal vias under U1 and U3 are not filled. Inspect those joints on the first boards.
