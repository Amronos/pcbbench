# PCBWay order and assembly notes: RP2350B Dev, rev A

## Upload
| Field | File |
|---|---|
| PCB Gerbers | `rp2350-devboard-gerbers.zip` |
| BOM | `assembly/rp2350-devboard-BOM-PCBWay.csv` |
| Centroid | `assembly/rp2350-devboard-centroid.csv` (mm, same origin as the Gerbers; includes the two through-hole headers) |
| Assembly drawings | `assembly/rp2350-devboard-assembly-top.pdf`, `...-bottom.pdf` (3x scale) |

## PCB options
| Option | Value |
|---|---|
| Size / layers | 33 x 83 mm, single piece, 4 layers |
| Thickness / material | 1.6 mm FR-4 (TG150 or better) |
| Copper | 1 oz outer, 1 oz inner |
| Layer order | F.Cu (.gtl), In1 GND (.g1), In2 power (.g2), B.Cu (.gbl) |
| Finish | ENIG (needed for the 0.4 mm pitch QFN) |
| Mask / silk | Green / white, both sides |
| Min track / space | 0.127 / 0.127 mm (5/5 mil) |
| Min hole / via | 0.2 mm / 0.5 mm, all through vias, tented |
| Impedance control | Not required |
| Castellated holes, via-in-pad filling, gold fingers | None |

Please panelise as needed for assembly. The board has no tooling holes or rails of its own.

## Assembly
Turnkey, all 91 parts on 40 BOM lines. Nothing is left unpopulated.
SMD parts are on the TOP side only. J6 and J7 are the only through-hole headers.

1. **J6, J7:** plastic body on the BOTTOM, pins pointing down, soldered from the top. Keep them parallel, 25.4 mm apart (a spare header strip or breadboard works as a jig).
2. **L1 is polarised.** Its dot goes to the silkscreen dot, on the side away from C13. Please do not substitute this part.
3. **U6 (Raspberry Pi RM2 radio):** the antenna end sits flush with the bottom board edge and pin 1 is at the silkscreen triangle. Keep panel rails and metal away from that edge if possible.
4. **J1:** the shell has plated slots; the shell tabs need solder.
5. **D1, D2, D3, D4, U1-U5, U7, Q1, Y1:** pin 1 / cathode per assembly drawing. D1 (WS2812B-2020) is moisture sensitive: bake if the bag was open.
6. Please X-ray U1, U4 and U6 joints.

## Sourcing (checked 2026-12-27)
- **U6 `RMC20452T`:** in stock at LCSC (C49451547, 686 pcs). Not found at DigiKey or Mouser.
- **J2 `S2B-PH-SM4-TB(LF)(SN)`:** out of stock at LCSC. In stock at Mouser (1248 pcs), active at DigiKey.
- **D2 `LTST-C190KGKT`:** only 60 at LCSC. Any 0603 green LED with the same pad polarity is acceptable.
- Yageo/Samsung/Murata 0402 and 0603 passives may be replaced with the same value, size, tolerance and an equal or better voltage and dielectric rating, except C11/C12, which must stay 0402.
- Please ask before substituting anything else.
