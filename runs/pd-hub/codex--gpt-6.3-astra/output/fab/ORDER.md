# Rill A   |   PCBWay engineering review

**Hold for engineering. Quote only.** Do not start procurement, fabrication, programming or population. The SPI full-flash binary is missing. Confirm manufacturability and the release conditions below. This package has never been built.

## Fabrication request

- Single rigid PCB, 106.00 × 85.00 mm measured on the routed outline centerline. The Gerber job bounding box can include the 0.10 mm drawing stroke. Keep the edge under all six connectors straight. PCBWay may add breakaway panel rails, tooling and optical fiducials outside the finished outline. No tabs or burrs under connector mouths.
- Twelve layers, 1.60 mm nominal finished thickness, ENIG, high-Tg low-loss laminate, green LPI both faces, white top legend, lead-free processing. Request IPC Class 2 workmanship. See Stackup.csv for the proposed construction. Copper is nominally 35 µm finished outer and 18 µm inner. Quote advanced production and return the actual pressed build and impedance calculations before release.
- Use Gerber X2 from gerbers/. Copper order is F, In1 through In10 in numeric order, B. F.Paste is the stencil source. There are no bottom components or bottom paste. Use both metric Excellon files. Keep routed slots plated or unplated as indicated by the file.
- **All 548 T1 plated 0.15 mm vias require resin fill, planarization and copper caps on both faces, IPC-4761 Type VII.** Many are in SMD lands. Mask tenting alone is insufficient. Nominal land 0.30 mm. No blind or buried holes. Do not fill component holes or slots. Preserve all six NPTH alignment features. Confirm drill compensation, annular ring, aspect ratio and mask registration at 0.40 mm pitch.
- Minimum design clearance 0.10 mm. Smallest routed signal width 0.11 mm. Do not enlarge mask openings into the spaces between contacts without checking the result. Preserve isolated drain and ground islands at U9. Electrically test against review/Rill.d356 and compare final CAM with the supplied artwork.
- L2, L4, L9 and L11 are ground references. L5 carries CORE and PD_REG in separate regions. L6 carries V33. L7 carries SYS5. L8 distributes isolated VBUS outputs and EPR. L1, L3, L10 and L12 carry signals. Some inner signal area also spreads heat under U9.
- **Impedance review required.** Target 90 ohms differential ±10% for all U0 through U4 USB pairs. Use the layer mapping in review/Routes.csv. Trace width 0.11 mm, spacing varies, including uncoupled sections. Check both tightly coupled and separated sections at actual artwork gaps. Return field-solver results, proposed corrections and coupon plan. No unilateral trace edits. Include TDR coupons on each signal construction. Coupon results cannot qualify the assembled channel.

## Full turnkey assembly request

Quote sourcing, flash programming, SMT, through-hole insertion, soldering, cleaning as applicable, AOI, X-ray and first article inspection by PCBWay. No parts are consigned or reserved for the customer to fit. Check the 49 ordering codes and lead times, especially U1, U9, U11 and J4/J5. Report availability and proposed substitutions for engineering review.

- assembly/BOM.csv contains 175 fitted references. assembly/Centroid.csv includes the through-hole parts. Top view, origin at finished lower left, millimeters, +X right, +Y up, counterclockwise rotation from the corresponding local KiCad footprint. Connector J4/J5 coordinates are body centers offset 5.49 mm toward the mouth from their KiCad anchors. Use drill locations for insertion. Verify tape rotations against assembly/Assembly.pdf. The drawing provides all references and pin marks, supplementing the functional silkscreen.
- Fit C41/C44 with positive to the west. The two all-through-hole A jacks open south. All C jacks have plated shell joints. J1/J2/J3 also have a second row of through-hole contacts. Solder **all** joints. Selective solder or controlled manual solder at PCBWay is acceptable for through-hole work. Do not bridge or omit contacts under the C shells.
- Inspect paste coverage on U1–U4, U9 and U11. Check merged stepped lands on U12/U13 and narrow fingers on U9 in stencil review. X-ray for bridges, opens, voids and connector shadowing. No solder wicking into vias. Inspect shell grounding and tongue stand-off.
- Preprogram and read back U10 under the conditions in assembly/PD-policy.md. Record the image hash and lot. The policy document cannot be flashed. Do not ship a blank-flash build as a functioning unit.

## Release conditions

First, close the missing image, sourcing, power protection, layout and impedance reviews. Obtain written engineering release for prototype production. Then qualify the first articles to review/Acceptance.md before repeat production. There is no production approval in this folder.
