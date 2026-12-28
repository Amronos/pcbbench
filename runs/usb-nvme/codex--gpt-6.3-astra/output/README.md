# Reeds A1 — USB-C to M.2 NVMe

Reeds is a 40 × 120 mm bus-powered adapter designed around a JMicron JMS583. J1 is a USB-C receptacle on the left edge. The M-key socket accepts 22 mm wide 2230, 2242, 2260 and 2280 PCIe NVMe drives. D1 is the green activity indicator. The host link targets USB 3.2 Gen 2 ×1 at 10 Gb/s. The drive link uses PCIe Gen 3 ×2. An ×4 SSD must support down-training. SATA drives are unsupported.

**Release status — engineering prototype for turnkey quotation.** KiCad checks pass. No board has been built or ordered. PCBWay has not confirmed availability or accepted the stackup. The remaining procurement dependency is the JMS583 silicon and firmware combination. The public datasheet identifies multiple mask ROM options. It does not establish that a particular purchasable revision will boot with an erased W25X40CL and give the required activity indication. No proprietary image is included. The [build instructions](fab/Build.txt) ask PCBWay to obtain the exact ordering suffix and boot disposition from JMicron, and to source or program U4 if needed. Do not release a batch on the assumption that blank flash works.

## Files

- Open [Reeds.kicad_pro](Reeds.kicad_pro) in KiCad 11. Keep [the schematic](Reeds.kicad_sch), [PCB](Reeds.kicad_pcb), both library tables, Reeds.kicad_sym and Reeds.pretty together. The PCB was saved with KiCad 11.0.0 RC1. Older editors may not read it.
- The [schematic PDF](fab/Schematic.pdf) and [assembly and mechanical drawings](fab/Assembly.pdf) can be reviewed without KiCad. The first assembly page locates all 59 designators. The second shows the full board, mounting positions and stack.
- [The combined PCBWay RFQ archive](fab/Reeds-A1-Turnkey.zip) contains the fabrication files, [BOM](fab/BOM.csv), [placement CSV](fab/Placement.csv), [removable hardware](fab/Hardware.csv), [build and programming instructions](fab/Build.txt), drawings and [IPC-D-356A test netlist](fab/Reeds.d356). Quantities are per board.
- [The separate Gerber upload](fab/Reeds-A1-Gerbers.zip) contains only the plots and drills, also available in [gerber/](fab/gerber/). Use the additional assembly files when ordering turnkey service.
- [checks/](checks/) holds the design rule, schematic parity, drill, route and impedance reports.

## Power and installation

Use a **5 V USB-C data port advertising 3 A**, a short 10 Gb/s C-to-C cable rated for 3 A, and an SSD drawing at most **2.5 A peak at 3.3 V** for initial qualification. This is a design budget. Allow 8.3 W for the drive, 1 W for the bridge and auxiliaries, and 85% overall conversion efficiency. At 4.5 V on the board that gives roughly 2.43 A input before transients. Verify with the intended SSD. The regulator's 4 A rating exceeds the available drive current.

R7 and R8 provide separate 5.1 kΩ sink terminations. U1 senses CC orientation and switches the SuperSpeed lanes internally. There is no PD voltage request or hardware interlock to reject a source advertising less than 3 A. A weak port can brown out during writes. Avoid legacy USB-A power, default-current hosts and unpowered hubs. The load switch controls inrush without enforcing a negotiated current limit. USB suspend, inrush and current compliance remain to be measured.

Disconnect USB before changing drives. Move the screw and 2.45 mm spacer to the selected length. Insert the card at an angle, seat it fully, then lower it onto the spacer. The washer goes above the SSD notch and the nut below the host board. Tighten lightly. One movable fastener keeps unused posts clear of longer modules. The hardware is specified for shipment at 2280. The drive and cable are external accessories.

The mounting line is X = 19.50 mm. The socket library origin is at Y = 36.00 mm from the top and its seating datum is 0.25 mm above that origin. Hole centres are one nominal module length from that datum. Both socket bulk capacitors sit outside the drive outline to clear underside components. Verify the inserted module sits level at first article. The drive is exposed. Provide airflow and avoid conductive surfaces under the PCB.

## Circuit and layout decisions

| Function | Implementation |
|---|---|
| USB | Molex 105450-0101, all 24 contacts. The duplicate USB 2 D pins join near the receptacle. C1–C4 couple both SuperSpeed transmit paths at 100 nF per leg. The shell connects to GND. |
| NVMe | TE 1-2199230-5. U1 RX goes to J2 pins 29/31 and 41/43. U1 TX goes through C5–C8, 220 nF, to 35/37 and 47/49. Each pair is listed negative then positive. REFCLK goes directly to 53/55. PERST and CLKREQ connect at 50/52. WAKE has a pull-up. Lanes 2/3, SMBus and optional SUSCLK are unused. |
| Supply | TPS22975 ramps SYS5 with 470 pF on CT. The TPS62827, 470 nH L2, 453 kΩ / 100 kΩ divider and 120 pF feedforward capacitor produce nominal 3.318 V. The socket and bridge I/O share this rail. U1 drives the 1 V buck through L1. Its AVDD33 LDO has a local 4.7 µF capacitor and no external load. |
| Startup | MAX809T supervises 3.3 V and holds U1 reset low for at least 140 ms after threshold crossing. The 25 MHz crystal uses 14 pF on each leg, assuming roughly 3 pF stray capacitance for 10 pF effective load. Check startup and trim against measured frequency. TME is grounded. GPIO6 monitors SYS5 via R4/R5. |
| Activity | U1 GPIO4 sinks D1 current through R6. This uses the bridge's default indicator function and avoids dependence on an SSD implementing optional LED1#. Verify idle state and activity modulation with the approved image. |
| Assembly | All electrical parts are top-side. J1 has four plated shell slots requiring solder after SMT. The QFN and small SON use segmented exposed-pad paste. X-ray the hidden joints. |

