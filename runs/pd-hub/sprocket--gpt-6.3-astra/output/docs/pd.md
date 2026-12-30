# Laptop charging and USB role control

**This is a firmware-dependent prototype.** Do not connect a laptop until the controller is programmed and both contracts have been verified with a PD analyzer and electronic load.

```text
PD_VBUS ── U301 TPS259470L (normally off, reverse blocking) ── HOST_VBUS
PD_CC1/2 ── P1   U300 CYPD4236   P0 ── HOST_CC1/2
V5 ── VCONN inputs     V33 ── logic, GPIO ── HOST_FLIP, HOST_PRESENT
```

The hub, downstream ports, controller and VCONN run from the auxiliary supply. V5 must stay within 4.85–5.5 V at the VCONN pins. V33 powers both VDDD and VDDIO. C302 is the dedicated VCCD bypass. No regulator takes power from either VBUS. **Not zero input current:** at 20 V the input sense and OVLO dividers use about 200 µA combined, plus eFuse bias. The output divider uses another 91 µA at 20 V. D300 limits sense voltage during loss of V33. R307 sinks clamp leakage; verify shutdown rail voltage and clamp current on hardware.

## Policy required on U300

| Pin | Signal | Required behavior |
|---|---|---|
| 3, P1.3 | HOST_FLIP | 3.3 V GPIO, low for host CC1 and high for CC2. Set before enabling data. |
| 4, P1.0 | HOST_PRESENT | High only with valid host VBUS, attached laptop and dock in UFP data role. Core R8 and mux R200 provide reset defaults for presence and flip respectively. |
| 5, P1.4 | PD_FAULT_N | Active low interrupt. Disable the path and recover both contracts. |
| 11, P1.6 | PD_PASS_EN | Active high. R308 defaults off. Never enable into another source. |
| 13, 37 | MON0, MON1 | Host and charger VBUS divided by 11. Calibrate ADC thresholds, including divider tolerance, leakage and acquisition time. |
| 20, P2.5 | PD_BLEED | High discharges host VBUS via Q300 and R313. Only discharge a rail the dock was sourcing, after opening U301. |

1. Boot with the power path and discharge off. Use TP300–304 in order: V33 reference, ground, SWDIO, SWCLK, XRES. Power from auxiliary, not the probe. Check bootloader GPIO states before fitting a load. No dead-battery operation or FRS.
2. Use port 1 as sink only. Start with a confirmed 5 V input. Without a charger, port 0 can attach as a self-powered data UFP with Rd and U301 off. On charger insertion use a controlled detach and reattach if changing from sink to source. Wait for vSafe0V. Never join the laptop's 5 V to the charger.
3. With a charger, present Rp on port 0 only when 5 V is available. After Rd detection, source 5 V through U301, negotiate PD and request DR_SWAP to become Source/UFP. Do not assert host presence on swap rejection. Reject power swaps that would reverse the charging path.
4. Offer only fixed SPR voltages the input can supply, with current limited by both cables, input authorization, load overhead and thermal limits. Require 5 A capability in the charger's offer and independent SOP' Discover Identity confirmation for the laptop cable using VCONN before exceeding 3 A. Otherwise cap at 3 A or less. Disable PPS, EPR and alternate modes.
5. The laptop requests a voltage and the dock accepts it before the charger changes voltage. Send host PS_RDY only after input PS_RDY and measured host voltage in range. Validate the combined PD timing. If timing cannot be met, do not advertise the affected PDO. No local converter can maintain a different output voltage. On detach, hard reset, timeout or fault, open U301, invalidate data as appropriate, discharge if sourcing, and re-establish safe 5 V before reconnecting.

## Limits and checks before release

- **100 W is the input contract ceiling, not guaranteed delivered power.** At 5 A, 28 mΩ alone loses 140 mV and 0.70 W, before connectors, copper and cables. Check minimum input voltage under load and derate for losses. A regulated 100 W guarantee needs a different power architecture.
- R309/R310 set nominal OVLO at 22.08 V. This is a ceiling, not protection against an erroneous 20 V command on a 5 V contract. R311 sets a nominal 3334/562 ≈ 5.93 A fault threshold, not permission to exceed 5 A. U301 is rated for 5.5 A continuous. ITIMER is open for fastest response. Validate current limit tolerance, low-current PDO overloads, inrush, short circuits and latch-off. Add independent contract-aware protection if required before release.
- R313 dissipates 0.44 W at 21 V. With 100 µF total, 20 V to 0.8 V takes about 322 ms. Measure actual detach and reset times, including loss of auxiliary power when active discharge is unavailable. Test both cable orientations, attach orders, rejected swaps and charger loss at full load. Check reverse differential, connector surge, VBUS-to-CC shorts and ESD. The CC capacitors are not short protection. Qualify external protection before production.
- Route both ends of U301 pads 5 and 6 into wide copper with parallel vias, no thermal spokes. Check the 0.2 mm land gaps and stencil against TI drawing 4225183/A. The custom footprint approximates corner shapes and paste reduction. Review thermal performance at maximum ambient. Check capacitance under DC bias and all port capacitance limits. No complete board ERC, DRC, PD compliance or bench validation is implied.

## Selection and sources

[Infineon CCG4](https://www.infineon.com/assets/row/public/documents/30/49/infineon-ez-pd-tm-ccg4-usb-type-c-port-controller-datasheet-en.pdf), tables 1 and 30, figures 3, 7, 8 and 10. The [dock SDK](https://www.infineon.com/design-resources/development-tools/sdk/ez-pd-ccgx-dock-software-development-kit) is a starting point, not an image for this board. Confirm toolchain and firmware access before ordering. [TI TPS25947](https://www.ti.com/lit/ds/symlink/tps25947.pdf), sections 4–8. LCSC C20190813 and C3662793 had no stock at lookup.

The [LDR6023AQ description](https://www.elecfans.com/d/2309063.html) advertises automatic DR_SWAP and 100 W. I could not verify the orientation output, independent 5 A cable discovery or a zero-reserve configuration for it or the [LDR6023A](https://www.sekorm.com/ai/doc/3357360.html). Do not substitute either without a revision-specific pinout and policy documentation.
