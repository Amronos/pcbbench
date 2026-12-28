# Kestrel-2350

An RP2350B development board with Wi-Fi, Bluetooth LE, LiPo charging and microSD, designed in KiCad for full fabrication and assembly by PCBWay.

**Status: rev A, never built or powered.** It passes KiCad's electrical and design-rule checks, but nothing here has been tested on hardware. Order a small first batch.

| Top | Bottom |
|---|---|
| ![top](images/top.png) | ![bottom](images/bottom.png) |

Some 3D models (including U3, U4, U7, D4, J2 and J3) are missing from the renders and the STEP file. Those parts are in the design, BOM and centroid.

## What is on it

| Function | Part | Notes |
|---|---|---|
| MCU | RP2350B, **A4 stepping** (U4) | QFN-80, 48 GPIO, 12 MHz crystal |
| Flash | W25Q128JVPIQ (U5) | 16 MB QSPI |
| PSRAM | APS6404L-3SQR-SN (U6) | 8 MB, chip select on GP47 |
| Wi-Fi / BLE | Raspberry Pi RM2 (U7) | CYW43439: 2.4 GHz Wi-Fi 4, Bluetooth 5.2, on-module antenna |
| USB-C | USB4105 (J1) + USBLC6-2SC6 | Power and USB 1.1 full-speed data |
| Charger / power path | BQ24074 (U2) | 494 mA charge, about 500 mA USB input limit |
| 3.3 V supply | TPS63802 buck-boost (U3) | 2 A converter |
| microSD | Molex 104031-0811 (J3) | 4-bit SDIO or SPI, card detect |
| Qwiic / STEMMA QT | JST-SH 4-pin (J6) | I2C0, 3.3 V, 4.7 kΩ pull-ups |
| RGB LED | WS2812B-2020-**V6** (D4) | GP22 |
| Debug | JST-SH 3-pin SWD (J7) | Fits the Raspberry Pi Debug Probe cable |
| Controls | BOOT, RESET, ON/OFF slide switch | |
| Status LEDs | CHG (amber), USB (green), user LED (green) | |

34 × 85.5 mm, 4 layers, all SMD parts on top, two 1×22 headers underneath. Header rows are 25.4 mm (1.0 in) apart, so it fits a breadboard.

## Pinout

USB connector at the top, viewed from the component side.

| Left (J4) | Pin | Right (J5) |
|---:|:---:|:---|
| GND | 1 | VBUS (5 V **out**, from USB) |
| GP0 | 2 | VSYS (3.0–4.4 V **out**) |
| GP1 | 3 | GND |
| GP2 | 4 | 3V3 out |
| GP3 | 5 | EN (pull low to turn 3V3 off) |
| GP4 / Qwiic SDA | 6 | RUN (reset, active low) |
| GP5 / Qwiic SCL | 7 | GP45 / ADC5 |
| GND | 8 | GP44 / ADC4 |
| GP6 | 9 | GP43 / ADC3 |
| GP7 | 10 | GP42 / ADC2 |
| GP8 | 11 | GP41 / ADC1 |
| GP9 | 12 | GP40 / ADC0 |
| GP10 | 13 | GND |
| GP11 | 14 | GP32 |
| GND | 15 | GP31 |
| GP12 | 16 | GP30 |
| GP13 | 17 | GP28 |
| GP14 | 18 | GP27 |
| GP15 | 19 | GP26 |
| GP16 | 20 | GP21 |
| GP17 | 21 | GP20 |
| GP18 | 22 | GP19 |

EN is pulled up to VSYS, **not** 3.3 V. Drive it open-drain only.

### GPIO used on the board

| GPIO | Use |
|---|---|
| 22 | RGB LED data |
| 23, 24, 25, 29 | RM2: power on, data, chip select, clock (same as Pico W) |
| 33 | microSD card detect: low = card in. Enable the internal pull-up |
| 34, 35 | SD CLK, CMD (SPI0 SCK, MOSI) |
| 36–39 | SD D0–D3 (SPI0: MISO = GP36, CS = GP39) |
| 46 | Battery voltage (ADC6), battery ÷ 2 |
| 47 | PSRAM chip select |
| RM2 GPIO 0 / 1 / 2 | User LED / 3V3 forced-PWM mode / USB present |

## Power

```
USB-C 5V ─► BQ24074 ─► VSYS (4.4 V on USB, battery voltage otherwise) ─► TPS63802 ─► 3V3
                │
 LiPo ◄─ Q1 ◄───┘
```

- **The load comes first.** The board runs from USB while charging. If the load and charger together need more than the USB limit, charging slows; the battery then supplements the load.
- **USB input is limited to about 500 mA**, whatever the source. This is safe on any USB port without negotiation.
- **Charge current is 494 mA.** Use a cell of 500 mAh or more, or raise R3 (I = 890 / R3) for a smaller one.
- **OFF disables the 3.3 V supply only.** The battery still charges. VSYS, the RGB LED supply and the 1 MΩ + 1 MΩ battery divider (about 2 µA) stay on.
- **Battery reading:** `VBAT = ADC6 voltage × 2`. The divider is high impedance with a 100 nF capacitor, so sample slowly.

## Key design decisions

