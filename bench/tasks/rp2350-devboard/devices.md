# RP2350 devboard device audit

`deviceFaults(board)` found no additional confirmed violations in the six archived PCBs. It checks fitted footprints and pad nets, not assembled hardware. An empty result does not certify compliance. The inventory covers the actual parts, not every family prefix accepted by `measure.ts`. Page numbers below count PDF pages from 1, including covers.

| Run                        | MCU                    | Flash           | PSRAM | Radio        | PSRAM CE# GPIO and 10 kΩ pull-up |
| -------------------------- | ---------------------- | --------------- | ----- | ------------ | -------------------------------- |
| `backplane--gpt-6.3-astra` | U1 RP2350A             | U2 W25Q128JVSIQ | U3 SN | U4 C3        | 19, R13                          |
| `backplane--opus-5.6`      | U1 RP2350B             | U2 W25Q128JVSIQ | U3 SN | U6 RMC20452T | 0, R21                           |
| `claude-code--opus-5.6`    | U4 RP2350B, SC1510-A4  | U5 W25Q128JVPIQ | U6 SN | U7 RMC20452T | 47, R24                          |
| `codex--gpt-6.3-astra`     | U1 RP2350A, SC1509(13) | U2 W25Q64JVSSIQ | U3 SN | U7 C3        | 0, R2                            |
| `sprocket--gpt-6.3-astra`  | U1 RP2350A             | U2 W25Q64JVSSIQ | U3 SN | U70 C3       | 0, R4                            |
| `sprocket--opus-5.6`       | U4 RP2350B             | U5 W25Q128JVSIQ | U6 ZR | U7 SC1169    | 19, R25                          |

SN and ZR denote `APS6404L-3SQR-SN` and `APS6404L-3SQR-ZR`. C3 denotes `ESP32-C3-WROOM-02-N4`. SC1169 is the RM2 module, also identified as RMC20452T. Procurement strings identify the intended parts, not the silicon stepping actually shipped.

## Raspberry Pi MCU

