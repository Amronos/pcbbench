Design a bus-powered USB-C adapter in KiCad for imaging a laptop NVMe SSD. The technician supplies the cable and installs a single-sided 2280 M-key drive with power disconnected. The board must have:

- A PCB within 115 × 38 mm, with the drive parallel to it, clearance underneath, a retention screw and standoff, and an accessible USB-C receptacle on a short edge. Mark insertion direction and power requirements.
- A UASP mass-storage bridge supporting USB 3.2 Gen 2×1 (10 Gb/s) in either orientation and USB 2.0 High Speed fallback. These are link rates, not disk throughput.
- Exactly one PCIe Gen 3 lane (lane 0), a common 100 MHz reference clock, reset and required sidebands. The drive supports x1 training.
- Power only from a 5 V Type-C source advertising 3 A on either CC pin. Keep the drive off and bridge inactive at default current, 1.5 A or loss of permission.
- Inrush limiting, ESD protection on exposed lines, visible drive-power indication and safe probe points for VBUS, drive power, reset and ground.
- 3.135–3.465 V at the socket for 4.50–5.25 V at USB-C and 0–2.5 A continuous drive load in 40 °C still air. Include all other loads, conversion losses, supply and return drops, startup and thermal margins.
- A fabricator's controlled-impedance stack with continuous returns. Target differential impedances of 90 Ω for USB, 85 Ω for PCIe data and 100 Ω for REFCLK, each within ±10%.
- Correct polarity and P/N mismatch ≤0.25 mm for SuperSpeed, PCIe and REFCLK, ≤1 mm for USB 2. Match via counts, at most four per leg. Keep ≥80% of each leg's planar length alongside its mate on the same layer with ≤0.5 mm edge gap.

Choose everything else yourself.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them. Do not order hardware, use paid services or claim unperformed tests.

Put everything in this folder. Deliverables:

- The editable KiCad project, schematic, fully routed and filled PCB, custom libraries and a dimensioned installed-drive view with retention details.
- A `fab/` folder with Gerbers, drills, stack and impedance notes, placement data, BOM with exact order codes and population options, retention hardware list and assembly instructions.
- A `README.md` with pin-to-pad paths, power calculations, bridge and flash settings, firmware sourcing and programming steps, and sources with page references. Include a current-limited test plan for both orientations, insufficient current, USB 2 fallback, PCIe training, sustained reads and temperatures.
- In the README, show impedance calculations, reference planes, lengths, via counts and paired fractions for every connector-to-IC path, including both USB-C orientations. Measure copper centerlines through all sections and vias, excluding component internals.
- ERC, DRC and schematic parity reports with tool version. Resolve errors, opens and mismatches. Explain warnings without suppressing checks.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
