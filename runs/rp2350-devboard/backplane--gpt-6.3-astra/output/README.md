# Orbit A

Orbit is a 74 × 55 mm RP2350A development board with 16 MiB NOR flash, 8 MiB pseudo-static RAM, removable storage and a programmable Wi-Fi and Bluetooth LE coprocessor. The processor, clock, memory, charging and conversion circuits are discrete board-level designs. The ESP32-C3-WROOM-02-N4 integrates the RF circuit, flash and antenna. Its antenna overhangs the board. Leave the end clear of metal, cables and the cell.

Open [Orbit.kicad_pro](boards/Orbit/Orbit.kicad_pro) with the Backplane KiCad 10.99.0-bp.17.3 runtime. Keep the matching rules file with it. The project includes a [schematic drawing plan](boards/Orbit/plan.json) and [expected connections](boards/Orbit/connections.txt). The KiCad files are the design of record. The production directory is [fab](fab/), with [turnkey build instructions](fab/Assembly-notes.md). Run ./release.sh from this checkout with the same KiCad CLI to regenerate production outputs and check reference coverage.

## Interfaces

| Function | Wiring | Use |
|---|---|---|
| J1 USB-C | Native full-speed USB, 27 Ω series pair, independent 5.1 kΩ CC sinks | 5 V sink only. Hold SW1 BOOT while tapping SW2 RESET to enter the ROM loader. Firmware should force VBUS detection for device mode because no VBUS sense GPIO is wired. |
| U2 / U3 | Dedicated QSPI, GP19 QMI CS1 | Boot from U2. Configure CS1 for the 3.3 V AP Memory device before use. Begin at conservative clock rates and test the full address range. |
| U4 radio | GP0 UART0 TX to IO20, GP1 RX from IO21, GP2 EN, GP3 IO9 | Both control signals have external pull-ups. Drive low or release. Use 3.3 V signalling only. |
| J2 microSD | SPI1 GP8 MISO, GP9 CS, GP10 SCK, GP11 MOSI | Start at 400 kHz, select SPI mode with CS low during CMD0. Poll for media. Detect contacts unused. |
| J3 battery | JST PH 2 mm, pin 1 positive, 2 ground | Verify the mating harness with a meter before insertion. Connector polarity varies between packs. |
| J4 Qwiic / STEMMA QT | JST SH 1 mm, pins 1–4 GND, 3V3, GP4 SDA, GP5 SCL | I²C0 with 4.7 kΩ pull-ups. Check parallel pull-ups on chained modules. |
| J5 expansion | Pins 1–8 3V3, GP12, GP13, GP14, GP15, SWCLK, SWDIO, GND | 2.54 mm male header. Use 3V3 as probe reference. Do not drive the board supply from a probe. |
| D1 | GP6 via 330 Ω, powered by VSYS | WS2812B-2020, 800 kbit/s GRB. Keep brightness low. Below the LED supply rating on battery, turn the pixel off. |

### Firmware bring-up

The factory build is blank. Use USB to load an RP2350 UART bridge first. Have the bridge assert GP3 low, pulse GP2 low then release GP2, wait for ESP ROM startup and release GP3. Forward USB serial to UART0 at 115200 bit/s and use esptool with automatic reset suppressed to load an ESP-IDF application supporting Wi-Fi and BLE. Release both controls and pulse EN to run. The board has no separate USB path to the ESP. Application firmware and radio certification are outside the fabrication package.

## Power and cell handling

U5 is the BQ24074 with the 500 mA USB input setting and approximately 297 mA programmed fast charge (3 kΩ ISET). Default safety timers and termination are enabled. The system load has priority and can reduce the charge current. Use a 5 V source allowing at least 500 mA. There is no USB PD negotiation or dynamic enforcement of pre-enumeration or suspend current. Avoid simultaneous peak radio, card, LED and external loads on USB alone. Verify supply dips with the intended workload.

Use only a protected single-cell 4.2 V LiPo rated for at least 300 mA charging and 1 A discharge. A fixed TS resistor emulates normal temperature. The charger does **not** monitor cell temperature. Use a pack with independent thermal protection and stay within its specified charge temperatures. No pack reverse-polarity protection or mechanical disconnect is fitted. Unplug the pack for storage.