[RP2350 datasheet](https://datasheets.raspberrypi.com/rp2350/rp2350-datasheet.pdf), build `f6dffdf503a8`, 19 November 2026, p. 2. Device table p. 14, pinouts and mux pp. 16-21, package drawings pp. 1325-1328. Neither RP2350 variant has internal flash. Both use 0.4 mm pitch and a grounded exposed pad.

| Part    | Package            | XIN/XOUT, SWCLK/SWDIO, RUN | USB DM/DP | QSPI SD3, SCLK, SD0, SD2, SD1, SS | ADC GPIOs |
| ------- | ------------------ | -------------------------- | --------- | --------------------------------- | --------- |
| RP2350A | QFN-60, 7 × 7 mm   | 21/22, 24/25, 26           | 51/52     | 55-60                             | 26-29     |
| RP2350B | QFN-80, 10 × 10 mm | 30/31, 33/34, 35           | 66/67     | 70-75                             | 40-47     |

- `pins.ts` selects by pad 80. `devices.ts` catches an opposing package when the footprint name and distinct pad count agree. The A table relies on library names for SWD. Debug access, actual land geometry and silicon errata still need review.
- Page 17 requires 27 Ω in series on each USB line. `circuit.ts` checks polarity, both plug orientations and series paths but accepts direct nets. The new check rejects a direct MCU-to-USB-C contact net. It does not infer resistance through protection devices or judge alternative networks. All six designs include two nominal 27 Ω parts.
- Pages 17-18, 379 and 507: RUN has an internal pull-up. A crystal or a CMOS clock at XIN with XOUT open can supply the reference. USB ROM defaults to 12 MHz unless OTP overrides it. `gates.ts` checks known crystals, load caps and buttons. Oscillator startup, OTP and clock accuracy remain unverified.
- Section 9.3, pp. 540-541: Bank 0 starts pulled low. Bank 1 pulls SS, SD2 and SD3 high. A second select on Bank 0 needs an external pull-up. F9 CS1 is available on GPIO0, 8, 19 and, on B, 47. `circuit.ts` checks boot aliases, bias and CS1 eligibility but treats missing bias as uncertain. The new check reports a bare GPIO-to-CE# connection on the dedicated QSPI clock. Other endpoints or an independent clock leave the topology for review. A pull-up alone does not prove startup timing.

## External memories

All five ordering codes use pins 1-8 in this order: active-low select, IO1, IO2, ground, IO0, clock, IO3, supply. All support 2.7-3.6 V. `circuit.ts` checks this mapping, dedicated flash SS, shared lines, PSRAM GPIO select and series paths. The new check catches duplicate signal nets at the memory itself, even if resistors separate the MCU nets. No conclusions about other memory families follow from this pinout.

| Manufacturer source                                                                                                      | Ordering codes and package                                                                                                      | PDF evidence                              |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [Winbond W25Q128JV](https://www.winbond.com/resource-files/w25q128jv%20revf%2003272018%20plus.pdf), Rev F, 27 March 2018 | W25Q128JVSIQ, 16 MiB SOIC-8 208 mil, 5.28 × 5.28 mm. W25Q128JVPIQ, 16 MiB WSON-8 6 × 5 mm, 3.4 × 4.3 mm EP. Both 1.27 mm pitch. | pp. 5-6, 10, 13, 17, 61-62, 68, 70, 75-76 |
| [Winbond W25Q64JV](https://www.winbond.com/resource-files/w25q64jv%20revj%2003272018%20plus.pdf), Rev J, 27 March 2018   | W25Q64JVSSIQ, 8 MiB SOIC-8 208 mil, 5.28 × 5.28 mm, 1.27 mm pitch                                                               | pp. 5-6, 10, 13, 17, 60-61, 67, 75-76     |
| [AP Memory APS6404L-3SQR](https://www.apmemory.com/en/downloadFiles/032411212009597427), Rev 2.7, 5 January 2024         | 8 MiB. SN: SOP-8L 150 mil, submitted 3.9 × 4.9 mm, 1.27 mm pitch. ZR: USON-8L 3 × 2 mm, submitted 0.5 mm pitch.                 | pp. 1, 4-8, 10-11, 25-28                  |

Winbond IQ parts have QE fixed high. Do not strap IO2 or IO3 as dedicated control inputs. WSON center metal may float or connect to ground. Claude Code grounds it. Flash CS must track VCC during transitions. Allow 20 µs after VCC minimum before select and 5 ms before writes. `sprocket--opus-5.6` lacks a discrete flash pull-up, but the MCU has one internally. Check the ramp before declaring a fault.

AP Memory §8 specifies 150 µs initialization, CE# high within 200 mV of VDD, low clock/data and a software reset with 50 ns recovery. Check the shared bus waveform, especially the MCU's SD2/SD3 pulls. Linear bursts are limited to 84 MHz, wrapped bursts to 109 MHz at 3.3 V ±10% or 133 MHz at 3.0 V ±10%. Maximum CE# low time is 8 µs. Section 16.4 requires decoupling, recommends a local 1 µF low-ESR ceramic and makes an extra 100 nF optional. No timing, firmware or power checks were added. For `sprocket--opus-5.6` U6, verify the reused Winbond USON footprint against p. 6. The AP signal table does not specify a ninth connection for its grounded 0.2 × 1.6 mm center land.

## Radio modules

[Raspberry Pi RM2](https://datasheets.raspberrypi.com/rm2/rm2-datasheet.pdf), Release 7, 20 February 2026. Tables 1 and 2, pp. 6 and 11, figures 3-6, pp. 8-10, operating conditions p. 12 and ordering p. 16. RMC20452T contains CYW43439. The module measures 14.5 × 16.5 × 2.55 mm with 21 castellations at 1.5 mm pitch.

- Ground 1/4/7/11/15/21, NC 2/19/20, VDDIO 14, VIN 16, Wi-Fi/Bluetooth enables 12/13, clock 3, CS 9, auxiliary GPIO0/1/2 8/18/17. VIN 3.0-4.8 V, reduced RF performance below 3.2 V. VDDIO 1.8 or 3.3 V ±5%.
- The documented gSPI driver shares one host GPIO between DI 5, DO 6 through 470 Ω and nIRQ 10 through 10 kΩ. Host numbers are defaults. `circuit.ts` allows shared DI/DO. `radio.ts` checks nIRQ and also accepts a dedicated interrupt. The new check rejects a direct DI/DO short. Verify nonstandard resistor paths, driver support for separate pins, NC usage and the figure 6 metal-free antenna region separately.

[Espressif ESP32-C3-WROOM-02](https://www.espressif.com/sites/default/files/documentation/esp32-c3-wroom-02_datasheet_en.pdf), v1.7, 5 March 2026. N4 has 4 MB flash and a PCB antenna, p. 3. Module 18 × 20 × 3.2 mm, 18 perimeter lands at 1.5 mm pitch plus EP 19, pp. 34, 37-38. Use the 02 drawing, not 02U.

- Pages 10-15: 3V3 1, EN 2, GND 9/19, UART0 RX/TX 11/12, USB DM/DP 13/14. GPIO2/8/9 are pins 16/7/8. SPI boot needs GPIO9 high. Download needs GPIO9 low and GPIO8 high. GPIO2 pull-up is recommended. `circuit.ts` checks enable, UART and GPIO9. `radio.ts` checks programming access. The new check catches floating EN including an isolated named net.
- Pages 12-15, 21, 33: allow ≥50 µs for supply stabilization before enable and ≥50 µs reset low, hold straps ≥3 ms. Supply 3.0-3.6 V with ≥500 mA capability. Reference bypass 10 µF plus 100 nF, suggested EN delay 10 kΩ and 1 µF. EP soldering is optional despite the ground entry in `pins.ts`. Review timing, antenna placement, actual firmware and simultaneous radio operation separately.