| Decision | Why |
|---|---|
| RP2350B rather than RP2350A | With flash, PSRAM, radio and 4-bit SD fitted, it still leaves 33 GPIO on the headers, including 6 ADC inputs |
| RM2 module rather than a bare radio chip | It carries its own antenna and modular radio approvals, and uses the Pico W software stack |
| RM2 on Pico W pin numbers | Reuses the SDK's existing pin defaults |
| Buck-boost rather than an LDO | Holds 3.3 V as the battery falls below 3.5 V |
| BQ24074 power path | True load sharing, rather than hanging the load on the battery while charging |
| No card-eject spring on the microSD socket | Push-pull type; simpler and reliable to source |
| WS2812B V6 on VSYS | Its logic threshold accepts 3.3 V data, so no level shifter is needed |
| RP2350 regulator area | Follows the datasheet layout, with the specified polarised inductor and copper cut out under the switching node |
| 4 layers with an unbroken ground plane | Return path for USB, QSPI and SD, and a clean 3.3 V plane |
| No vias in small pads | Avoids paid via filling. Only the thermal pads of U2, U4 and U5 have vias, tented |

## Ordering from PCBWay

Everything is in [`fab/`](fab/):

1. Upload `kestrel2350_gerbers.zip`. Choose 4 layers, 1.6 mm, ENIG, 0.2 mm minimum hole, 5 mil track/space, tented vias.
2. Choose assembly, **turnkey**, top side, and mention the two through-hole headers fitted from the bottom.
3. Upload `kestrel2350_bom.xlsx`, `kestrel2350_centroid.csv` and `kestrel2350_assembly.pdf`.
4. Attach `PCBWay_order_notes.txt`, or paste it into the order remarks. It has the full specification.

**Sourcing risks to raise when quoting:** the L2 inductor (no substitute), the RM2 module (sold by DigiKey and Mouser as SC1169), the RP2350B in A4 stepping, the V6 version of the LED, and SW1, which had very low LCSC stock when checked. LCSC numbers in the BOM are references; recheck stock.

## Firmware setup

Nothing is preloaded. Hold BOOT, tap RESET, release BOOT, and the board appears as a USB drive.

It needs its own Pico SDK board header. Starting point (**not compiled or tested**):

```c
#define PICO_RP2350A 0                       // RP2350B, 48 GPIO
#define PICO_FLASH_SIZE_BYTES (16 * 1024 * 1024)
#define PICO_BOOT_STAGE2_CHOOSE_W25Q080 1
#define PICO_DEFAULT_I2C 0
#define PICO_DEFAULT_I2C_SDA_PIN 4
#define PICO_DEFAULT_I2C_SCL_PIN 5
#define PICO_DEFAULT_WS2812_PIN 22
// Copy the CYW43_* pin definitions from the SDK's pico2_w.h unchanged.
```

- **PSRAM** must be set up by your code: set GP47 to its `XIP_CS1n` function and configure the second QMI window.
- **4-bit SD** needs a PIO driver. The pins are above GP31, so that PIO block needs its GPIO base set to 16. The radio also uses PIO; put it on a different block.

## For the reviewer

**Safety**
- **Check battery polarity.** J2 pin 1 is + (Adafruit/SparkFun convention), marked on both sides. JST-PH packs from other sellers are often reversed.
- **Q1 may not protect against a reversed battery while USB is connected.** It blocks one when the battery is the only source. With USB present the charger can turn Q1 on, leaving only the charger's own current limiting. This is analysis, not a test.
- **Use a cell with its own protection circuit.** There is no temperature sensing: the charger's TS input has a fixed 10 kΩ resistor. The board has no separate undervoltage cutoff.
- **VBUS and VSYS header pins are outputs.** Do not feed power into them.

**Limits**
- Wi-Fi, charging and external loads share the 500 mA USB budget. Heavy loads will draw on the battery, or brown out without one.
- The RGB LED is slightly out of specification (3.3 V minimum) when the battery falls below 3.3 V.
- Qwiic pull-ups (4.7 kΩ) are always connected to GP4 and GP5.
- Keep metal away from the antenna end and use nylon M2 screws there. The mounting holes are not perfectly symmetrical; take positions from the drill file.
- The radio module's approvals do not replace product-level EMC testing.

**Worth checking closely**
- General signals were autorouted with Freerouting. USB, crystal, regulator, charger, buck-boost and flash routing was placed by hand coordinates.
- PSRAM shares the QSPI bus through longer branches. Validate it at your target clock; reduce the clock if you see errors.
- USB is about 90 Ω by calculation, but not ordered as controlled impedance.
- RM2, TPS63802 and the 4.7 µF regulator capacitor footprints are custom, drawn from datasheets. Compare them against the drawings before a large order.
- Most designators are only in the assembly drawing, because the board is too dense for them on the silkscreen.

**Checks run on these files**

| Check | Result |
|---|---|
| ERC, all severities | 0 violations |
| DRC, all severities, zones refilled | 0 violations, 0 unconnected |
| Schematic-to-PCB parity | 0 differences |
| BOM, centroid and PCB designators | 98 parts, all match |
| Gerbers | Mask, paste and silkscreen rendered and inspected |
| Simulation, thermal, RF, hardware test | **Not done** |

## Files

| Path | Contents |
|---|---|
| `kestrel2350.kicad_pro` | Open this. Needs **KiCad 11** (made with 11.0.0-rc1) |
| `*.kicad_sch` | Top sheet plus power, MCU, memory, wireless and I/O |
| `kestrel2350.kicad_pcb` | Board layout |
| `lib/` | All symbols and footprints used; no external libraries needed |
| `fab/` | PCBWay manufacturing package |
