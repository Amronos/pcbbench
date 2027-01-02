# Can the factory build the intended circuit?

The [shared checks](common.ts) award 25 points. The separate [EMC checks](emc.ts) add five. Each manufacturing check asks whether one release condition holds. One missing part can stop an order even on a 200-part board. Adding more correct lines cannot dilute the problem. Repeating the same error across a via array costs no more than the first instance.

## Circuit and fabrication, 14 points

- **5 for isolation.** A bridge can damage every unit. KiCad can describe one contact as a short, a crossing or zero clearance. Score these together with inadequate copper spacing. A named supply shorted to ground is catastrophic. A sense line such as `VBUS_SENSE` does not establish that hazard. Other contacts and clearance violations require a major hold.
- **5 for continuity.** An open can defeat a circuit just as completely as a bridge. Unconnected items require a major hold. The count alone cannot identify which function is lost.
- **4 for process rules.** Check outline, conductor width, drill size and spacing, annular ring and edge clearance. An invalid outline is fundamental because it leaves no valid board profile. Other process violations require major review. The [inspection rules](drc.ts) retain stricter project limits, so a violation alone does not prove the factory cannot make the board.

## Factory handoff, 8 points

- **3 for fabrication files and instructions.** Wrong production artwork or drill data can spoil a batch even if the source is correct. Hold the order for a mismatch or a required process correction. The [comparison](fab-match.ts) checks rendered layers within tolerance, not electrical equivalence. Legend differences do not change this score.
- **3 for the BOM.** Missing fitted parts, inconsistent references, wrong quantities and invalid ordering codes all require a purchasing correction. Use the [original line review](sourcing.ts), not the corrected quote. A distributor's lifecycle flag alone does not establish that a part is unavailable.
- **2 for placement.** The factory needs the right parts on the right side at the right coordinates. The [comparison](measure.ts) fits the origin and axes before flagging errors over 0.5 mm. Rotation zero depends on the machine library. An angle difference alone does not prove reversed assembly. Placement data can usually be regenerated without a board change.

## Source consistency, 3 points

Schematic parity earns **2** because a discrepancy makes the intended revision unclear. Clean ERC and the [package pin checks](datasheets.md) together earn **1**. A pin rule violation need not disable the product. The task checks handle confirmed losses of function. Missing comparisons earn zero without imposing a cap. Confirmed missing factory files fail their checks.

## Cross-check against the 18 submissions

The Codex hub's [board](../runs/pd-hub/codex--gpt-6.3-astra/output/Rill.kicad_pcb) has 548 vias. Subtracting the drill radii from each center distance reproduces all 64 gaps below 0.28 mm, including 56 at 0.25 mm. That is one process hold. The unfinished Backplane hub has 418 opens, six ERC errors and no order comparison. It earns 11 of 25.

The Backplane Opus hub's [J7](../runs/pd-hub/backplane--opus-5.6/output/README.md) is a Tag-Connect pad pattern. The Backplane Opus SSD adapter's FID1 through FID6 are copper fiducials. Neither requires fitted components. The footprint identity, not the reference prefix, determines the exemption. The Sprocket Astra hub and Backplane Astra SSD adapter still need BOM corrections. Each earns 22 of 25. The Sprocket Opus hub loses one point for two missing DIR pull-ups. The other 13 submissions pass these checks.
