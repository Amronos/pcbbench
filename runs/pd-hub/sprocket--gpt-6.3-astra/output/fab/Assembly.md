# Horizon revision A | PCBWay engineering review

**Quotation and DFM only. Hold fabrication and assembly for written release.** Quote turnkey procurement, PCB, SMT and through-hole assembly of all 151 BOM references. No customer soldering or customer-supplied modules. Confirm sourcing and programming separately before accepting a production order.

## Fabrication

- `Horizon-A-CAM.zip` contains the same 14 X2 Gerbers, job file and separate plated and non-plated metric Excellon files as `gerber/`. Use one set only. Compare the CAM netlist to `Horizon.d356`. Electrically test every board.
- 110 × 74 mm rectangular outline, 1.60 mm nominal FR-4, high Tg, ENIG, green mask on both sides, white top legend. No bottom population. Layer order and proposed dielectrics are in `Stackup.csv`. Outer copper 35 µm finished, inner 18 µm. L2 and L7 are uninterrupted reference layers apart from clearance holes. L4 and L5 distribute power.
- Advanced process required. Minimum design rules 0.10 mm track/space, 0.20 mm via drill, 0.40 mm minimum via diameter. **IPC-4761 Type VII resin fill, planarize and copper cap all vias**, including 0.20 mm thermal holes on U1 pad 77. Do not fill connector holes or shell slots. Tenting alone is unacceptable. Confirm registration and finished annular rings.
- Target 90 Ω differential ±10% on USB data. Nominal outer geometry 0.1515 mm width, 0.15 mm edge gap, 0.095 mm to ground. Provide proposed production stack, actual laminate Dk/Df, field-solved geometries, coupons and TDR report. Hold for approval of any change. The routed board still needs signal review. A coupon cannot qualify its breakouts.

## Assembly and inspection

1. Use `BOM.csv`, `Placement.csv` and `Assembly-top.pdf`. Preserve leading zeros in MPNs. All parts mount on top. Placement units mm, upper-left board origin, +X right, +Y up (negative board Y), positive angles counterclockwise. Coordinates are KiCad footprint origins, not necessarily body centers. Check rotations and pick offsets against pad 1 and component drawings. Panelize with tooling rails and optical fiducials outside the finished outline.
2. Confirm J110/J120 shell and signal drilling against the actual GSB4111312HR drawing before cutting boards. Check J100 fit, USB-C shell retention, U1 ground paddle and U301 RPW land and stencil details. No substitutions without approval. J100, J200 and J201 face north. J110, J120, J210 and J230 face south.
3. Lead-free reflow top SMT including USB-C signal lands. Solder all connector shell anchors and through-hole parts, including J100 and both Standard-A jacks. Use selective solder if required. C111, C121, C214 and C234 have positive pad 1. Inspect polarity and pin 1, AOI exposed joints and X-ray all QFN paddles and hidden contacts. Leave TP300–304 accessible, unpopulated.
4. U2 requires approved SPI contents before fitting. Program U300 through TP300–304 after assembly with the approved SWD image. Neither image is supplied. Do not substitute blank devices for programmed parts on a functional order. Record firmware identifiers and verify readback.
5. Check for supply shorts before applying current-limited auxiliary power. No charger or laptop during initial inspection. Release for functional testing only after firmware and power-path review per the project README.
