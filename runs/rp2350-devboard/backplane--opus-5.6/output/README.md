# Kestrel: RP2350 development board, rev A

A breadboard-friendly RP2350 board with Wi-Fi/Bluetooth LE, LiPo power, microSD and Qwiic, designed in KiCad 10 for turnkey PCB fabrication and assembly at PCBWay.

**Status: design complete and checked by software. No board has been built or tested yet.** Order a small first batch and bring it up before any larger run.

| Top | Bottom |
|---|---|
| ![top](docs/board-top.png) | ![bottom](docs/board-bottom.png) |

The renders lack bodies for U1, U2, U4, U7, D3, J2 and J3 because the KiCad library has no 3D model for them. They are in the BOM and get assembled.

## Specification

| Requirement | Implementation |
|---|---|
| RP2350 | U1 RP2350A, QFN-60, stepping A4 |
| QSPI flash | U5 W25Q128JVSIQ, 16 MB |
| PSRAM | U6 APS6404L-3SQR-ZR, 8 MB, on the same QSPI bus, chip select GPIO8 |
| USB-C power and data | J1, USB 2.0 full speed, 5.1 k CC resistors, ESD array U8 |
| LiPo charger with power path | U2 BQ24074, 297 mA charge current, USB input limited to 500 mA, J2 JST-PH |
| Battery voltage monitoring | U4 MAX17048 fuel gauge: voltage and state of charge over I2C (0x36), alert on GPIO15 |
| Wi-Fi and Bluetooth LE | U7 Raspberry Pi RM2 module (CYW43439), on-board antenna |
| microSD | J3 push-pull socket, SPI, card detect |
| Qwiic / STEMMA QT | J4 JST-SH 4-pin, 3.3 V |
| Addressable RGB LED | D3 WS2812B-2020 |
| My additions | 3.3 V 2 A buck-boost (U3), SWD connector for the Raspberry Pi Debug Probe (J5), BOOT and RESET buttons, charge LED, user LED, two 16-pin headers with 21 GPIO |

Board: 25.4 x 84 mm, 4 layers, 1.6 mm, ENIG. Two M2.5 holes at the USB end. Header rows are 22.86 mm (0.9 in) apart.

## Pinout

USB connector at the top, seen from above.

| J6 (left) | J7 (right) |
|---|---|
| 3V3 | VBUS (USB 5 V) |
| GND | VSYS |
| GPIO0 / UART0 TX | VBAT |
| GPIO1 / UART0 RX | 3V3_EN (pull low = 3V3 off) |
| GPIO2 / SPI0 SCK (shared with SD) | 3V3 |
| GPIO3 / SPI0 MOSI (shared with SD) | GND |
| GPIO4 / SPI0 MISO (shared with SD) | GPIO28 / A2 |
| GPIO5 | GPIO27 / A1 |
| GPIO6 / I2C1 SDA (Qwiic, fuel gauge) | GPIO26 / A0 |
| GPIO7 / I2C1 SCL (Qwiic, fuel gauge) | GPIO22 |
| GND | GPIO21 |
| GPIO11 | GPIO20 |
| GPIO12 | GPIO19 |
| GPIO13 | GPIO18 |
| RUN (reset) | GPIO17 |
| GND | GPIO16 |

On-board only: GPIO8 PSRAM CS, 9 SD CS, 10 SD detect (low = card in), 14 RGB LED, 15 battery alert, 23/24/25/29 radio. The user LED is on the radio's WL_GPIO0 and USB-present sensing on WL_GPIO2, as on a Pico W.

**Firmware:** the GPIO map follows SparkFun's Thing Plus RP2350, so its existing targets should work: `PICO_BOARD=sparkfun_thingplus_rp2350` in the Pico SDK, `SPARKFUN_THINGPLUS_RP2350` in MicroPython. Not tried on hardware.

## Key decisions

