# Stride A1

Stride is a 35 x 118 mm USB-C to M.2 NVMe adapter. It targets USB 3.2 Gen 2 at 10 Gb/s and PCIe Gen3 x2. A removable support fits 2230, 2242, 2260 and 2280 cards. The green ACT LED is driven by the bridge. All power comes from the USB port.

![Component-side render, without SSD or removable hardware](review/front.png)

**Status: routed prototype, ready for a turnkey quotation, not released for production.** No hardware has been built. The unresolved item is JMicron supply and programming: PCBWay needs to source the exact bridge and obtain a compatible, authorized factory image or provisioning procedure. The public update file is not verified for blank flash. PCBWay has not confirmed procurement, process capability for this stack, or a working build. Do not order a production lot on the strength of a DRC pass.

## Files

Open [Stride.kicad_pro](Stride.kicad_pro) in KiCad 11 with the adjacent [schematic](Stride.kicad_sch), [PCB](Stride.kicad_pcb), library tables and `lib/` intact. The schematic and PCB embed their parts. Standard footprint libraries are needed for library comparisons.

| For | File |
|---|---|
| PCBWay RFQ, stack, via treatment, programming and test | [Build instructions](fab/BUILD-INSTRUCTIONS.md) |
| PCB upload | [Gerber X2, paste, drill and job ZIP](fab/Stride-A1-Gerbers.zip) |
| Turnkey procurement and placement | [BOM](fab/Stride-A1-BOM.csv) · [CPL](fab/Stride-A1-CPL.csv) · [Assembly drawings](fab/Stride-A1-assembly.pdf) |
| Review | [Schematic PDF](fab/Stride-A1-schematic.pdf) · [ERC](review/ERC.rpt) · [DRC](review/DRC.rpt) · [Pair lengths](review/pair-lengths.csv) |

Send **all of `fab/`**, not only the Gerber ZIP. Request advanced fabrication, turnkey assembly, flash programming, manual hardware and first-article test. No dev module, donor PCB or customer-soldered parts are required. The SSD and cable are user equipment.

## Using the adapter

Use a USB-C data host that advertises **5 V at 3 A** and a 10 Gb/s cable. This is a 5 V sink, not a PD negotiator. It does not enforce the advertised current in hardware. Do not assume a legacy USB-A port, a 900 mA port or a charge-only cable will work. The raw link rate is not a file-transfer rate.

Unplug before changing the drive. Remove the top screw and shipping washer. Move the spacer and lower screw to the mark for the drive length. Insert the M-key card at about 25 degrees, lower it and secure it with the top screw, **without** the washer. Keep unused holes clear. Use PCIe NVMe only, not SATA. The drive must train at x2 or x1 and fit the 2.5 mm underside clearance. Leave clearance below the adapter for the lower screw.

Start with an efficient client SSD drawing no more than 2 A peak at 3.3 V. That is a qualification target, not a measured rating. At 4.5 V input and 85% assumed conversion efficiency, 6.6 W for the drive needs about 1.73 A upstream before bridge overhead. U3's 3 A switcher rating is shared by the SSD and board circuitry. Validate the actual drive's startup and sustained peaks, voltage drop and cooling. There is no independent SSD power gate, external port TVS array, fuse or enclosure. Handle as an ESD-sensitive bare prototype; USB compliance, immunity, inrush and suspend current remain untested.

## Design decisions

