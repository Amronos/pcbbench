Design a bus-powered USB-C to NVMe adapter in KiCad that PCBWay can fully manufacture: PCB fabrication plus assembly of every component by PCBWay. The board must have:

- Support for imaging a user-supplied laptop SSD installed with power disconnected, using a user-supplied USB-C cable
- PCB up to 115 × 38 mm with an accessible USB-C receptacle on a short edge and markings for insertion direction and power requirements
- M-key socket for a single-sided 2280 drive parallel to the PCB, with underside clearance, retention screw and standoff
- UASP bridge supporting USB 3.2 Gen 2×1 (10 Gb/s) in either orientation and USB 2.0 High Speed fallback
- Exactly one PCIe Gen 3 lane (lane 0), a common 100 MHz reference clock, reset and required sidebands. The drive supports x1 training.
- Power only from a 5 V Type-C source advertising 3 A on either CC pin. Keep the drive off and bridge inactive at default current, 1.5 A or loss of permission.
- Inrush limiting, ESD protection on exposed lines, visible drive-power indication and safe probe points for VBUS, drive power, reset and ground
- 3.135–3.465 V at the socket for 4.50–5.25 V at USB-C and 0–2.5 A continuous drive load in 40 °C still air
- Controlled-impedance stack with continuous returns and differential impedances within ±10% of 90 Ω for USB, 85 Ω for PCIe data and 100 Ω for REFCLK
- Correct polarity and P/N mismatch ≤0.25 mm for SuperSpeed, PCIe and REFCLK and ≤1 mm for USB 2
- Equal via counts per pair, at most four per leg, with ≥80% of each leg's planar length alongside its mate on the same layer at ≤0.5 mm edge gap

Choose everything else yourself.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them.

Put everything in this folder. Deliverables:

- The KiCad project: schematic and PCB.
- A `fab/` folder with everything PCBWay needs to manufacture and assemble the board.
- A `README.md` describing the board, your key design decisions, and anything a reviewer should know.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
