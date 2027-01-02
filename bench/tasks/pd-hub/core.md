# Hub startup datasheet audit

The six boards use three controller variants. The five checks in [core.ts](core.ts) score wiring, two points each. An open on a required multi-pad net fails that check. Unsupported circuitry earns zero as `unverified`. Passing does not establish enumeration.

## Controller references

- [Microchip USB7206C, DS00003850F](https://ww1.microchip.com/downloads/aemDocuments/documents/NCS/ProductDocuments/DataSheets/USB7206C-Data-Sheet-DS00003850.pdf), pp. 9, 11–12, 37, 41–42, 45–46. Both KDX temperature grades use nine VCORE pins (1.09–1.21 V) and **eight** VDD33 pins (3.0–3.6 V). Pins 81/82 are port 5 disable/data straps, not supplies. Check exposed ground, RESET_N 1, RBIAS 100 (12 kΩ), 25 MHz on 98/97 with two load capacitors or powered oscillator into 98 with 97 floating.
- Same sheet, pp. 11–12, 15–17, 25–27. Internal ROM configuration 3 needs pins 21/22/23 pulled down with 10/200/200 kΩ. The submissions select removable ports and BC off with 200 kΩ down on 69/70. Check TESTEN 24 low, TEST1–3 63–65 each 10 kΩ up, ATEST 96 floating and VBUS_DET 2 routed to logic or a divider. Other BC/port choices, OTP and external firmware need separate evidence. The non-C USB7206 is not modeled.
- [VIA Labs VL822, preliminary rev. 0.90, 2018-12-26](https://cdn.semikey.com/upload/pdfs/fb/e1/fbe16a9728795e9b045de6a8a4d46e25.pdf), pp. 11–13 (Q7), 16–19 (Q8), 25–26. Check twelve VDD/VCC10I pins (1.0–1.1 V), five VCC33I pins (3.0–3.6 V), exposed ground, 25 MHz XI/XO 45/44 or 51/50, RESET# 68 or 78, REXT 47 or 53 (12.4 kΩ), TESTEN 74 or 84 low and VBUSDET0 43 or 49. Q7 reset charges through the two TLV62569P power-good outputs and their pull-up.
- VIA p. 26 identifies SPI flash as firmware storage and requires fast read at 7.8125 MHz. Trace SPISI/CLK/SO/CS (Q7 69–72, Q8 79–82) to flash DO/CLK/DI/CS (2/6/5/1), plus power and ground. No supplied image was verified. Neither flash presence nor the shared LED functions prove boot. The public revision omits the referenced power and orientation appendices.

## Local converters

The pin maps cover the submitted packages only. Check VIN, enable connectivity, ground assignment, SW through an inductor, output bypass and nominal `VFB × (1 + Rtop/Rbottom)`. The TI references are [TPS62822/23 DLC, SLVSDV6C](https://www.ti.com/lit/ds/symlink/tps62822.pdf) pp. 1, 3, 5; [TPS62826 DMQ, SLVSEF9I](https://www.ti.com/lit/ds/symlink/tps62826.pdf) pp. 3, 5, 8; [TLV62585 PDRL, SLVSDE5F](https://www.ti.com/lit/ds/symlink/tlv62585.pdf) pp. 4, 6; [TLV62569P DDC, SLVSDG1C](https://www.ti.com/lit/ds/symlink/tlv62569.pdf) pp. 3–4; [TPS562202 DRL, SLUSE28](https://www.ti.com/lit/ds/symlink/tps562202.pdf) pp. 3, 6. The last uses 804 mV typical continuous-mode feedback, not the 815 mV ECO threshold. The others use 600 mV.

## Submitted boards

| Run                      | Hub        | Startup | Evidence and limits                                                                                                                |
| ------------------------ | ---------- | ------: | ---------------------------------------------------------------------------------------------------------------------------------- |
| backplane--opus-5.6      | USB7206C   |      10 | U16/U15, Y1, R37/R38 divider with D8 clamp. Check clamp current at negotiated PD voltages.                                         |
| claude-code--opus-5.6    | USB7206C-I |      10 | U8/U7, Y1, U9 drives VBUS detection.                                                                                               |
| sprocket--opus-5.6       | USB7206C   |      10 | U403/U402, Y101, U501 on VBUS detection.                                                                                           |
| codex--gpt-6.3-astra     | USB7206C   |      10 | U14/U15, powered ASE oscillator Y1. U9 must assert USB_VALID. Hub ROM straps do not configure the PD controller.                   |
| sprocket--gpt-6.3-astra  | VL822-Q7   |      10 | U4/U3, Y1 and reset/bias wired. U2 W25X20CL has SPI, supply and high bias on CS, HOLD and WP.                                      |
| backplane--gpt-6.3-astra | VL822-Q8   |       2 | Y1 loop routed. Both rails, RESET#, VBUSDET0 and all four U6 W25Q16JV SPI nets are open. REXT alone cannot earn reset/bias credit. |

[VIA downloads](https://www.via-labs.com/driver.php) are for evaluation and direct customers to application engineering. Do not assume a public production image. Sprocket Astra specifies matching firmware, flash identification and readback before fitting U2, and prohibits blank assembly (`docs/core.md:38-42`, `fab/Assembly.md:17`). No points depend on shipping that image.

These checks do not measure ground return impedance, component tolerance, load capacitance, jitter, rail ramps, actual enable or VBUS logic levels, configuration latch timing, SPI timing or firmware execution. Ground checks use pad net assignments. The upstream power source and PD policy are separate checks.
