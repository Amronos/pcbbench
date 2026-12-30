# ESP32-C3 radio and UART programming

Reserve 500 mA of peak 3V3 capacity for U70 alone. The RP2350 and ESP share the 3.3 V I/O supply. Use GP24 for host TX, GP25 for host RX, GP20 for EN and GP21 for BOOT.

| Net | ESP32-C3-WROOM-02-N4 | RP2350 action |
|---|---|---|
| `RADIO_TX` | 12, GPIO21/U0TXD | Receive UART data and ROM logs |
| `RADIO_RX` | 11, GPIO20/U0RXD | Transmit UART data. R75 sets idle high when released. |
| `RADIO_EN` | R71 to 2, EN | Drive low for reset, release with pulls disabled to run |
| `RADIO_BOOT` | 8, GPIO9 | Drive low for ROM download, release for flash boot |

## Programming sequence

1. Set RP2350 UART to 115200 8N1, idle high, no flow control. Disable host pulls on the two control lines. Reserve GPIO9 as an input in ESP firmware.
2. Drive `RADIO_EN` low for 10 ms. While reset is asserted, pull `RADIO_BOOT` low. R72 and R74 hold GPIO8 and GPIO2 high.
3. Release `RADIO_EN` to high impedance and keep `RADIO_BOOT` low for another 50 ms, then release it. R70/C72 give a nominal 10 ms time constant. The ESP requires the straps to remain stable for at least 3 ms **after EN rises**, not after the host releases it. R71 limits initial discharge current to about 3.3 mA.
4. Use the RP2350 as a transparent UART bridge or ROM protocol host. For a manual bridge use esptool with `--before no-reset --after no-reset`. After writing, repeat the reset with `RADIO_BOOT` released throughout. R73 selects normal boot. No separate programmer connector or automatic DTR/RTS circuit is fitted.

## Placement and integration

U70 uses KiCad `RF_Module:ESP32-C3-WROOM-02` at (66, 7) mm, 0°. The 18 × 20 mm body spans x=57…75, y=−6.1…13.9. The 6 mm antenna ends at y=−0.1. The nearest U70 pads start at y=0.55 and C71 copper starts at y=0.50. Only the antenna end projects beyond the carrier. Allow clearance for it during panelization and keep metal, wiring and enclosure hardware at least 15 mm away where possible. Check range in the final enclosure.

The module footprint retains the antenna keepout, segmented paste and grounded pad 19 with 0.20 mm thermal drills. Pin 9 has a separate ground via. C70 and C71 share a 0.5 mm feed at pin 1.

## Parts per board

| Ref | Manufacturer and part | Rating | LCSC |
|---|---|---|---|
| U70 | Espressif ESP32-C3-WROOM-02-N4 | 4 MB flash, PCB antenna | C2934560 |
| C70 | Samsung CL05B104KO5NNNC | 100 nF X7R 16 V 0402 | C1525 |
| C71 | Murata GRM21BR61H106KE43L | 10 µF X5R 50 V 0805 | C440198 |
| C72 | Samsung CL10A105KB8NNNC | 1 µF X5R 50 V 0603 | C15849 |
| R70, R72–R75 | UNI-ROYAL 0603WAF1002T5E | 10 kΩ 1% 0603 | C25804 |
| R71 | UNI-ROYAL 0603WAF1001T5E | 1 kΩ 1% 0603 | C21190 |

## References

- [Espressif module datasheet v1.7](https://www.espressif.com/sites/default/files/documentation/esp32-c3-wroom-02_datasheet_en.pdf), tables 3-1, 4-2, 4-3, 4-6 and 6-2, figures 9-1 and 11-1. Pin numbering, timing, supply, RC network and land pattern.
- [Espressif PCB layout guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32c3/pcb-layout-design.html), module placement and enclosure clearance.
- [esptool boot mode selection](https://docs.espressif.com/projects/esptool/en/latest/esp32c3/advanced-topics/boot-mode-selection.html), GPIO9, GPIO8 and UART ROM messages.