U6 uses a 1 µH inductor and 560 kΩ / 100 kΩ feedback divider for 3.3 V. The RP2350 internal regulator supplies VCORE through L1, with a 33 Ω / 4.7 µF analogue supply filter. ADC3 on GP29 reads VBAT through equal 100 kΩ resistors with 100 nF filtering. Disable pulls and digital input, allow at least 25 ms to settle and estimate volts as 2 × measured ADC reference × raw / 4095. Calibrate against a meter. Readings with no cell attached can reflect charger detection pulses.

## Production review

The board uses one top-side assembly pass plus soldering for J5 and the USB shield. The 35 BOM lines cover all 81 installed components, including both buttons and the header. The BOM and placement file are exported from the same project. Reference designators are on the assembly drawing. The physical legend identifies the user interfaces. Some KiCad 3D models are absent, including the MCU, charger, converter, pixel and battery socket. Their footprints and manufacturing data are present.

**Request a turnkey engineering review and a first article.** PCBWay offers [via-in-pad processing](https://www.pcbway.com/pcb_prototype/PCB_Via_in_Pad.html). This layout depends on planar filled and copper-capped vias, including 0.20 mm holes with 0.40 mm lands, so it needs an advanced fabrication quote. The KiCad rules encode the local fine clearances. Do not use an open-via process. The [assembly package](fab/) follows PCBWay's [file checklist](https://www.pcbway.com/helpcenter/pcb_assembly_ordering/What_files_are_requested_for_assembly_production_.html). No supplier acceptance, parts reservation, prototype or physical test has occurred.

The two DRC warnings identify the vertical lines on U4's silkscreen at the antenna overhang. These terminate outside the board and are clipped in production. Review [ERC](review/ERC.txt) and [DRC](review/DRC.txt) alongside the drawings. The board uses ground pours on both outer layers, with internal ground and 3.3 V pours and a few internal signal traces. The LX cutout is on the inner layers. L1 uses a compatible 2016 metric land pattern with the marked end to VCORE. Verify the tape and dot orientation against the vendor drawing before reflow.

### First article checks

1. Inspect the fine-pitch lands and capped vias. Check resistance to ground at VBUS, VSYS, VBAT and 3V3 before power. Start on current-limited 5 V without a cell and check VSYS, 3.3 V and the nominal 1.1 V core.
2. Check crystal startup, USB enumeration in both plug orientations and recovery with BOOT and RESET. The USB traces are short top-layer runs with discrete 27 Ω series resistors. Impedance and USB compliance have not been measured. There is no external USB ESD array.
3. Scope VCORE at C26 and the 3.3 V rail at U4 under combined load. Verify memory read margin at the intended clock. QSPI uses a shared bus with vias and unequal branches, including multiple clock layer transitions. Test flash integrity and walking-bit PSRAM patterns over temperature before raising the clock.
4. Confirm radio download and normal boot, then run Wi-Fi traffic and BLE scanning with SD writes, I²C and the pixel active. Verify LED operation near the low end of VSYS. Disable the pixel below 3.7 V.
5. Check charger limits, termination, source removal, reinsertion and ADC calibration with a battery simulator before connecting a protected pack. Check regulator and cell temperatures in the final enclosure.

### Design references

- Raspberry Pi [RP2350 datasheet](https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf) and [hardware design guide](https://datasheets.raspberrypi.com/rp2350/hardware-design-with-rp2350.pdf) for pin multiplexing, regulator layout, boot and clock components.
- Texas Instruments [BQ24074](https://www.ti.com/lit/ds/symlink/bq24074.pdf) and [TPS63060](https://www.ti.com/lit/ds/symlink/tps63060.pdf) for input mode, charging, current setting and feedback.
- Espressif [ESP32-C3-WROOM-02](https://www.espressif.com/sites/default/files/documentation/esp32-c3-wroom-02_datasheet_en.pdf) for radio connections and boot straps.
