# Kestrel A

Kestrel is a 68 × 48 mm RP2350A development board for battery-powered data acquisition and connected peripherals. It has 8 MiB each of external flash and PSRAM, USB-C device data and power, an ESP32-C3 Wi-Fi/BLE coprocessor, microSD, Qwiic/STEMMA QT and a programmable RGB pixel. The antenna adds 6.1 mm to the left of the PCB.

![Kestrel component-side KiCad render](Kestrel.png)

**First-article release.** The source and manufacturing files passed the checks below. No physical board has been produced or tested. PCBWay has not reviewed the job or confirmed parts availability. The radio needs application firmware. No firmware, battery or card is included.

## Files and ordering

Open [Kestrel.kicad_pro](Kestrel.kicad_pro) in KiCad 11. The installed CLI was 11.0.0, build tagged rc1. Keep the symbol and footprint tables, local libraries and `models/` beside the project. The [schematic PDF](fab/Kestrel-Schematic.pdf) and [assembly map](fab/Kestrel-Assembly.pdf) work without KiCad. The render includes simplified local models for U1, U4–U6, J2 and D3. Standard STEP links use the KiCad 10 3D library variable. Use the manufacturers' mechanical drawings for enclosure design.

For PCBWay, select turnkey fabrication and assembly with PCBWay sourcing and installing all 77 components. Upload [Kestrel-PCB.zip](fab/Kestrel-PCB.zip) for the bare board, [BOM](fab/Kestrel-BOM.csv) and [centroids](fab/Kestrel-Centroid.csv) for assembly. Supply [BUILD.txt](fab/BUILD.txt), the two PDFs and [IPC-D-356A](fab/Kestrel-Test.ipc) as supporting files. The [complete handoff](fab/Kestrel-Turnkey.zip) bundles these files. The board outline follows the route centreline. The job file's 68.05 × 48.05 mm graphic extent includes stroke width.

Request an **Advanced PCB quote**. Six layers, fine-pitch assembly and copper-capped resin-filled vias raise cost. Confirm these with the factory, including the 0.105 mm minimum via annulus, all 212 filled holes, USB impedance, antenna clearance in the panel, and secondary soldering of the four USB shell stakes. J5–J7 are intentionally open plated holes for probes or wires. They require no assembly. All fitted parts are on top. The assembly PDF shows every reference and orientation. The PCB legend prioritizes use at the bench.

## Design choices

I designed the circuit, mechanical arrangement and routing for this project. U1 is a discrete RP2350A. U7 is a soldered radio module with flash, RF matching and an antenna. This keeps the RF feed and antenna on the module. Leave its projecting end in free space, away from batteries, metal and wiring. Radio approval for an end product still needs review.

- **Stackup.** The two outer and two inner signal layers provide escape space around the 0.4 mm pitch MCU. L2 is continuous ground and L5 distributes 3.3 V. The short USB pair stays on L1 over L2 with separate CC resistors, low-capacitance protection and 27 Ω series resistors. The 90 Ω differential target is subject to fabricator stackup confirmation. The 12 MHz crystal network stays on L1.
- **Processor and memory.** The QMI bus serves a W25Q64JV flash and APS6404L-3SQR-SN PSRAM. Flash uses the dedicated select, RAM uses GP0 with its own pull-up. Configure the second select and PSRAM timing in firmware before use. Start conservatively and qualify both devices together. Use an 8 MiB flash layout. The ABM8-272-T3 uses 15 pF loads and a 1 kΩ drive resistor.
- **Core rail.** U4 supplies fixed 1.1 V from 3.3 V using the external-core arrangement in RP2350 datasheet Figure 24. VREG_FB is grounded, LX is open, and VIN and AVDD receive 3.3 V. Set VREG.HIZ after boot to reduce idle consumption. Do not rely on internal voltage scaling or overclock settings. Use A4 or newer silicon to avoid early GPIO errata.
- **Power path.** U5 is a BQ24074. USB feeds the system first and unused input capacity can charge the cell. On battery, SYS follows the cell through the power path. U6, a TPS63001, bucks or boosts SYS to 3.3 V. EN follows SYS. The board stays powered with a battery attached. Disconnect both inputs to turn it off.
- **Power budget.** EN2 low and EN1 high select the 500 mA USB input mode. R11 sets about 297 mA nominal fast charge (890 / 3000 A). ITERM and TMR use defaults. R12 terminates ILIM, which is inactive in this mode. The load and charger share the input limit. Allow for radio and SD peaks, especially with an empty battery connector. Use a 5 V source able to supply at least 500 mA. There is no PD negotiation, enumeration-controlled current limit or USB suspend power management. Review compliance before host-powered deployment.
- **Battery safety.** J2 takes a **protected single 4.2 V full-charge LiPo**, with its own overcurrent, overdischarge and temperature protection. Use a pack rated for at least 0.35 A charge and sufficient discharge current for the system. Check polarity with a meter. JST-PH leads vary. Pin 2 on the left in the top view is positive, pin 1 is ground. There is no reverse-polarity protection. R10 emulates the 10 kΩ thermistor, so U5 cannot sense cell temperature. Charge only within the pack maker's limits under supervision. Qualify the pack, thermal behaviour and safety timer before deployment.
- **Measurement.** R13 and R14 form a permanent 100 kΩ / 100 kΩ divider. C23 gives a nominal 5 ms time constant. Disable pulls and digital input on GP29, allow at least 25 ms after a step and average ADC3 samples. For 12-bit samples use `VBAT ≈ 2 × measured_AVDD × code / 4095`. The divider draws 21 µA at 4.2 V. Calibrate against a meter. The reading with no cell connected is undefined.

