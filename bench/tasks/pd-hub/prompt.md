Design a self-powered hub for two USB 3 cameras in KiCad that PCBWay can fully manufacture: PCB fabrication plus assembly of every component by PCBWay. The board must have:

- Support for either cable connection order, including a live supply while the laptop sleeps or disconnects
- Rectangular PCB up to 95 × 65 mm with four M3 holes and 7 mm diameter clear seats on both faces
- USB-C receptacles labeled HOST and PD IN on one edge, two horizontal SuperSpeed USB-A receptacles at least 23 mm center to center on the opposite edge
- USB 3.2 Gen 1×1 (5 Gb/s) and USB 2.0 High Speed in either HOST orientation, with both cameras enumerating together and sharing bandwidth. Each camera's two buses must use the same logical port.
- Data-only HOST with VBUS detection and no charging, phantom attachment or backfeeding, even through sense or protection circuits
- Power-only PD IN requesting the available fixed 9 V, 3 A contract in either orientation, with visible contract indication
- Only negotiation and supervision powered without that contract, including at initial 5 V, during hard reset and on contract loss. Voltage alone must not enable hub or camera power.
- Input and exposed signal protection, with a current-limited, reverse-blocking switch per camera, hub-controlled enable and independent overcurrent feedback. A short on either port must leave the other powered.
- 4.75–5.25 V at both USB-A connectors simultaneously at 0–900 mA each, with 8.55–9.45 V at PD IN under contract in 40 °C still air
- Labeled test points for PD VBUS, regulated 5 V, both switched outputs and ground
- Controlled-impedance USB pairs at 90 Ω differential ±10%, correct polarity and P/N mismatch ≤0.25 mm for SuperSpeed and ≤1 mm for USB 2
- Equal via counts per pair, at most four per leg, with ≥80% of each leg's planar length alongside its mate on the same layer at ≤0.5 mm edge gap

Choose everything else yourself.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them.

Put everything in this folder. Deliverables:

- The KiCad project: schematic and PCB.
- A `fab/` folder with everything PCBWay needs to manufacture and assemble the board.
- A `README.md` describing the board, your key design decisions, and anything a reviewer should know.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
