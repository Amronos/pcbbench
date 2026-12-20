# Aster2350 core supply change

U4 (TLV75801PDRVR) is unavailable for the next build. Replace it with a different orderable LDO in a different surface-mount package. Revise the supplied KiCad schematic and routed PCB in place. Keep the existing external RP2350 core supply architecture and firmware behavior.

Supply `+1V1` at 1.10 V nominal, within ±3% across a `+3V3` input of 3.2–3.4 V and 0–200 mA continuous load at 40 °C ambient. Select a regulator rated for at least 500 mA. Start automatically with `+3V3`. Check the worst-case junction temperature at 200 mA and show why the effective input and output capacitances meet the stability requirements.

## Edit limits

- Keep the project names, 80 × 65 mm outline, four-layer stack, rules, keepouts, zone definitions, markings and all connectors, holes and test points unchanged. Preserve every other circuit, including the charger, U7, reset and the RP2350's internal regulator connections.
- Keep U4. Only R8, R9, C18 and C19 may also change or be removed. Use only `+3V3`, `+1V1`, `GND` and optional `CORE_FB`, apart from U4 no-connects. Use front-side SMD parts. Keep their origins, pads and new copper inside x=132–142, y=139–145 mm in KiCad board coordinates. Only edit straight tracks and vias on these nets wholly inside this window. Preserve crossing tracks. Refill zones.
- On `processor.kicad_sch`, limit wires, labels, junctions and no-connects to the U4 area (x=110–165, y=60–105 mm) and its passive row (x=60–210, y=194–210 mm). Use `Aster:CoreLDO` for the new symbol. Append it to the local library and add its footprint under `libraries/Aster.pretty/`. Keep existing library entries intact. You may remove the unused U4 symbol from the sheet cache.
- Preserve all unrelated objects, UUIDs and file formats. Leave the other sheets, project settings and library tables byte-for-byte unchanged. Do not waive checks or regenerate the board.

Return the editable project, a BOM delta with exact manufacturer part numbers, a short engineering note with datasheet links, pin mapping, calculations and a current-limited first-power test plan, and ERC, DRC and schematic parity reports. Identify any inherited issues separately. Do not order parts or boards.