- **RP2350A stepping A4 only.** It fixes erratum E9 (GPIO input leakage latch). The BOM has the exact order code, SC1509-A4.
- **RM2 module instead of a bare radio.** It brings its own antenna and matching, so there is no RF layout to get wrong. All copper is removed under the antenna end, which is why the board has holes only at the USB end.
- **Buck-boost instead of an LDO.** 3.3 V holds over the whole LiPo range. R8/R9 switch the rail on at VSYS 3.25 V rising and off at 2.96 V falling.
- **Hard-wired charge and input limits.** 500 mA input suits any USB port. On USB, VSYS is about 4.4 V and the load has priority; the battery fills in when the load exceeds the USB limit.
- **RGB LED runs from VSYS**, not 3V3. The chosen version (V6) accepts 3.3 V data at that supply.
- **Core regulator** follows Raspberry Pi's minimal design: same parts, polarised inductor and placement. Changed: +1V1 is spread by a top-side pour and ring under the chip, since the 4-layer stack frees that area.
- **4 layers.** In1 is unbroken GND, In2 is +3V3 with a VSYS area. No impedance control: USB is full speed only.
- **Headers fitted by PCBWay from below.** Everything else is on top, so there is one reflow pass.
- **Hidden references.** Resistor and capacitor references did not fit on the silkscreen. They are in `fab/kestrel-assembly-drawing.pdf`.

## Limits: read before use

- **Use a protected single-cell LiPo of 300 mAh or more.** Smaller cells would be charged above 1C.
- **Check battery polarity.** + is the pin nearer the USB connector (Adafruit/SparkFun convention). There is **no reverse-polarity protection**; a reversed battery will damage the board.
- **No cell temperature sensing.** R6 replaces the thermistor. Do not charge outside the cell's rated temperature range.
- Do not feed 5 V into VBUS while USB is connected. The pin is tied directly to the connector and is not fused.
- With no battery fitted, the red charge LED may flicker. That is normal for this charger.
- Heavy Wi-Fi, PSRAM, SD and external loads together can exceed the 500 mA USB budget. Fit a battery for those peaks.
- The SD card shares SPI0 with the header; use separate chip selects.
- The radio module is rated -30 to 70 °C, which limits the whole board.
- RM2 is a certified module, but a finished product using it still needs its own compliance review.

## What a reviewer should look at first

1. **Antenna end (U7):** clearance on all four layers and enclosure material nearby.
2. **Core regulator (L2, C11, C12, U1 pins 46 to 50):** C11/C12 use a wide-gap 0402 land so the switch node passes between the pads.
3. **I2C length.** SDA is about 100 mm and SCL about 74 mm on the board. Fine at 400 kHz with the 4.7 k pull-ups; validate before using 1 MHz or long Qwiic chains.
4. **C32/C33** sit about 8 mm from the SD socket's supply pin, joined through the planes. There was no closer spot.
5. **QSPI at high clock.** The bus is short and mostly planar, but PSRAM timing must be verified on hardware.
6. **U2, U3 thermal behaviour** at full charge plus full load has not been calculated or measured.

## Checks done

| Check | Result |
|---|---|
| ERC | 0 errors, 0 warnings |
| DRC with schematic parity, PCBWay limits | 0 errors, 0 unconnected, 9 silkscreen warnings |
| Netlist against a separately written connection list | match (76 nets, 359 pins) |
| Gerber and drill files against the schematic netlist | 0 shorts, 0 opens |
| BOM against centroid | same 91 parts |
| Part availability on 25 December 2026 | all found active at a distributor; stock changes, so re-check when ordering |

The 9 silkscreen warnings are library outlines clipped at the board edge or by neighbouring pads. They do not affect function.

Not done: hardware tests, circuit simulation, thermal simulation, RF or EMC measurement, a PCBWay quote or their DFM check.

## Files

- `boards/kestrel/`: KiCad project, schematic, PCB and project libraries (KiCad 10 or newer)
- `fab/`: `kestrel-gerbers.zip`, BOM (.xlsx and .csv), centroid, assembly drawing, schematic PDF, STEP, ERC/DRC reports, and **`FAB-NOTES.md`** with the PCBWay order options and assembly instructions
- `tools/make_fab.sh`: regenerates `fab/` from the KiCad files

**To order:** upload `kestrel-gerbers.zip`, choose the options in `FAB-NOTES.md`, select turnkey assembly, and attach the BOM, centroid, assembly drawing and notes.

## Sources

- [RP2350 datasheet](https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf) and [Hardware design with RP2350](https://datasheets.raspberrypi.com/rp2350/hardware-design-with-rp2350.pdf)
- [PCBWay capabilities](https://www.pcbway.com/capabilities.html)
- [Molex 104031-0811 drawing](https://www.molex.com/pdm_docs/sd/1040310811_sd.pdf)
- Manufacturer datasheets for BQ24074, TPS63802, MAX17048, RM2, W25Q128JV and APS6404L
