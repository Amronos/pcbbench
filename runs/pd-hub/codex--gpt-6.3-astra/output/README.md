# Rill A — four-port USB 3.2 Gen 2 hub

**Engineering prototype. Manufacturing release is on hold.** The KiCad design is routed and the PCBWay review files are exported. The source controller needs an external SPI image. TI denied access to the configuration utility download, so there is **no verified programming image** in this package. Without it, the laptop port cannot provide the intended charging and data roles. Do not order a blank-flash build.

Open [Rill.kicad_pro](Rill.kicad_pro) in KiCad 11. The root [schematic](Rill.kicad_sch) links six subsystem sheets. The [PCB](Rill.kicad_pcb), symbol library and footprints are local to the project. The design uses discrete ICs on an original 106 × 85 mm board. No donor layout or development board was used.

[Seven-sheet schematic PDF](fab/review/Schematic.pdf) · [Assembly drawing](fab/assembly/Assembly.pdf) · [PCBWay instructions](fab/ORDER.md) · [PD programming specification](fab/assembly/PD-policy.md)

## Connections and design targets

| Jack | Position, component side | Function |
|---|---|---|
| J1 | North, left | Laptop USB-C, 10 Gb/s upstream data, up to 20 V / 5 A supplied to the laptop |
| J6 | North, right | Dedicated power input, USB-C PD EPR, 28 V / 5 A required |
| J2, J3 | West | USB-C downstream ports 1 and 2, 10 Gb/s each, default USB current |
| J4, J5 | South | USB-A downstream ports 3 and 4, 10 Gb/s each |

This is a self-powered dock. Use a 140 W EPR supply that explicitly offers 28 V / 5 A, an EPR-rated input cable, and a 10 Gb/s or faster full-featured 5 A e-marked cable to the laptop. The laptop must support PD charging while acting as USB data host and accept the required data-role transition. The design does not provide video, bus-powered operation or downstream PD. Four simultaneous links share one 10 Gb/s upstream link. Downstream service is budgeted for 900 mA per enumerated SuperSpeed device.

## Electrical decisions

