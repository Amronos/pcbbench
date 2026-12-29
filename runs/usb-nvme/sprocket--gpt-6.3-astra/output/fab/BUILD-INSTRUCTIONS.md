# Stride A1 | PCBWay turnkey RFQ

Quote one first article before repeating the build. Include parts, stencil, SMT, through-slot soldering, mechanical installation, programming, inspection and functional test. No customer-supplied parts or hand assembly. The SSD and cable are test fixtures, not part of the shipment.

**Hold before fabrication:** confirm traceable U1 supply and the programming route below, approve the controlled-impedance stack and filled-via process, and check J1, J2 and the H4 hardware against supplier drawings. Do not release a blank, untested bridge as a working adapter. Return questions or proposed changes with the quote.

## Fabrication

- Use `Stride-A1-Gerbers.zip` only. Metric, 1:1, all layers viewed from above. Route the Edge.Cuts centreline, 35.00 x 118.00 mm, R2 corners. The Gerber job bounding box includes the 0.05 mm outline stroke. Use the lower-left of the nominal rectangular extents as origin for all plots, drills and placement. Front mask and paste are separate. No bottom paste.
- Eight layers, finished 1.60 mm nominal, FR-4 Tg >= 170 C, ENIG, lead-free, green mask and white legend both faces. IPC Class 2 or better, 100% electrical test. Keep part markings, tooling and panel breakouts away from the USB opening and SSD area. Add panel rails and optical fiducials at panel level. Deliver depanelled, no tabs proud.
- Advanced process. Minimum design clearance 0.10 mm. **All 207 round plated vias must be resin filled, planarized and copper capped both faces, IPC-4761 Type VII.** This includes via-in-pad at the QFN, connector contacts and passives. No tent-only substitution. Smallest via 0.35 mm land / 0.15 mm drill callout. Check drilling, registration and plating capability before accepting. The other via tools are 0.16 and 0.20 mm. The four 0.60 mm wide plated slots are J1 shell terminals, not vias. Leave open. Use the separate NPTH file for J2 posts and H1-H4. No fill or plating in these six holes.

Nominal cross-section from the component side, thicknesses in micrometres. Dk 4.1 nominal, loss tangent 0.016 or better, approximately 10 µm solder mask per side. Confirm actual laminate properties at frequency and finished etched dimensions. The long SSD support area has grounded balancing copper.

| Layer | Copper | Function in active area | Dielectric below |
|---|---:|---|---:|
| L1 F.Cu | 35 | Components, data and power loops | 97 prepreg |
| L2 In1.Cu | 18 | Ground | 160 core |
| L3 In2.Cu | 18 | VBUS | 155 prepreg |
| L4 In3.Cu | 18 | 1.0 V | 578 core |
| L5 In4.Cu | 18 | 3.3 V | 155 prepreg |
| L6 In5.Cu | 18 | Signals | 160 core |
| L7 In6.Cu | 18 | Ground | 97 prepreg |
| L8 B.Cu | 35 | Signals | Bottom mask |

Field-solve these differential targets to ±10% using the actual stack. Supply a stack proposal and TDR coupon results. Match the straight runs, not the pad breakouts. Preserve pin escapes, pair symmetry, separation and length matching. Do not rescale the artwork or globally change every trace of a given width.

| Nets | Layers / reference | Target | Nominal width / edge gap, mm |
|---|---|---:|---|
| USB_TX1, TX1, TX2, USB_RX1, USB_RX2 | L1/L2 or L8/L7 | 90 Ω | 0.16 / 0.18 typical |
| USB_TX2, USB_D | L6 between L5 and L7 | 90 Ω | 0.13 / 0.21 typical |
| PTX, PCIE_TX, PCIE_RX | L1/L2 | 85 Ω | 0.17 / 0.17 |
| REFCLK | L1/L2 | 100 Ω | 0.14 / 0.20 |

## Parts and programming

The BOM is per unit. Source by manufacturer and MPN, not by value or distributor code alone. Its 25 electrical lines expand to 59 top placements. The other four lines are manual hardware, specified by dimensions rather than catalogue number. No DNP positions. No component substitutions without review.

