# USB-C to NVMe SSD adapter

A bus-powered adapter that turns an M.2 NVMe SSD into a USB 3.2 Gen 2 (10 Gb/s) drive. It is laid out for turnkey manufacture at PCBWay: board, every component, and the SSD mounting hardware.

**Status: rev A, never built.** ERC and DRC report no errors, and the Gerbers match the schematic netlist. Nothing has been powered up or measured, and signal integrity has not been simulated. Build a few prototypes before a larger run.

![Top](docs/board_top.png)
![Bottom](docs/board_bottom.png)

The M.2 socket J2 and the regulator U2 have no 3D model, so they are missing from the renders and the STEP file.

## Read this before ordering

1. **The bridge chip needs special sourcing.** The ASMedia ASM2362 (U1) was out of stock at [LCSC/JLCPCB](https://jlcpcb.com/partdetail/ASMediaTech-ASM2362/C5121260) and not listed at Mouser or DigiKey in December 2026. PCBWay must get it from an ASMedia agent or a broker. Settle this quote first, because no other chip fits the board.
2. **The board needs bridge firmware.** The flash (U4) arrives blank. I expect the chip to appear over USB in ROM mode, so that ASMedia's Windows tool can write firmware to it, but I could not confirm that. Get the firmware and tool from your ASM2362 supplier and ask whether they support the GD25Q16E flash. If USB loading fails, program U4 with a SOIC-8 clip before first use. No firmware is included here.
3. **Use a 15 W (5 V, 3 A) USB-C port.** Fast SSDs can draw most of that. A 900 mA port may brown out under load. The board does not limit SSD current.

## Specification

| Item | Value |
|---|---|
| USB | USB-C receptacle, USB 3.2 Gen 2 x1 (10 Gb/s), both plug orientations, USB 2.0 fallback |
| SSD | M.2 key M, NVMe only (no SATA), PCIe 3.0 x2, lengths 2230, 2242, 2260, 2280 |
| Bridge | ASMedia ASM2362 |
| Power | From USB 5 V. 3.3 V at up to 4 A (converter rating), 1.05 V at up to 2 A, 2.5 V from inside U1 |
| Indicator | Green LED D6 next to the USB connector, drive activity |
| Board | 30 x 125 mm, 4 layers, 1.6 mm, ENIG, parts on both sides |
| Parts | 79 placed (60 top, 19 bottom), 2 not fitted |

## Files

| Path | Contents |
|---|---|
| `boards/usbc-nvme/` | The KiCad project (the master copy) |
| `kicad10/` | The same project for KiCad 10.0 |
| `fab/` | Everything PCBWay needs. Start with `PCBWay_notes.txt` |
| `scripts/` | Rebuild `fab/` and `kicad10/` from the project |

The master was saved by a KiCad 10.99 development build, which KiCad 10.0 cannot open. Use `kicad10/` with a release version. Both have the same netlist and check results. After changing the master, run both scripts.

## Ordering at PCBWay

1. Upload `fab/usbc-nvme_revA_gerbers.zip`. Choose 4 layers, 1.6 mm, 1 oz, ENIG, green mask, white legend, 0.2 mm minimum hole and impedance control.
2. Choose turnkey assembly, both sides. Upload the BOM, the centroid file and the assembly drawings.
3. Attach `fab/PCBWay_notes.txt`. It holds the stackup, impedance, inspection, polarity, panel and test instructions.
4. Approve PCBWay's stackup and impedance values, their U1 source and their check of part rotations before production.

## Fitting an SSD

Unplug USB first. The screws and spacer are BOM items packed with the board.

- **2280:** push the SSD into J2, press it down onto the 2.5 mm post H4, and fit the M2 x 3 screw.
- **2230, 2242, 2260:** put the 2.0 mm spacer on the nut for that length, and use the M2 x 5 screw.

The three inner nuts are only 0.5 mm high so that they clear the chips on the underside of double-sided 2280 drives.

## Design decisions

| Decision | Reason |
|---|---|
| ASM2362 bridge | One chip does 10 Gb/s USB, USB-C lane switching, CC detection and PCIe 3.0 x2. There is a manufacturer reference circuit to follow. JMicron JMS583 and Realtek RTL9210B were also not in stock at the distributors checked |
| TPS62135 for 3.3 V | 4 A converter that can hold its output with 5 V sagging, as happens on long cables |
| TLV62569 for 1.05 V | Starts only after 3.3 V is good, giving the order VBUS, 3.3 V, 1.05 V |
| About 10 uF on VBUS | USB limits the capacitance a device may show when plugged in |
| 85 ohm pairs | ASMedia asks for 80 ohm and the USB cable is 90 ohm. 85 ohm also matches PCIe, and stays within tolerance of both |
| 220 nF series capacitors on bridge transmit pairs only | The host and the SSD have their own on the other direction |
| ESD protection on every USB data and CC line | TPD4E02B04 (0.25 pF) on data, a 5 V TVS on VBUS |
| LED driven by U1 GPIO0 | This is the LED pin in ASMedia's circuit. Blinking depends on the firmware |
| 0402 capacitors and D3 on the bottom | Shortest path to the U1 pins. All taller parts are on top |
| 4 layers with a full ground plane on layer 2 | Every high-speed pair on top runs over unbroken ground |

If the LED does not follow activity with your firmware, move R16 to position R17 (GPIO3) or R18 (the SSD's own LED pin). Fit only one of the three.

## Layout facts for review

- Superspeed and PCIe data pairs: 0.20 mm track, 0.15 mm gap, matched within 0.1 mm inside each pair. The PCIe clock pair is matched within 0.5 mm.
- USB RX1, USB TX2 (connector side), PCIe TX0, the PCIe clock and USB 2.0 change layers. Most of their superspeed and PCIe vias have a ground via within 1.3 mm. The worst is a USB_TX2_C_N via at 2.1 mm, because there is no room for one closer.
- The USB 2.0 pair is 15.1 and 19.1 mm long. The 4 mm difference is about 25 ps, which is small at 480 Mb/s.
- Bottom-side pairs use layer 3 as their reference, which is ground in the high-speed area.
- 5 V, 3.3 V and 1.05 V use copper areas and several parallel vias.
- 0.2 mm vias sit in the ground pad under U1. They are open on top and covered on the bottom.
- References U3, C5 and R9 did not fit on the silkscreen. They are on the assembly drawing.

## Check results

| Check | Result |
|---|---|
| ERC | 0 errors, 0 warnings |
| DRC with schematic comparison | 0 errors, 0 unconnected, 47 warnings |
| Gerber against schematic netlist | 0 shorts, 0 opens, 0 missing pads |
| BOM against placement file | All 79 parts in both |

46 of the warnings say that a footprint differs from the library. They occur almost only on rotated or bottom-side parts, which fits a text-angle change made when this KiCad build saves. Pad positions were compared with the library shapes and match. The last warning is a silkscreen mark of U2 that touches a pad of C3. It is removed in the Gerbers.

## Known limits

- No over-current protection beyond the USB port and the converter.
- The footprints for U2 and J2 were drawn for this project from the manufacturers' drawings. Have PCBWay check them against real parts.
- The SSD has no heatsink. Long writes may make it slow down.
- No case, and no EMC or USB compliance testing.

## First power-up

1. Check that TP5 (VBUS), TP6 (3.3 V), TP7 (2.5 V) and TP8 (1.05 V) are not shorted to TP9 (GND).
2. Without an SSD, apply 5 V through USB-C with a 0.5 A limit. Measure 3.3 V, 1.05 V and 2.5 V.
3. Connect to a PC and look for a USB device with vendor ID 174C.
4. Load the firmware, unplug, fit an SSD and test. Try both plug orientations, because each uses different pairs.
5. TP1 to TP4 give the serial port, HDDPC and reset for debugging.

## Sources

- ASMedia ASM2362: [datasheet listing](https://pt.scribd.com/document/766392425/ASM2362-Data-Sheet-R1-1), [reference circuit listing](https://de.scribd.com/document/766392394/ASM2362-TYPE-C-M2-R03), [an open ASM2362 NVMe design](https://oshwhub.com/wujay/asm2362-nvme), [community notes on the chip](https://github.com/cyrozap/usb-to-pcie-re)
- Power: [TPS62135](https://www.ti.com/lit/ds/symlink/tps62135.pdf), [TLV62569](https://www.ti.com/lit/ds/symlink/tlv62569.pdf)
- Protection: [TPD4E02B04](https://www.ti.com/lit/ds/symlink/tpd4e02b04.pdf)
- Connectors: [USB-C 12401610E4#2A](https://cdn.amphenol-cs.com/media/wysiwyg/files/drawing/12401610e4x2a.pdf), [M.2 MDT420M02001](https://cdn.amphenol-cs.com/media/wysiwyg/files/drawing/mdt420m02001.pdf), [M2 spacer 9774005243R](https://www.we-online.com/components/products/datasheet/9774005243R.pdf)
- Flash: [GD25Q16E](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/files/20220714/DS-00473-GD25Q16E-Rev1.2.pdf)
- PCBWay: [capabilities](https://www.pcbway.com/capabilities.html), [layer stackups](https://www.pcbway.com/multi-layer-laminated-structure.html)