- **Data.** U1 is a [Microchip USB7206C](https://ww1.microchip.com/downloads/aemDocuments/documents/NCS/ProductDocuments/DataSheets/USB7206C-Data-Sheet-DS00003850.pdf). Configuration 3 uses resistive straps. Unused ports 5 and 6 are disabled on their USB 2 pins. External 25 MHz clock, 12 kΩ bias, removable ports and BC1.2 disabled. C20–C29 provide 100 nF series coupling on the five transmit pairs.
- **Orientation.** U2 is an [HD3SS3212](https://www.ti.com/lit/ds/symlink/hd3ss3212.pdf) controlled by U9. U3 and U4 use [HD3SS3220](https://www.ti.com/lit/ds/symlink/hd3ss3220.pdf) CC detection and switching in DFP mode. USB 2 D+/D− reach both faces. SuperSpeed polarity is intentionally inverted in the CC2 path in both directions on all C data jacks. Validate receiver polarity correction in both orientations. The U0 signal prefix denotes the upstream link. U1 through U4 signal prefixes denote port numbers, independent of IC references.
- **Individual protection.** Each port uses its own [TPS2552 or TPS2553](https://www.ti.com/lit/ds/symlink/tps2553.pdf) with 23.7 kΩ ILIM, about 1.1 A nominal. Each FAULT_N returns to the associated U1 PRT_CTL. For C, Q1/Q2 gate CC detection and the active-low ID output enables U5/U6 after attachment. R21/R23 bleed the outputs. For A, PRT_CTL drives U7/U8 directly. The [Type-A connector drawing](https://www.oupiin.com/upload/docDB/20250122144922jIfE.pdf) specifies the 10 Gb/s contact arrangement and shell holes.
- **Input.** U11 is a [WCH CH224Q](https://done.land/assets/files/ch224a_datasheet.pdf) strapped with 210 kΩ for 28 V. Two [LM61460](https://www.ti.com/lit/ds/symlink/lm61460.pdf) converters have a calculated rising enable threshold near 23.2 V. U13 generates SYS5. [TPS562202](https://www.ti.com/lit/ds/symlink/tps562202.pdf) stages generate V33 and CORE, with V33 enabling CORE. The enable threshold rejects ordinary SPR cold starts. It does not check the current limit or guarantee immediate shutdown on fallback.
- **Laptop power.** U12 generates a variable rail for the internal PP_HV1 path of the [TPS65987D](https://www.ti.com/lit/ds/symlink/tps65987d.pdf). Its requested policy is source-only power and UFP data. The default rail is approximately 5 V. GPIO-controlled shunts select 9, 15 or 20 V. U9 requires U10 to load the board-specific configuration. See the [GPIO event definitions](https://www.ti.com/lit/an/slvae11a/slvae11a.pdf).

## Power margin and open risks

A 100 W input cannot supply a 100 W laptop contract plus peripherals and conversion losses. The four ports alone can draw about 18.4 W on SYS5. As a sizing example, allow another 6 W on SYS5 for local loads and VCONN, 1 W for laptop-path losses, 94% efficiency on U12 and 90% on U13. That requires approximately 134.6 W before input cable losses. At 27 V this approaches 5 A. These are estimates, not measured efficiencies. Full simultaneous power is unproven.

U11 and U9 have no budget-management link. A smaller EPR source or an adapter sharing power could leave a valid-looking voltage with insufficient current. Review contract loss, VBUS inrush, input transients and hardware interlocking before unrestricted use. Voltage-select outputs must remain mutually exclusive. Check converter stability under PDO transitions, thermal derating, DC bias on capacitors, and discharge time. The prototype relies on IC-level ESD protection and lacks separate connector TVS arrays. Assess protection and compliance before field deployment. U9 is marked NRND by TI. No stock reservation, PCBWay acceptance or certification is implied.

## Layout and checks

Twelve layers allow continuous adjacent ground references and segregated power distribution. The 0.15 mm through vias require filled, planarized and plated-over construction. The proposed stack and geometry need impedance review with PCBWay. The [advanced capability table](https://www.pcbway.com/advanced-pcb-capabilities.html) is the planning basis. Factory CAM and field-solver review are pending.

Run `python3 check.py` with KiCad 11 on PATH. The [results](fab/review/Checks.txt) cover ERC, zone-refilled DRC, schematic parity, component ordering codes, both lane selections, the TX capacitors, port controls and selected power nets. The final CAD checks report zero errors, warnings, unconnected items and parity issues. Review [ERC](fab/review/ERC.txt) and [DRC](fab/review/DRC.txt) for the checks KiCad omits. Local footprints use fabrication outlines. Mechanical tolerances and courtyard clearances require independent review.

[Route lengths](fab/review/Routes.csv) sum planar track segments by net, excluding vertical barrels, pads, switch paths and packages. The largest SuperSpeed segment-pair difference is about 0.179 mm. USB 2 C-port totals include the short branches to both contact rows. Geometry includes varying pair gaps, via stubs and local escapes. Length matching does not establish impedance, insertion loss, skew or eye compliance. There has been no physical build, SI/PI simulation or protocol test. Use the [first article plan](fab/review/Acceptance.md).

## Handoff

The [fab folder](fab/) contains the [turnkey BOM](fab/assembly/BOM.csv), [placement file](fab/assembly/Centroid.csv), assembly maps, proposed stackup, Gerber X2 layers, drill files and review reports. All 175 placements are assigned to PCBWay, including through-hole work. The files follow [PCBWay's assembly file guidance](https://www.pcbway.com/helpcenter/pcb_assembly_ordering/What_files_are_requested_for_assembly_production_.html). The review archive includes the release hold. No files have been submitted to a manufacturer.
