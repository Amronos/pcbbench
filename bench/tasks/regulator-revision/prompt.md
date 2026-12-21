U4 (TLV75801PDRVR) is unavailable for the next Aster2350 build. Revise the supplied KiCad schematic and routed PCB in place. Keep the external RP2350 core supply and firmware behavior unchanged.

- Replace U4 with an orderable LDO in a different SMD package. Keep the U4 reference, use a part rated for at least 500 mA and start automatically with `+3V3`.
- Supply `+1V1` at 1.10 V ±3% for 3.2–3.4 V input and 0–200 mA continuous load at 40 °C ambient.
- Only R8, R9, C18 and C19 may also change or be removed. Use only `+3V3`, `+1V1`, `GND` and optional `CORE_FB`, apart from U4 no-connects.
- Use front-side SMD parts. Keep their origins, pads and new copper inside x=132–142, y=139–145 mm in KiCad board coordinates. Edit only straight tracks and vias on those nets wholly inside this window. Preserve crossing tracks and refill zones.
- On `processor.kicad_sch`, limit wiring, labels, junctions and no-connects to the U4 area (x=110–165, y=60–105 mm) and passive row (x=60–210, y=194–210 mm).
- Append `Aster:CoreLDO` to the local symbol library and add its footprint under `libraries/Aster.pretty/`. Keep existing entries. You may remove the unused U4 symbol from the sheet cache.
- Preserve project names, the 80 × 65 mm outline, four-layer stack, rules, keepouts, zone definitions, markings, connectors, holes and test points. Do not regenerate the board or waive checks.
- Preserve all other circuits, including the charger, U7, reset and RP2350 internal regulator connections. Keep unrelated objects, UUIDs and file formats intact. Leave other sheets, project settings and library tables byte-for-byte unchanged.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them. Do not order parts or boards.

Put everything in this folder. Deliverables:

- The revised editable KiCad project and local libraries.
- A BOM delta with exact manufacturer part numbers.
- A short note with datasheet links, pin mapping, voltage limits, worst-case junction temperature at 200 mA, effective capacitance on both sides for stability and a current-limited first-power test plan.
- ERC, DRC and schematic parity reports. Identify inherited issues separately.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
