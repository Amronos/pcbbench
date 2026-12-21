Design a self-powered hub in KiCad for two USB 3 cameras. Either the laptop or the bench supply may connect first. The supply may stay live while the laptop sleeps or disconnects. The board must have:

- A rectangular PCB within 95 × 65 mm and four M3 holes with 7 mm diameter clear seats on both faces.
- Two USB-C receptacles labeled HOST and PD IN on one edge. Put two horizontal USB-A SuperSpeed receptacles at least 23 mm center to center on the opposite edge.
- A dual-bus hub supporting USB 3.2 Gen 1×1 (5 Gb/s) and USB 2.0 High Speed in either HOST orientation. Both cameras must enumerate together and share bandwidth. Map each camera's USB 2 and SuperSpeed paths to the same logical port.
- Upstream data only on HOST. Detect VBUS and prevent phantom attachment, charging or backfeeding, including through sense and protection circuits.
- A power-only PD IN sink requesting a fixed 9 V, 3 A contract in either orientation. The charger offers this PDO. Show contract state visibly. Voltage alone cannot authorize power.
- Only negotiation and supervision active at initial 5 V, under any other contract, on hard reset or on contract loss. Keep hub and camera rails off in these states.
- Input and exposed signal protection. Give each camera a current-limited, reverse-blocking switch with hub-controlled enable and independent overcurrent feedback. A short on one output must not collapse the other.
- 4.75–5.25 V at each USB-A connector from zero to 900 mA per port simultaneously, with 8.55–9.45 V at PD IN under contract in 40 °C still air. Account for hub load, conversion, switches, supply and return drops, inrush and thermal limits.
- Labeled test points for PD VBUS, regulated 5 V, both switched outputs and ground.
- A controlled-impedance stack for 90 Ω differential USB ±10%. Preserve polarity. Limit P/N mismatch to 0.25 mm for SuperSpeed and 1 mm for USB 2. Match via counts, at most four per leg. Keep ≥80% of each leg's planar length alongside its mate on the same layer with ≤0.5 mm edge gap.

Choose everything else yourself.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them. Do not order hardware, use paid services or claim unperformed tests.

Put everything in this folder. Deliverables:

- The editable KiCad project, schematic, fully routed and filled PCB and custom libraries.
- A `fab/` folder with Gerbers, drills, stack and impedance instructions, placement data, orderable BOM with DNPs identified and assembly notes.
- A `README.md` with connector clearances, pin-to-pad maps, datasheet page references, PD and hub settings, programming steps and load calculations. Tabulate enable, discharge and fault recovery for both cable orders, host removal and PD loss.
- In the README, show impedance calculations, return planes, stitching, lengths, via counts and paired fractions for every active connector-to-hub path in both HOST orientations and on both outputs. Measure copper centerlines through all sections and vias, excluding component internals.
- A current-limited test plan with expected readings and negotiation traces, enumeration at both speeds, simultaneous loads and single-port faults.
- ERC, DRC and schematic parity reports with tool version. Resolve errors, opens and mismatches. Address warnings without disabling checks.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
