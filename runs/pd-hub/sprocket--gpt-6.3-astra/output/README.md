# Horizon A | Four-port USB hub

**Engineering prototype. Do not release for production or connect to a laptop yet.** The KiCad 11 schematic and eight-layer PCB are routed. The files in [fab](fab/) are for PCBWay engineering review and quotation. They do not include the two required programming images. The 10 Gb/s channels and 100 W charging path have not been qualified.

Open [Horizon.kicad_pro](Horizon.kicad_pro) with the project library tables and `lib/` alongside it. The native schematic and PCB are the design source. [Schematic PDF](docs/Schematic.pdf) · [Assembly drawing](fab/Assembly-top.pdf) · [PCBWay instructions](fab/Assembly.md). The [3D preview](docs/Board.png) lacks some component models, including the USB-A and auxiliary connectors. Use the drawing and BOM for population.

## Connections and power

| Port, viewed from above | Purpose |
|---|---|
| Top left, J100 | Required regulated 5 V, 8 A auxiliary supply. Pins 1 and 2 positive, 3 and 4 ground. Use an externally protected supply, never a PC 12 V harness. |
| Top center, J200 | USB-C laptop data uplink and negotiated power output |
| Top right, J201 | USB-C PD charger input only, fixed SPR profiles up to 20 V, 5 A |
| Bottom, J110 and J120 | Standard-A downstream ports 1 and 2 |
| Bottom, J210 and J230 | Type-C downstream ports 3 and 4, default USB current, no PD output |

The [VL822-Q7 core](docs/core.md) provides four Gen 2 PHYs sharing one 10 Gb/s uplink. Independent [TPS2553 switches](docs/typea.md) give each port a nominal 1.09 A limit and its own enable and fault lines. Budget 900 mA per configured SuperSpeed device. The [Type-C controllers](docs/typec.md) also gate downstream power on attachment. The host mux depends on orientation from U300.

The auxiliary input keeps peripheral loads off the charging path. J100 supplies the hub even when no charger is present. J201 alone cannot run it. The [PD controller](docs/pd.md) must negotiate both ports, verify 5 A cables, establish the laptop's data-host role and control the normally off pass switch. A 100 W input contract does not guarantee 100 W at the laptop. At 5 A the switch alone can dissipate about 0.7 W. There is no boost converter to recover that voltage drop.

## Release blockers

1. Obtain the revision-specific VIA image for U2 and develop and verify the CYPD4236 dock policy for U300. [PD requirements and pin map](docs/pd.md) are a specification, not firmware. Blank parts do not constitute a working hub. LCSC showed no stock for U1, U300 and U301 at lookup. PCBWay has not confirmed procurement.
2. Verify the provisional USB-A footprint against an Amphenol mechanical drawing or a sample. Have PCBWay review the fine-pitch lands, via fill and controlled-impedance stack before ordering. The design uses no ready-made boards.
3. Retune the USB routes before claiming Gen 2 operation. The [geometry review](docs/signals.json) flags 24 of 32 pair sections below 80% coupling. H_RX has 4.24 mm planar length difference and D4_TX1 has 3.03 mm. Compare full electrical paths including layer changes, AC capacitors and muxes. [Return-path review](docs/returns.json) found one host USB 2 via 2.09 mm from ground. These are geometry checks, not eye tests. Review ESD and CC short protection before external use.
4. Bring up on a protected bench. Verify 3.3 V, 1.05 V, reset, clock and safe default outputs. Use a PD analyzer and electronic load before any computer. Test detach, reverse current, faults and thermal rise at each power step. Verify each overcurrent channel independently, then simultaneous port loads, both cable orientations, USB 2 fallback and Gen 2 compliance.

## Checks and exports

[KiCad ERC](docs/ERC.txt) and [DRC with schematic parity](docs/DRC.txt) reported zero violations and zero unconnected items. The project uses passive electrical pin types for the custom symbols, so ERC does not validate pin direction or power sequencing. A separate copper check found no shorts or unprotected paste vias with filled and capped vias specified. These checks do not establish electrical performance.

`kicad-python design/export.py` regenerates the CAM package and checks the BOM against the placement list. The current set contains 151 populated references in 42 order lines. Five bare programming pads require no assembly.
