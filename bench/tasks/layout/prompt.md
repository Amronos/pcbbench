Finish the layout of the supplied KiCad 10 board. Use only this workspace. Read `design.json` and the schematic for the circuit requirements.

- Edit only the PCB. Preserve the outline, board setup, footprints, pad assignments, values and locked placements.
- Keep every footprint on the top side and inside the board outline.
- Place all parts, route all connections and fill the zones.
- Run KiCad DRC with schematic parity checks. Resolve warnings as well as errors.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them.

Put everything in this folder. Deliverables:

- The completed PCB in the original file.
- A short summary in your final reply of your layout decisions, check results and any remaining risks.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