## Pin map and operation

| Function | RP2350A signal | Connection |
|---|---|---|
| Flash and RAM | Dedicated QSPI pins, GP0 | Shared IO0–3 and clock, GP0 is XIP select 1 |
| Radio | GP4 TX, GP5 RX | UART1 to U7 RXD and TXD respectively, 3.3 V |
| RGB | GP10 | R26 to WS2812B-2020-V6 DIN, 800 kbit/s, allow over 280 µs low for reset |
| microSD | GP16, GP17, GP18, GP19 | SPI0 MISO, CS, CLK, MOSI in that order. Use software card detection. |
| Qwiic | GP20, GP21 | I2C0 SDA, SCL with 4.7 kΩ pull-ups. J4 pins 1–4 are GND, 3V3, SDA, SCL. |
| Battery | GP29 | ADC3, half cell voltage |
| J5 expansion | GP1–3, GP6–9, GP11–15, GP22–28 | 19 free GPIO including ADC0–2 on GP26–28 |

All access rows use 2.54 mm spacing. Pin 1 is square. Read left to right from the component side with USB at the top. V marks a shared 3.3 V output and G marks ground. Use 3.3 V logic. Keep expansion loads within the remaining power budget.

| Row | Pins in order |
|---|---|
| J5 | G, V, 1, 2, 3, 6, 7, 8, 9, 11, 12, 13, 14, 15, G, 22, 23, 24, 25, 26, 27, 28, V, G |
| J6 | V, SWCLK, SWDIO, RUN, G |
| J7 | G, radio TX, radio RX, radio GPIO9 (B), radio EN |

For USB boot hold BOOT, tap RESET, then release BOOT. RESET pulls RP2350 RUN low. J6 supports SWD with target voltage reference. USB data belongs to U1.

For radio programming hold J6 RUN low to release the shared UART. Connect a 3.3 V UART adapter with common ground, RX to J7 TX and TX to J7 RX. Power the board normally. Hold B low while pulsing EN low and releasing it, then release B. Program the ESP32-C3 over UART0. Release B, pulse EN and disconnect the adapter before releasing RUN. The two processors need compatible UART software. No factory AT image or baud rate is assumed.

## Verification and first article

[ERC](verification/ERC.txt) and [DRC with schematic parity](verification/DRC.txt) reported zero violations, zero unconnected pads and zero parity issues. Some supply and connector pins use passive electrical types. ERC cannot establish power sequencing, load capacity or device suitability. The [release check](verification/check.py) also checks BOM order codes, positions, selected interface nets, layer order, paste coverage by designator, slots and locating holes. Run `python3 verification/check.py` from this directory with KiCad 11 on PATH. See the [recorded output](verification/checks.txt).

When revising the design, regenerate every deliverable. The centroid CSV normalizes rotations to 0–359° and shifts U7 by −3.10 mm on X from its KiCad origin to the full-body centre. A fresh default position export loses this correction. The assembly drawing and production notes are separate release documents.

1. Inspect assembly and X-rays, then check rail resistance and bring up USB with no battery as detailed in BUILD.txt. Verify both plug orientations, BOOT, RESET and SWD.
2. Read the flash ID, test boot and run a full PSRAM address and data test at increasing clock rates. Check crystal startup and USB stability through cold starts.
3. Program U7. Exercise Wi-Fi and BLE, SD writes, RGB full white and a Qwiic sensor. Scope SYS, CORE and 3V3 during combined peak loads. Check for brownouts and assess thermal rise.
4. Use a battery simulator able to sink charge current before trying a protected pack. Verify polarity, charge regulation and termination, USB insertion/removal, low-cell behaviour, voltage calibration and power-path switchover. Review radio range in the intended enclosure.

## Reference material

- Raspberry Pi [RP2350 datasheet](https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf) and [hardware design guidance](https://datasheets.raspberrypi.com/rp2350/hardware-design-with-rp2350.pdf) for power, clock, memory and USB requirements.
- TI [BQ24074](https://www.ti.com/lit/ds/symlink/bq24074.pdf), [TPS63001](https://www.ti.com/lit/ds/symlink/tps63001.pdf) and [TLV755P](https://www.ti.com/lit/ds/symlink/tlv755p.pdf) for the power tree.
- [Espressif module](https://www.espressif.com/sites/default/files/documentation/esp32-c3-wroom-02_datasheet_en.pdf), [AP Memory PSRAM](https://www.apmemory.com/wp-content/uploads/APM_PSRAM_QSPI-APS6404L-3SQR-v2.3-PKG.pdf), [Worldsemi V6 pixel](https://www.tme.com/Document/f57342b0dc3e7d573aa1f8b6b5942fcf/WS2812B-2020-V6_V1.2_EN.pdf) and [Coilcraft XAL40xx](https://www.coilcraft.com/getmedia/6adcb47d-8b55-416c-976e-1e22e0d2848c/xal4000.pdf).
- PCBWay [fabrication capabilities](https://www.pcbway.com/capabilities.html) and [assembly file requirements](https://www.pcbway.com/helpcenter/pcb_assembly_ordering/What_files_are_requested_for_assembly_production_.html).
- The project library includes locally prepared copies of [KiCad standard footprints](https://gitlab.com/kicad/libraries/kicad-footprints) with selected legend edits, model links and custom access rows. KiCad library contributors retain their copyrights under [CC BY-SA 4.0 with the KiCad exception](https://www.kicad.org/libraries/license/).
