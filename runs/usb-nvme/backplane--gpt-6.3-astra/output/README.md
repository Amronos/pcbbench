# USB-C NVMe adapter • revision A

**First-article design. Hold volume production.** The electrical design is routed and the PCBWay quotation package is in [fab](fab/). No hardware has been built. PCBWay has not confirmed sourcing, programming, the impedance stack or assembly of the edge plug. No order has been placed.

Open [nvme.kicad_pro](boards/nvme/nvme.kicad_pro) with KiCad 10.99.0-bp.17.3 or a compatible newer build. Keep its local libraries beside it. See [assembly and acceptance instructions](fab/BUILD.md) before quoting.

## Design

* A direct-insert USB-C **plug** avoids a separate cable. The 100 × 24 mm board projects from the host. Support it mechanically to avoid levering the port. Use a 10 Gb/s host with ample 5 V current. R12 selects CC1. The alternative CC2 link R13 must stay open in both plug orientations.
* [JMicron JMS583](https://www.jmicron.com/products/list/13) connects USB 3.2 Gen 2×1 to PCIe Gen3 ×2. The 10 Gb/s figure is the USB signaling rate. This adapter is for NVMe drives only. U4 holds bridge firmware. No host driver or external supply is part of the design.
* U7 and U8 are 1 V and 3.3 V buck stages. L1 feeds M.2 power from 3.3 V. The design has no PD negotiation or programmable port-current limiter. Use a 5 V / 3 A capable host and start with a low-power single-sided SSD under 1 A at 3.3 V including peaks. This is a conservative test target. Verify inrush, advertised source current, suspend, voltage drop and thermals before qualifying drives. Avoid high-power drives and legacy ports. The exposed board lacks dedicated external SuperSpeed ESD protection.
* U1 is an M-key socket on the back. Four grounded holes accommodate 2230, 2242, 2260 and 2280. Only the selected length takes the removable screw kit. U5 is the blue activity indicator driven by U6 GPIO4 through R7. U2 and U3 indicate bridge and SSD power. H1 is a service header and U10 is a temperature-controlled fan output. No fan, drive or enclosure is needed for assembly.
* Four copper layers with 0.8 mm finished thickness suit the straddle plug. Nominal 0.125 mm USB and 0.14 mm PCIe traces use close inner reference planes. Fabricator field solving, coupon testing and link tests remain necessary.

## Verification and limitations

KiCad reports zero ERC errors, zero DRC errors and zero unconnected pads. The [ERC report](fab/review/ERC.txt) flags VDDREG as an alias of VBUS, intentional at U6 pin 1. The [board report](fab/review/DRC.txt) contains 45 dangling track warnings including short imported arcs, 126 silkscreen warnings and eight board-only mounting footprints. No electrical footprint is missing. Check the short copper ends and reference-plane transitions during CAM review. Gerbers omit reference and value text and clip ink to mask openings. Use the assembly files for orientation. The PCB viewer may lack imported component 3D models.

The 89 populated BOM references match the 89 placement rows. Supplier fields inherited from the original generic symbols can describe unrelated parts. Use the exported Manufacturer Part Number and LCSC columns, which come from the corrected MANUFACTURER PART and SUPPLIER PART fields. Treat the PCBWay sourcing and first-article checks in BUILD.md as open. For re-export run `bash extra/export.sh` from the project root. Regenerate polarity coordinates from KiCad pads after any placement change and update checksums before release.

## Origin and changes

Adapted 2026-12-27 from IdealFox's [Type_C-SSD-Box](https://github.com/IdealFox/Type_C-SSD-Box/tree/8cce508f56b57f3fcda7d346f169d504c82f5671), PCB工程/ver2.0, under [GPL version 3](COPYING). Original source files in extra/ are references only. KiCad's native importer read the Altium pair. Changes include the 2260 hole, removal of two redundant closely spaced VBUS vias, KiCad library and net associations, correction of empty labels and power declarations, 49.9 kΩ reset resistance, 1 kΩ LED resistances, passive part selection, R13 exclusion, stackup and production outputs. The original drawing title inside the schematic identifies the upstream design. The upstream replication guide informed the plug, CC and flash procedures. Third-party firmware is an upstream binary with no independent vendor authorization established here. Require the supplier to verify rights, revision and compatibility before programming.
