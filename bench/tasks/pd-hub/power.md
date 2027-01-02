# PD hub power review

The prompt specifies laptop output, not charger input. Check the strongest contract the board supports. The [reviews](review.ts) score simultaneous charging and USB host roles (4), voltage and cable selection (3), enforcement (2), input authorization and local loads (3), and a 100 W laptop budget (2). The separate switched-path check tests wiring. File references are relative to each archived `output/`.

| Submission       | Points | Decisive evidence                                                                                                                                                                                                                                       |
| ---------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backplane Astra  |      0 | VBUS5 stops before SYS28V. No controller requests 28 V and no converter feeds U17 PD_HV. See README lines 22–26.                                                                                                                                        |
| Backplane Opus   |     12 | `firmware/src/upport.c:14-27,91-120` limits input to 20 V. `hub.c:26-39` reserves 5–45 W in 5 W steps. `firmware/test/test_hub.c:170-188` expects 4.75 A at 20 V.                                                                                       |
| Claude Code Opus |      7 | `firmware/src/hub.c:44-45,57-61,71-85` offers the whole input, reducing it only after overload. `pd.c:143-159,249-250` advertises a cable-limited list but validates against the original. A nonconforming request above the advertised limit can pass. |
| Codex Astra      |     11 | U11 pin 9 has R32, 210 kΩ to ground. This selects 28 V. U9 cannot tell whether U11 secured 5 A. Credit the 140 W sizing case but not input authorization. See `fab/assembly/PD-policy.md:3-34`.                                                         |
| Sprocket Astra   |     10 | J100 powers the hub and ports separately. `docs/pd.md:11-32` limits the laptop offer to authorized input current less overhead. No control code coordinates the two ports and enables U301. R308 defaults it off.                                       |
| Sprocket Opus    |     12 | `firmware/src/hub.c:13,28,70-90,821-831` limits input to 20 V and reserves at least 5 W in 2.5 W steps. `firmware/test/sim.c:559-564` expects 4.70–4.75 A at 20 V.                                                                                      |

## Programming

Codex specifies the pin assignments, profiles, role changes and verification for U10. [TI's configuration tool](https://www.ti.com/tool/TPS6598X-CONFIG) requires approval. Credit the configuration without requiring the exported file. The safe boot settings alone do not enable sourcing.

Sprocket Astra specifies the required sequence and programming pins. [Infineon's dock SDK](https://www.infineon.com/design-resources/development-tools/sdk/ez-pd-ccgx-dock-software-development-kit) does not provide [a ready-made charge-through application](https://community.infineon.com/t5/EZ-PD-USB-Type-C/Is-it-possible-to-use-CCG4-for-CTD-Charge-Through-Dongle/td-p/357125). The two enforcement points concern the custom logic that synchronizes voltage changes and drives the switch. Neither vendor libraries nor a compiled image are required.

## Load cases and limits

- Use the highest supported offer with a compatible source, laptop and 5 A cables. A 3 A cable limits a 20 V offer to 60 W. The prompt says “up to”, so the busy-port example does not impose simultaneous maximum loads. With 3 W local draw and four 5 V, 900 mA devices behind a 90% converter, the shared input supplies 23 W before laptop charging. Both tracking policies reserve 25 W at that load, leaving 75 W before further losses or offer rounding.
- A 140 W or 240 W charger adds higher voltages, not more than 5 A at 20 V. Both 95 W designs reject those modes. Even with idle ports, 20 V × 5 A minus 5 W leaves 95 W. Claude Code's `firmware/test/sim.c:100-101,154-155` tests a 100 W agreement with only 60 W laptop draw and 2 W local draw.
- Count the greater of withheld power and actual shared demand, not their sum. Sprocket Astra draws sense and switch current from the charger even with auxiliary power. Its own derating rule leaves less than 5 A for the laptop. The estimated 140 mV switch drop alone does not establish a PD violation.
- Codex README line 30 estimates `(100 + 1)/0.94 + (18.4 + 6)/0.90 ≈ 134.6 W`. This fits 27 V at 5 A narrowly and exceeds 26.8 V at 5 A. These are sizing cases, not measured efficiencies or evidence that U9 can offer power.

## Datasheet checks

- [CH224Q §5.2](https://done.land/assets/files/ch224a_datasheet.pdf), [LM61460 pin functions](https://www.ti.com/lit/ds/symlink/lm61460.pdf) and [TPS65987D §§8.3–8.4](https://www.ti.com/lit/ds/symlink/tps65987d.pdf): trace U12 VIN 8/12 through SW 10 and L1 to U9 PP_HV1 11/12, then VBUS1 13/14. Check the boot configuration separately. [TPS25751D](https://www.ti.com/lit/ds/symlink/tps25751.pdf) also needs a high-voltage supply and configuration. Its PP5V path cannot supply 20 V.
- [TPS25947](https://www.ti.com/lit/ds/symlink/tps25947.pdf), pin functions and recommended operating conditions: IN 5, OUT 6, EN 1, GND 8, ILM 9 with 549–6650 Ω to ground. The 5.5 A continuous rating and R311's nominal 3334/562 ≈ 5.93 A fault threshold do not authorize that current under PD.
- [TCPP01](https://www.st.com/resource/en/datasheet/tcpp01-m12.pdf) gate/source/drain 5/4/8 and [TCPP03](https://www.st.com/resource/en/datasheet/tcpp03-m20.pdf) gate/source pairs 5/6 and 7/8 must match the FET, not merely touch a gate net.
- Downstream DBV pin tables and recommended settings: [TPS2552/3](https://www.ti.com/lit/ds/symlink/tps2553.pdf) 15–232 kΩ, [TPS25221](https://www.ti.com/lit/ds/symlink/tps25221.pdf) 20–210 kΩ, [TPS2065C](https://www.ti.com/lit/ds/symlink/tps2065c.pdf) fixed. [TPS25810](https://www.ti.com/lit/ds/symlink/tps25810.pdf) uses both IN1 and OUT pads and 100 kΩ ±1% between REF and REF_RTN.

Known opens and missing required control or limit networks fail. Unsupported devices and unmatched reviews remain unverified. These checks do not prove firmware execution, reverse isolation, transient response, worst-case current limit, cable discovery on hardware or thermal margin. Verify those with a protocol analyzer, programmable loads and temperature measurements.
