# USB-C integration

All four jacks use the [Amphenol 12401610E4#2A](https://www.amphenol-cs.com/product/12401610e42a.html), a 24-contact, 10 Gb/s, 5 A receptacle. The connector rating is not the downstream current budget.

| Jack | Role | Control and power |
| --- | --- | --- |
| J200 | Laptop, upstream USB data | U200 [HD3SS3212](https://www.ti.com/lit/ds/symlink/hd3ss3212.pdf), external `HOST_FLIP`, `HOST_CC1/2`, `HOST_VBUS` |
| J201 | Charger input | `PD_CC1/2` and `PD_VBUS` to the PD block. Data and SBU open. |
| J210 | D3, downstream | U210 CC/mux, U211 protected `D3_VBUS` from `V5` |
| J230 | D4, downstream | U230 CC/mux, U231 protected `D4_VBUS` from `V5` |

## Orientation and data

TX and RX are relative to the hub on all ports. U200 is enabled continuously. Drive `HOST_FLIP` from the V33 domain before asserting `HOST_PRESENT`. Leave it low or high impedance while V33 is absent. R200 defaults to CC1. The PD block owns host attach detection, power switching and data-role negotiation. Neither high-voltage VBUS net connects directly to V5.

| Active CC | HOST_FLIP | U200 | TX +/− | RX +/− |
| --- | --- | --- | --- | --- |
| CC1 | 0 | B | A2/A3 | B11/B10 |
| CC2 | 1 | C | B2/B3 | A11/A10 |

The [HD3SS3220](https://www.ti.com/lit/ds/symlink/hd3ss3220.pdf) selects the same pairs automatically downstream. Tie A6/B6 and A7/B7 together at each data receptacle. The core owns the single TX coupling stage. Its 220 nF values exceed TI's 75–200 nF example range in table 7-2. Confirm the hub's Gen 2 coupling requirements and receiver common mode (mux range 0–2 V) before release. Do not add series capacitors here.

## Downstream power

Each controller uses GPIO mode (ADDR open), PORT pulled to V5 for DFP, CURRENT_MODE low for default USB current, and 900 kΩ from switched VBUS to VBUS_DET. DIR needs its 200 kΩ pull-up to V33 even though no external logic reads it. VCONN comes from V5, outside the VBUS switch. Its separate fault output is unused.

Keep `Dn_EN` low through rail startup. The first MOSFET pulls ENn_CC low when the hub enables the port. The second clamps switch EN low until the controller pulls ID low on attachment. Removing hub permission turns the switch off regardless of ID. The core supplies the 10 kΩ pull-up on each `Dn_OC_N` fault return.

The [TPS2553](https://www.ti.com/lit/ds/symlink/tps2553.pdf) auto-retries. Equations 1–3 with 23.7 kΩ ±1% give approximately 1.00 A minimum, 1.09 A nominal and 1.18 A maximum. Allow 900 mA per configured SuperSpeed device plus bleed, VCONN and board loads. Do not advertise 1.5 A with this circuit. The 680 Ω bleed draws 7.4 mA at 5 V. With 220 µF +20% and R +1%, a disconnected output falls from 5.5 V to 0.8 V in about 350 ms without external capacitance or backfeed. C214/C234 pad 1 is positive.

## Release checks

- Verify shell-slot soldering on the actual stackup. Amphenol lists a 1 mm tail. The footprints place the mating faces about 0.63 mm beyond the outline. Confirm enclosure clearance and A/B pad escape before routing.
- Route each 90 Ω differential pair over a continuous plane. Keep VBUS and switch currents away from the pairs. Check low-capacitance ESD protection at system level. This block does not include discrete TVS arrays or CC-to-VBUS short protection.
- Verify V5 ramp, VCONN voltage and effective VDD5 bulk capacitance under DC bias. Measure both ports at simultaneous load, then short one and check that only its fault asserts. Test detach discharge, unpowered hot-plug, and 10 Gb/s link training in both orientations on all three data ports.
