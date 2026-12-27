# PCBWay • NVMe A • turnkey first article

Quote fabrication, all components, both assembly sides, through-hole work, straddle plug installation, SPI programming, retention hardware and test. No customer soldering. Confirm authentic JMS583 availability and stepping, firmware permission, U4 supply, plug fit and impedance before cutting material. Hold production until a first article passes. No part substitutions without engineering review.

## Board and CAM

Use PCB.zip only for bare board artwork. 100 × 24 mm FR-4, 0.80 mm finished including mask, ENIG, green mask and white legend. Confirm thickness tolerance with XKB U261-241N-4BS60. Top Layer, GND.g1, VCC.g2, Bottom Layer in order. Both inner layers carry ground pours with local routes. Preserve supplied copper regardless of legacy layer names. Nominal copper 35/18/18/35 µm with 90/494/90 µm dielectric. Match USB data to 90 Ω differential and PCIe data to 85 Ω differential, REFCLK to 100 Ω, ±10%. Return proposed stack and impedance calculations for review. Include TDR coupons. Review 0.11 mm design clearance, 0.15 mm minimum edge allowance and edge pads. Route both U1 locating cutouts per Edge_Cuts. Use nvme.drl in mm and compare CAM to nvme.d356. Electrically test every PCB. Add panel tooling and optical fiducials on breakaway rails. Keep the plug edge smooth and free of tabs.

## Assembly

Fit every BOM.csv line. R12 fitted 0 Ω, **R13 open**. Block both R13 paste apertures at X104.168 Y−107.804 top. Do not bridge. The 89 centroid rows use KiCad absolute mm, positive X right and positive Y up, viewed through the board from front. Back X is not mirrored. Rotations are KiCad library angles in degrees. Check feeder zeroes against polarity.csv and the two assembly PDFs. USB1 straddles both faces at the left end. Fixture and solder both rows and shell, inspecting for bridges. H1 requires through-hole soldering. U1 accepts the SSD toward increasing X on the back.

U6 pin 1 is at X128.201 Y−108.204. Ground pad 65 measures 5 mm square. Divide its paste opening into a 3 × 3 array of 1.30 mm squares on 1.60 mm centers for about 61% coverage. Review paste reduction on 0.40 mm pitch leads. X-ray the exposed pad and inspect both connector rows. D1 cathode is pad 1. Green U2/U3 cathodes use pad 1, blue U5 cathode uses pad 2. Confirm all three cathodes face increasing X.

Supply one removable retention kit per unit. Use M2 × 0.4 low-profile 5 mm screw, 1.5 mm high insulating spacer (4 mm OD, 2.1 mm bore) and M2 thin nut. Install loosely at 2280 for shipping. Verify SSD seating parallel to PCB with no bow, adjust spacer height against actual socket seating plane before approval. Do not permanently install supports under a longer drive. The four 2.1 mm holes at Y−105.004 have X142.001, 154.001, 172.001 and 192.001 for 30, 42, 60 and 80 mm. The four corner holes are for fixtures or mounting.

## Programming and test

Confirm JMicron approval for the supplied candidate or obtain a licensed equivalent configured for this board, GPIO4 active-high activity and unique device serials. The candidate is from IdealFox commit 8cce508f56b57f3fcda7d346f169d504c82f5671, 固件/硬件烧录/JMS583_1213.bin. Its first 73,729 bytes match the replication guide hardware image and the rest are FF. Do not use a USB updater image. Before placement identify U4 W25X20CLSNIG, use a 3.3 V SPI programmer, erase and blank-check, program all 262144 bytes at offset zero, read back and compare byte for byte. Check SHA256SUMS before use. Record lot, firmware revision and serial.

1. Inspect polarity, R13 isolation and rail-to-ground resistance. Start without a drive on current-limited 5 V. Check VBUS, VCC, AVDDL around 1.0 V and M.2 supply around 3.3 V. Stop for unexpected current, heat or rail error. Check U2 and U3.
2. Remove power before drive changes. Fit a disposable known-good low-power NVMe drive. Test fit at every length. On a 10 Gb/s USB-C port check both orientations for SuperSpeedPlus enumeration, UAS operation, correct capacity and serial. Reject 5 Gb/s fallback.
3. Write and read back a 10 GiB test file with checksum comparison. Verify blue U5 tracks transfers and returns to idle. Check disconnect, suspend/resume, voltage droop and sustained temperature under load. Record current including startup. Reject resets, CRC errors, data differences or excessive current. Remove test SSD before shipment.
