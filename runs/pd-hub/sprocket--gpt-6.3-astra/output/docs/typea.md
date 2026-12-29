# USB-A and auxiliary power

| Port, left to right | Receptacle | Switch | Output | Enable / fault |
| --- | --- | --- | --- | --- |
| D1, x = 14 mm | J110 | U110 | `D1_VBUS` | `D1_EN` / `D1_OC_N` |
| D2, x = 41 mm | J120 | U120 | `D2_VBUS` | `D2_EN` / `D2_OC_N` |

[Amphenol GSB4111312HR](https://www.amphenol-cs.com/product/gsb4111312hr.html) is a right-angle, nine-contact USB-A receptacle rated **10 Gb/s** and 1.8 A. Pins 2/3 are D−/D+, 5/6 are hub RX−/RX+, and 8/9 are hub TX−/TX+. The core supplies TX coupling capacitors and 10 kΩ fault pull-ups to V33. Pin 7 and both shell stakes connect to GND. No discrete ESD parts are fitted.

**Before fabrication:** the [custom footprint](../lib/Hub.pretty/GSB4111312HR.kicad_mod) uses the [JLCEDA/EasyEDA Official Library](https://easyeda.com/) pattern associated with [C5429382](https://lceda.cn/), which names a different connector in its package metadata. Verify the 0.7 mm signal holes, 2.3 mm shell holes on 13.1 mm centers, stake offset and edge overhang against the Amphenol drawing or a sample. Route 90 Ω differential pairs over continuous ground and test both links at 10 Gb/s.

## Port protection

Each [TPS2553DBVR](https://www.ti.com/lit/ds/symlink/tps2553.pdf) has a 100 kΩ enable pulldown, 100 nF input bypass and 23.7 kΩ ±1% ILIM resistor. As on D3/D4, the approximate current limit is 1.00–1.18 A, nominally 1.09 A. Budget 900 mA per configured SuperSpeed device. Each output has a 680 Ω bleed and a KEMET T520D227M010ATE018, 220 µF/10 V, pad 1 positive. Short each port separately under load and check that only its fault asserts and the other port stays powered.

## J100: regulated 5 V, 8 A input

The north-facing [Molex Mini-Fit Jr. 0039300040](https://www.molex.com/en-us/products/part-detail/0039300040) feeds `V5` directly, independently of host and PD VBUS. Wire **pins 1 and 2 to +5 V, pins 3 and 4 to ground**. Use all four positions in a keyed 39-01-2040 housing with matching 45750 series tin contacts and equal-length 16 AWG leads. Nominal current is 4 A per contact at full load. Do not use a PC 12 V harness.

Use a current-limited, externally protected source. There is no onboard input fuse, reverse-polarity protection or regulation. Check polarity before connecting. At 8 A measure harness drop and connector temperature, keep V5 at 4.85–5.25 V at the loads and check for startup overshoot. Verify at least 4.75 V at each loaded USB-A receptacle after switch and copper losses.
