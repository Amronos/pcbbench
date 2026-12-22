U4 (TLV75801PDRVR) is unavailable for the next Aster2350 build. Replace it in the supplied KiCad schematic and routed PCB with an orderable LDO in a different SMD package. Keep the `+1V1` core supply working as before.

- Keep reference U4. Only R8, R9, C18 and C19 may also change or be removed. Use only the `+3V3`, `+1V1`, `GND` and `CORE_FB` nets.
- Keep new parts and copper on the front side inside x=132–142, y=139–145 mm. On `processor.kicad_sch`, edit only around U4 (x=110–165, y=60–105 mm) and the passive row (x=60–210, y=194–210 mm).
- Add the new part as `Aster:CoreLDO` in the local symbol library, with its footprint in `libraries/Aster.pretty/`.
- Leave everything else byte-for-byte unchanged.

Choose everything else yourself.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them.

Put everything in this folder. Deliverables:

- The revised KiCad project: schematic, PCB and local libraries.
- A BOM delta with exact manufacturer part numbers.
- A `README.md` describing the board, your key design decisions, and anything a reviewer should know.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