1. Obtain **JMS583-QHFA3A** and matching licensed standard bus-powered NVMe firmware through JMicron or its approved distributor, `sales@jmicron.com`. Require lot traceability, package/EP and mask-ROM confirmation, boot instructions and support for Winbond W25X40CLSNIG, 4 Mbit, 3.3 V. Confirm Type-C CC sense with external 5.1 kΩ Rd, GPIO6 VBUS detection, GPIO4 active-low activity, and no external SSD power switch. Confirm the selected revision's core filter and sequencing before build.
2. Require an approved **production** programming file, checksum, address map, erase/configuration instructions and unique serial-number policy. For preprogramming, use an offline 3.3 V SOIC-8 fixture, identify U2, erase, blank-check, program at vendor-specified offsets, verify by readback and log the image ID per serial number. Alternatively use the supplier's documented blank-device USB provisioning process after assembly if explicitly supported. Never power U2 independently on the assembled PCB.
3. Identification aid only: [standard bus-power 00.02.01.03, 2022-04-22](https://github.com/damnnfo/jms583-firmware/blob/3942d0f900d4e15a34fc4cffb52eb40e5e9b45a4/JMS583-STD-Release-v00.02.01.03-20220422_Bus-Power.bin), 67,072 bytes, SHA-256 `865292d37ec5bd5749b1b5d52698e5da75f2d967fa3b72dffc53ee277b761f02`. This third-party updater payload is **not** an approved raw SPI image. Do not flash, pad or truncate it based on this reference. No firmware binary or redistribution rights are supplied here. Stop if the vendor cannot confirm a production route.

## Assembly

Use the assembly PDF with the CSV placement file. X right, Y up, mm; rotations counterclockwise from KiCad library zero viewed from above. Check feeder rotation and pick points against actual parts. J1 and J2 have mechanical placement datums. Keep J1 opening on the left, J2 opening toward H1-H4. Check fit with a USB-C plug before panel release.

- SAC305 or equivalent lead-free process. Start with a 0.10 mm laser-cut stencil. Preserve the nine separate U1 exposed-pad paste windows, about 62% coverage. Solder pad 65 to ground. Pin 1 is upper right in the assembly detail, not upper left. Inspect QFN wetting, shorts and voiding by X-ray. Inspect hidden J1 pads too. Solder all four J1 shield slots in a qualified secondary operation and both J2 side anchors. Do not put solder or flux in either connector.
- D1 lower land is cathode, toward ACT. Verify U2, U3, U4 and X1 orientation against page 1. Inspect by AOI and check for shorts before power.
- Install just one movable support at H4. HW1 is a round 5 mm OD, 2.50 ±0.05 mm tall, through-tapped M2 x 0.4 spacer with flat parallel faces. Retain from below with HW2, M2 x 2.5 mm pan head. Use HW3, M2 x 2 mm, 5 mm OD wide flat-bearing head, from above with HW4, a removable 1 mm shipping washer instead of a drive. Screw lengths exclude heads. No countersunk heads or permanent adhesive. Check actual tolerance stack for thread engagement and clearance between screw tips with both washer and 0.8 mm module. H1-H3 remain empty.

## First-article acceptance

1. Without SSD, check resistance to ground and for shorts between rails. Apply current-limited 5 V through a Type-C test source. Probe J1 VBUS, U3 output at C10, U1 core at C12 and AVDD33 at C15. Expect 4.5-5.5 V at the board, 3.3 V ±5%, 0.95-1.10 V and 3.3 V ±10% respectively. Stop on overcurrent or abnormal heating.
2. Scope cold start and rapid reconnect. Check U1 datasheet table 25: VBUS rise <=20 ms, 3.3 V and core rise <=10 ms, rail separation <=5 ms, 25 MHz clock within 5 ms of 3.3 V, reset low >=120 ms. Verify flash boot, configured identity and serial number.
3. Disconnect before fitting a known-good low-power Gen3 x2 or x4 NVMe drive. Remove HW4. Check insertion, seat height and retention at all four lengths using sample cards or gauges. Check 3.3 V at J2, PERST# release and 100 MHz reference clock. Confirm no drive interference or card bow.
4. Use a rated 10 Gb/s data cable and a Gen 2 host advertising 5 V / 3 A. Verify **10000M** and UAS in `lsusb -t` or equivalent with both plug orientations. On expendable test media write and read back a checksummed file larger than the drive cache. Confirm activity indication, no resets or I/O errors, and stable rails under load. Log peak input current, inrush, ripple and temperatures over a sustained transfer, suspend/resume and reconnect. Check USB 2 fallback separately with adequate port power.
5. Return measurements, programming log, photos and inspection results before lot release. Ship without SSD, with HW1-HW4 installed at H4 in an ESD bag.
