# LiPo power subsystem

`VBUS → U40 BQ24074 → SYS → U41 TPS63001 → 3V3`. J40 connects a protected 1S, 4.2 V LiPo to U40's BAT pins. SYS is nominally 4.4 V on USB and follows the cell through U40's power path without USB. It is not a 5 V output.

## Integration

- J40 faces the top edge. Viewed from above with the connector at the top, **left is pin 2, BAT+; right is pin 1, GND**. Check the pack with a meter. JST-PH cables come in both polarities and this circuit does not block reverse connection.
- C40 contributes 4.7 µF to the connector-side capacitance. R11/R12 draw about 53 µA at 5 V outside U40's limit. GP28 senses half the USB voltage. Use ADC2 with digital pulls off.

## Limits and operating assumptions

| Function | Design and checks |
|---|---|
| USB input | EN2 low, EN1 tied to SYS selects USB500: 450/475/500 mA min/typ/max limit into U40, including charge and load. R42 keeps ILIM defined. This fixed strap assumes a 5 V source that permits 500 mA immediately. It does not implement USB enumeration or suspend current control. |
| Charging | CE low. R40 sets 890 AΩ / 3.6 kΩ = 247 mA nominal, approximately 219–274 mA including 1% resistor and IC limits. ITERM and TMR open select nominal 10% termination and a 5 h fast-charge timer. CHG and PGOOD are unused open-drain outputs. U40 reduces charging first, then draws from the cell when necessary. |
| Pack | Use a protected pack rated for at least 275 mA charge and 1.5 A discharge, e.g. a compatible 750 mAh cell. R41 fixes TS at 10 kΩ. **No cell temperature measurement.** Only charge within the pack's specified temperature range, with independent thermal protection. IC thermal regulation protects the die, not the cell. U41's UVLO is too low to protect a LiPo. |
| 3V3 | U41 has fixed 3.3 V feedback from C45, EN high, power save enabled and a 100 Ω / 100 nF VINA filter. TI specifies up to 800 mA boost above 2.4 V and 1.2 A buck at 3.6–5.5 V. Allocate 500 mA to the ESP32-C3 module and 200 mA to MCU and peripherals, leaving 100 mA boost margin. At 3.0 V SYS and 85% efficiency, 700 mA output needs about 0.91 A input. Verify local MLCC capacitance under bias, at least 4.7 µF input and target 15 µF output. |
| USB only | At 4.4 V SYS, 450 mA and 85% efficiency, the estimate is 510 mA at 3.3 V before overhead and cable losses. Do not rely on USB alone for the full radio-plus-MCU budget. Test concurrent transmit and CPU load with a low cell, and limit load without a pack. |
| Battery ADC | R43/R44 divide by two. At 4.2 V expect 2.10 V, 210 µA continuous drain and 5 kΩ source resistance. C43 gives a 0.5 ms time constant. Disable digital pulls, allow at least 3 ms settling and use `VBAT ≈ 2 × ADC_code × VREF / 4095`. Calibrate for reference and divider error. With USB and no battery, charger detection pulses make the reading unreliable. |

## Sources and sourcing

- [TI BQ24074](https://www.ti.com/lit/ds/symlink/bq24074.pdf), Table 7-2 and §§8.5, 9.3, 10.2, 12. [TI TPS63001](https://www.ti.com/lit/ds/symlink/tps63001.pdf), §§1, 5, 8.2, 10. [ESP32-C3-WROOM-02](https://documentation.espressif.com/esp32-c3-wroom-02_datasheet_en.pdf), §6.2.
- [JST PH side entry](https://www.jst-mfg.com/product/pdf/eng/ePH.pdf), [Sunlord 2.2 µH shielded inductor](https://www.lcsc.com/datasheet/lcsc_datasheet_2310251551_Sunlord-SWPA4030S2R2MT_C36409.pdf).
