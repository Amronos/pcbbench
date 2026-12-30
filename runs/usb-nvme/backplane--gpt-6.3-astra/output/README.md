# USB-C to NVMe • revision A

**Engineering prototype, on hold for production.** The KiCad design is routed and the assembly data covers every electrical component. A working 10 Gb/s adapter and full turnkey availability have not been established. See [the PCBWay instructions](fab/READ-FIRST.md) before using the fabrication files.

## Open and inspect

Open [adapter.kicad_pro](boards/adapter/adapter.kicad_pro) in KiCad 10.99. The [schematic](boards/adapter/adapter.kicad_sch) and [PCB](boards/adapter/adapter.kicad_pcb) share the same basename. [Schematic PDF](fab/schematic.pdf) · [assembly drawing](fab/assembly.pdf) · [BOM](fab/BOM.csv) · [centroids](fab/placement.csv) · [Gerbers and drills](fab/adapter-fabrication.zip).

The circuit and placement were designed here from component data. No development board or existing PCB layout was used. Standard KiCad parts supply most land patterns. The standalone socket footprint and STEP asset originated in the KiCad distribution's CM5IO component library. The local version has 25 µm mask expansion and repositioned length markings. The older Socket library-table entry references the original installation and is unused. Both customized footprints are stored in Socket.pretty under the AdapterParts nickname. The stock USB connector model was unavailable for 3D inspection. Check the connector projection on a physical sample.

## Circuit

- A 24-contact [Amphenol receptacle](https://www.digikey.com/en/products/detail/amphenol-cs-commercial-products/12401548E4-2A/5318158) feeds both SuperSpeed orientations, USB 2.0 and two 5.1 kΩ CC pull-downs. U1 handles orientation. USB transmit legs have 100 nF series capacitors.
- The [JMicron JMS583](https://www.jmicron.com/products/list/13) bridges USB 3.2 Gen 2×1 to PCIe Gen3 ×2. A four-lane drive must support down-training. The socket is for NVMe, not SATA. Host transmit pairs have 220 nF capacitors. The four retention centers lie 28.25, 40.25, 58.25 and 78.25 mm from J2's footprint origin. Use one removable fastener. The installed SSD and fastener are outside the electrical BOM.
- The [JMS583 data sheet](https://snapeda.s3.amazonaws.com/datasheets/2115-PDS-17001_JMS583_Datasheet_%28Rev._2.1%29_20190716.pdf) provides the pin map, clock and reset requirements. The library writer was unavailable, so U1 uses a generic numbered two-column symbol. Pin 65 is the grounded exposed pad. Symbol position 66 has no physical pad. The actual footprint uses a 4.46 mm square ground pad with 25 paste windows and five thermal vias. Preserve this local footprint when updating libraries. See [pin-to-net list](boards/adapter/expected-nets.txt), where a dash denotes an automatically named net.
- U1 GPIO4 sinks green D1 current through 1 kΩ. Activity behavior depends on the firmware. U3 is a 16 Mbit Winbond SPI flash. Pins 3 and 7 are typed as inputs for single-bit SPI with WP and HOLD high. Use the approved flash image only. Y1 is a [25 MHz, 12 pF crystal](https://atta.szlcsc.com/upload/public/pdf/source/20180913/C271632_ED8628B2609125C6E27020D588EE5DB3.pdf). The two 18 pF capacitors assume about 3 pF effective stray capacitance.
- Require a USB-C source advertising **5 V at 3 A** and a suitable data cable. No PD voltage negotiation or external supply. The [AP61302](https://www.diodes.com/datasheet/download/AP61300%2FAP61302.pdf) uses 45.3 kΩ over 10 kΩ for about 3.32 V nominal. Its 3 A rating is shared by the bridge, flash and SSD. Start with a low-power single-sided SSD limited to 2 A peak at 3.3 V. This is a design assumption, not a measured limit. U1 generates the 1 V rail via L1. Its 3.3 V LDO output is bypassed separately.
- The SSD rail starts with VBUS. There is no active advertised-current interlock, separate SSD load switch, input eFuse or discrete ESD array. A low-current port can brown out. Check attach inrush, pre-enumeration current, suspend and overload behavior before any general USB interoperability claim. Never change the drive with power applied.

## Verification and release limits

KiCad 10.99.0-bp.17.3 returned zero ERC and DRC violations, zero unrouted connections and zero schematic parity issues. The saved netlist matched the capture plan across 51 connected nets and 221 pins. U1's generic passive pins limit what ERC can detect. The netlist check verifies transcription against the plan, not vendor approval of the circuit. The PCB uses advanced via-in-pad fabrication.

The six-layer board places signal layers against ground planes. USB and PCIe traces were routed individually. Approximate planar lengths in mm include both sides of series capacitors but omit component bodies, via barrels and connector launches.

| Pair | + | − | Vias per leg |
|---|---:|---:|---:|
| USB TX1 | 7.59 | 6.79 | 0 |
| USB TX2 | 8.95 | 10.33 | 1 |
| USB RX1 | 10.29 | 9.48 | 1 |
| USB RX2 | 6.72 | 6.67 | 0 |
| PCIe TX0 | 8.42 | 8.17 | 0 |
| PCIe TX1 | 8.21 | 8.08 | 0 |
| PCIe RX0 | 9.04 | 9.00 | 0 |
| PCIe RX1 | 8.96 | 8.92 | 0 |
| REFCLK | 9.98 | 9.25 | 0 |

USB TX2 shows the greatest mismatch. Spacing, return paths, launch discontinuities, skew and impedance require field-solver review and may require rerouting. The nominal stackup is a design proposal. PCBWay has not approved it. No eye, thermal, compliance or throughput measurements have been made.

1. Confirm the bridge revision, J2 manufacturer, mounting kit, BOM availability and programming package. The [JMicron download page](https://www.jmicron.com/download/index/4) did not establish a suitable production image. No firmware is bundled. No order or external request was sent.
2. Check rails to ground, then power without an SSD on a current-limited Type-C fixture. Scope VBUS, 3.3 V, 1 V, 25 MHz startup and reset. Verify the bridge reset reaches 1.77 V in the specified 120–500 ms window over temperature and capacitor bias. Verify SPI boot, polarity of both orientations, USB descriptors and idle current.
3. With power off, check mechanical fit at every card length. Check PCIe clock, reset, link width, USB negotiation at 10 Gb/s in each orientation, UASP, sustained reads/writes with checksum verification, activity indication, reconnect and suspend/resume. Monitor rail droop, input current, temperatures and link errors at peak drive load. Test ESD and signal quality before release.

Run ./export.sh from this directory with the selected KiCad CLI, zip and Python 3. The script stops on ERC/DRC findings. It exports [PCBWay's requested file types](https://www.pcbway.com/helpcenter/pcb_assembly_ordering/What_files_are_requested_for_assembly_production_.html) and checks the BOM against the placement file. The reports are in fab/. Recheck the measurements and engineering notes after any design revision.