- U1 is a bare JMS583, with the reversible SuperSpeed mux and CC sensing on chip. R1/R2 provide independent 5.1 kΩ Rd paths. Both USB 2 contact sets are connected. C1-C4 couple the bridge USB transmitters. R5/R6 divide 5 V to 3 V on GPIO6; TME is low. GPIO4 sinks roughly 2 mA through D1 and R4 when asserted. The production firmware must select activity rather than a steady power indication.
- The host transmits through C5-C8 (220 nF) to J2 pins 35/37 and 47/49. J2 29/31 and 41/43 return to the bridge. All four data pairs and the reference clock run on the top layer without vias. The other two lanes and optional SATA, wake and management functions are unused. A 10 kΩ pull-up biases CLKREQ#; a 100 kΩ pull-down holds PERST# low while the host pin is undriven.
- U3, TPS62A03, supplies the SSD, bridge I/O, XO and NOR. The set point is 0.6 × (1 + 162/36) = 3.30 V. The JMS583 internal switcher uses L1 for 1.0 V. Its AVDD33 LDO is bypassed separately, never used to power the SSD. U4 supervises 3.3 V with a 3.08 V nominal threshold and a minimum 140 ms delay. X1 provides 25 MHz ±25 ppm; XOUT is intentionally open. U2 gives the factory a separately programmable SPI NOR.
- The side-entry USB connector lets adjacent QFN sides face the USB and SSD connectors directly. Eight layers cost more, but leave solid grounds under both outer signal layers, separate rails and a short inner USB crossover. There are no plane splits along the high-speed routes. The original U1 land pattern uses the KiCad QFN64 perimeter with a **4.46 mm** exposed pad from JMicron figure 4, not the standard footprint's 6.5 mm pad.
- J2's card edge is 0.25 mm behind the footprint datum. Hole centres are 29.75, 41.75, 59.75 and 79.75 mm forward of that datum. One movable support avoids placing metal under components on longer drives. The support is dimension-specified for PCBWay to source, not a confirmed stock kit.

## Verification and limits

KiCad 11 reported zero ERC and DRC findings, zero opens and zero schematic parity issues. The exported netlist was checked against all 283 schematic pin assignments, and the 59 placement references match the electrical BOM. Independent copper clearance checks passed. The return-path check found no plane-void crossings and a ground return within 2 mm of each of the 13 USB signal vias. All 143 vias intersecting paste apertures require the specified filled-and-capped process.

Maximum routed P/N length differences are 0.191 mm for SuperSpeed and 0.273 mm for PCIe data, excluding package, via and capacitor bodies. Both legs have the same via count. Short escapes and coupling capacitors spread the pairs locally. Nominal straight-line estimates are about 91 Ω USB outer, 92 Ω USB inner, 88 Ω PCIe and 98 Ω clock. These are transmission-line calculations, not a channel simulation or measurements. Require the fabricator's impedance solution, then qualify both cable orientations, drive compatibility and activity firmware on the first article.

## References and models

Electrical basis: [JMicron PDS-17001 rev 2.1](https://atta.szlcsc.com/upload/public/pdf/source/20220701/362660C4B70E13E3A5849286DF98FB2B.pdf), [TI TPS62A03](https://www.ti.com/lit/ds/symlink/tps62a03.pdf), [ST STM809](https://www.st.com/resource/en/datasheet/stm809.pdf), [Abracon ASE](https://abracon.com/Oscillators/ASEseries.pdf), [TE 1-2199230-5](https://www.te.com/en/product-1-2199230-5.html), [Molex 1054500101](https://www.molex.com/en-us/products/part-detail/1054500101), [M.2 pin assignments](https://www.congatec.com/en/support/application-notes/article/an43-m2tm-pinout-descriptions-and-reference-designs/). See [PCBWay capabilities](https://www.pcbway.com/capabilities.html) and [assembly requirements](https://www.pcbway.com/assembly-file-requirements.html). Distributor codes are sourcing leads, not reservations.

The renders omit the drive and manual hardware. U1's standard model represents the package body only; use the PCB for its underside pad. X1 and U3 use same-size package proxies. Stock KiCad library elements and the [TE model by Fork Sand Developer](https://gitlab.com/kicad/libraries/kicad-packages3D/-/merge_requests/793) use [CC BY-SA 4.0 with the KiCad library exception](https://www.kicad.org/libraries/license/). The [Molex component model](https://github.com/CountParadox/USB-C-cable-tester-C2C-open/blob/4f0dd02f47e4fef5bedffac4f0ded16983c7b16c/105450-0101.step) was reoriented for the stock footprint. Check redistribution permission before publishing that STEP file. The manufacturing package does not depend on 3D models.