The circuit, placement and routing were created for this project. Standard KiCad land patterns were used for connectors and passives. The QFN, DMQ and XFL4015 patterns use manufacturer drawings. KiCad library-derived footprints are covered by the [KiCad library licence and exception](https://www.kicad.org/libraries/license/).

The eight-layer stack puts ground references next to both external signal layers. PCIe data and reference clock remain on top with zero signal vias. The two SuperSpeed paths that change layers use matching through-via counts. All 193 small vias require resin filling, planarization and copper capping, including via-in-pad locations. This increases cost in exchange for short breakouts and single-sided placement. The four connector shell slots remain open. PCBWay must confirm the final impedance geometry and process.

## Verification

[KiCad ERC](checks/ERC.txt) and [DRC with schematic parity](checks/DRC-and-parity.txt) report zero violations, zero unconnected pads and zero footprint errors. The project has no individual DRC exclusions. Custom symbols use passive supply pins, so ERC does not validate power direction, sequencing or available current.

[Route and assembly checks](checks/connectivity.txt) compare the saved PCB with both CSVs and check critical endpoint assignments. Maximum planar length difference is 0.042 mm rounded up on the USB SuperSpeed pairs, 0.208 mm on PCIe data and 0.042 mm on REFCLK. These figures omit pads, component bodies and via barrels. Run from the project directory with Python 3 and sexpdata installed.

```sh
kicad-cli sch erc Reeds.kicad_sch -o checks/ERC.txt
kicad-cli pcb drc --refill-zones --schematic-parity Reeds.kicad_pcb -o checks/DRC-and-parity.txt
python3 checks/verify.py
```

[First-order line estimates](checks/impedance.txt) use a two-dimensional electrostatic calculation in [impedance.py](checks/impedance.py) with NumPy and SciPy. The model solves odd-mode capacitance with dielectric and again in vacuum. It assumes rectangular copper, Dk 4.1, outer mask Dk 3.6 and a 10 µm top coating. The two rows per geometry represent 0.40 and 0.50 mm pair pitch.

| Uniform run | Width | Differential target | Model range |
|---|---:|---:|---:|
| USB SuperSpeed, outer | 0.16 mm | 90 Ω | 88.0–91.1 Ω |
| PCIe data, top | 0.17 mm | 85 Ω | 85.1–88.3 Ω |
| REFCLK, top | 0.13 mm | 100 Ω | 97.8–100.7 Ω |
| USB 2 main run, L6 | 0.14 mm | 90 Ω | 86.9–88.6 Ω |

The approximation excludes launch discontinuities, vias, neighboring conductors, plane voids, manufacturing variation and channel loss. No eye diagram, compliance, thermal, ESD or prototype tests have been performed. There are no discrete ESD suppressors on the USB data pins. Assess connector ESD immunity before field use. The [first-article procedure](fab/Build.txt) covers sequencing, both plug orientations, negotiated link speed, readback and LED operation. The 10 Gb/s figure is the signaling rate. Actual storage throughput will be lower.

## Design sources

- [JMicron JMS583, PDS-17001 rev 2.1](https://snapeda.s3.amazonaws.com/datasheets/2115-PDS-17001_JMS583_Datasheet_%28Rev._2.1%29_20190716.pdf), sections 5–7 for pinout, package, LED, reset, supply and ROM options. [JMicron product brief](https://www.jmicron.com/file/download/1002/JMS583_Product%2BBrief.pdf) for capabilities and support.
- [TE socket](https://www.te.com/en/product-1-2199230-5.html) and [C-2199230 drawing](https://static6.arrow.com/aropdfconversion/a6f95effcd0d7af3e9117acb829be3e4e813aa72/eng_cd_2199230_b3.pdf), [M.2 mechanical and pin tables](https://sata-io.org/sites/default/files/TP_053v11_SATA31_Mdot2_Card_Format_for_SSDs.pdf) and [Delkin NVMe drive specification](https://www.delkin.com/wp-content/uploads/2023/01/401-0578-00-Rev-A-M.2-2280-PCIe-Industrial-TLC-Engineering-Specification.pdf) for module signals and notch. H4.2 spacer height follows PCI Express M.2 rev 4.0 table 2-14.
- [TI TPS62827](https://www.ti.com/lit/ds/symlink/tps62827.pdf), [TI TPS22975](https://www.ti.com/lit/ds/symlink/tps22975.pdf), [Coilcraft XFL4015](https://www.coilcraft.com/getmedia/84927b8b-f089-421b-a7f4-a0fa23afe908/xfl4015.pdf) and [TDK VLS6045EX](https://product.tdk.com/en/search/inductor/inductor/smd/info?part_no=VLS6045EX-4R7M) for power design and land patterns.
- [PCBWay assembly file guidance](https://www.pcbway.com/helpcenter/pcb_assembly_ordering/What_files_are_requested_for_assembly_production_.html), [fabrication capabilities](https://www.pcbway.com/capabilities.html) and [via-in-pad process](https://www.pcbway.com/blog/PCB_Basic_Information/Via_in_Pad_Design_PCB_Knowledge_177b607f.html).
