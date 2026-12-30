# VL822-Q7 four-port hub core

U1 is a [VIA Labs VL822-Q7](https://www.via-labs.com/product_show.php?id=99). Each downstream PHY supports 10 Gb/s. All four share one 10 Gb/s upstream link. The Q7 has no Type-C orientation mux or PD controller.

**Prototype only.** The [VIA datasheet, revision 0.90](https://datasheet.lcsc.com/datasheet/pdf/c2b3e5cadd3f9f07458a4f6136dfff9c.pdf?productCode=C42419379) is preliminary. Before ordering, confirm the actual chip revision, voltage, power sequence, boot image and flash compatibility with VIA. LCSC C42419379 had no stock at lookup. Do not substitute the Q5, Q8 or an unverified Q7 revision.

## Interfaces

U1 is at (55, 37) mm, rotated 90° CCW. Numbers are U1 pads in **positive, negative** order, from the hub's perspective (datasheet pp. 9–13).

| Port | Escape | TX | RX | USB 2 D | EN / OC_N | TX capacitors |
|---|---|---|---|---|---|---|
| H | top | 50,49 | 53,52 | 55,56 | NC / 41 pulled up | C1,C2 |
| D1 | bottom left | 3,4 | 6,7 | 9,10 | 2 / 1 | C3,C4 |
| D2 | bottom right | 12,13 | 15,16 | 18,19 | 76 / 75 | C5,C6 |
| D3 | right lower | 25,26 | 28,29 | 22,23 | 21 / 20 | C7,C8 |
| D4 | right upper | 31,32 | 34,35 | 37,38 | 39 / 40 | C9,C10 |

- Each `*_TX_RAW_P/N` goes through one 220 nF 0402 capacitor to `*_TX_P/N`. Do not repeat these capacitors at the connectors. Keep `*_RX_P/N` and `*_D_P/N` continuous through the appropriate mux or protection network. Route 90 Ω differential over solid ground. Check skew, return paths, mux loss and the complete 10 Gb/s channel after routing.
- `D1_EN` through `D4_EN` are active high. Provide default-off behavior at the switches. Fault lines must be open drain, active low. R2–R6 provide 10 kΩ pull-ups to V33. Page 13 appears to transpose the **direction** entries for pins 39/40. The design follows the pin names and function descriptions. Confirm on first hardware.
- Pin 43 takes `HOST_PRESENT` from V33 logic, **not VBUS**. Assert only for a valid upstream data attachment. R8 pulls it low when undriven. Respect VIH ≥ 2.3 V, VIL ≤ 0.8 V and the input limit of min(V33 + 0.3 V, 3.63 V). Do not drive any control line from a live port when V33 is absent.

## Local supplies and startup

Feed both [TLV62569PDDCR bucks](https://www.ti.com/lit/ds/symlink/tlv62569.pdf) from regulated `V5`, never from raw PD voltage. Keep V5 within 4.75–5.25 V including normal ripple, below 5.5 V even on hot plug. Both EN pins follow V5. The device rating is 2 A per rail, not an allowance for external loads. VIA gives no guaranteed maximum consumption in this revision. Measure combined hub, PD and mux demand, thermal rise and startup margin.

| Rail | Divider top / bottom | Nominal | Static corners | U1 operating range |
|---|---|---|---|---|
| U3 V33 | R12 45.3 kΩ / R13 10 kΩ | 3.318 V | 3.199–3.440 V | 3.0–3.6 V |
| U4 V105 | R14 75 kΩ / R15 100 kΩ | 1.050 V | 1.020–1.080 V | 1.0–1.1 V |

Corners use `VFB × (1 + Rtop/Rbottom)`, VFB = 0.588–0.612 V and 1% resistors, excluding ripple, temperature drift and distribution loss. **1.1 V is also the absolute maximum** on p. 25. Give V105 a low-resistance plane or broad pour. Check at the farthest pin during load steps. Do not use the distributor's 1.0 V nominal in place of the cited silicon specification.

C11–C27 bypass the 17 supply pins in ascending pad order, 100 nF each. VDD and VCC10I share V105. C28/C29 provide 4.7 µF locally per rail. C34/C36 are the 10 µF inputs, C35/C37 the 22 µF outputs. Verify effective capacitance under bias. Minimize the VIN-capacitor-ground loops, keep SW copper small and route FB from the output capacitor away from SW and the crystal.

Both open-drain PG outputs must release before R10 + R11 charge C33. The nominal 20 ms time constant reaches 2.3 V in about 24 ms from zero. This is a startup delay, not a precision brownout detector. Page 13 refers to an absent Appendix 1. Verify concurrent rail ramps, reset slew, short power interruptions and capacitor discharge against the actual reset pin limits before release. Use a supervisor if a specified sequence or fast reset is required.

## Clock and boot

- Y1 is a 25 MHz [ABM8](https://abracon.com/Resonators/abm8.pdf), CL = 18 pF. C30/C31 start at 27 pF each, assuming 4.5 pF combined stray load. Verify startup, frequency and drive level on the routed board. R1 is the required 12.4 kΩ ±1% reference to quiet ground.
- TESTEN is grounded. GPIO5 is pulled high for the self-powered configuration. Unused GPIOs are NC. Configure firmware for external power present, four individually switched ports, no shared SPI or LED drive, and no unintended stand-alone charging. These settings are not guaranteed by the straps alone.
- U2 is a [W25X20CLSNIG](https://datasheet.lcsc.com/datasheet/pdf/de31c9fb7db7afa6f7d5e242d2ce7314.pdf?productCode=C409019), 256 KiB, with fast read. VIA Fig. 7 shows SPISI as hub input and SPISO as hub output. Pin 69 connects to flash DO and 71 to DI. WP# and HOLD# are high, CS# pulled high. Obtain a matched image and confirm its size, flash ID support and readback before fitting U2. No firmware is bundled. Do not assume an empty flash enumerates.

## Footprint and checks

VIA Fig. 9 gives 9 × 9 mm, 0.40 mm pitch and 6.30 × 6.30 mm nominal exposed metal. The stock KiCad thermal-via pattern has a **5.81 × 6.31 mm copper land**, about 92% nominal overlap. This is a deliberate smaller land, not a VIA-recommended stencil. Confirm paste coverage and via treatment with assembly. All pad 77 features must connect directly to GND. The paddle is the only ground terminal.

The generator callback, footprint pad sets, core courtyard bounds and TX capacitor connectivity were checked locally. These checks do not establish board ERC/DRC, USB compliance or firmware operation. Test both plug orientations where applicable, USB 2 fallback, simultaneous 10 Gb/s negotiation and independent overcurrent shutdown on all four ports.
