# Bus-powered NVMe service adapter

Design a KiCad board for a technician who removes a single-sided 2280 M-key NVMe SSD from a laptop and images it through a USB-C cable. The technician installs the drive with power disconnected. The drive and cable are user supplied. Fit the PCB inside 115 × 38 mm, with the drive parallel to it, a real retention screw and standoff, clearance under the drive and an accessible USB-C receptacle on a short edge. Mark insertion direction and the power requirement on the board.

Use a USB mass-storage bridge with UASP, not a passive breakout, SATA converter or USB4 tunnel. Support USB 3.2 Gen 2×1 (10 Gb/s) in both plug orientations and USB 2.0 High Speed fallback on a suitably powered port. Provide PCIe Gen 3 lane 0 to the drive, a common 100 MHz reference clock and the required reset and sidebands. Route exactly one PCIe lane. The drive supports x1 training. The link rates are requirements, not a promise of 10 Gb/s disk throughput. Preserve pair polarity throughout.

Power only from a Type-C source advertising 3 A at 5 V. Detect the advertisement on either CC pin. On default or 1.5 A current, or loss of permission, keep the drive off and bridge inactive. Limit inrush, protect exposed lines against ESD and provide a visible drive-power indication. At 40 °C ambient in still air, budget a continuous 2.5 A drive load plus all bridge and support loads. Keep the socket within 3.135–3.465 V over 4.50–5.25 V at the receptacle and 0–2.5 A load. Include converter losses, copper and return drop, startup and thermal margins. Identify safe probe points for VBUS, drive power, reset and ground.

Use a fabricator's controlled-impedance stack. Target 90 Ω differential for USB, 85 Ω for PCIe data and 100 Ω for REFCLK, each within 10%. For each selected connector-to-IC path, including both Type-C orientations, limit P/N length mismatch to 0.25 mm for SuperSpeed, PCIe and REFCLK, 1 mm for D+/D-. Count routed centerlines including via travel and all copper sections through switches and series parts, excluding component internals. Use equal via counts, at most four per leg. On each leg keep at least 80% of planar length alongside its mate on the same layer with at most 0.5 mm edge gap. Show lengths, via counts, paired fractions, layer references and impedance calculations. Keep return paths continuous.

Deliver in this folder:

- Editable KiCad project, schematic, fully routed and filled PCB and all custom libraries. Include a dimensioned installed-drive view and retention hardware details.
- `fab/` with Gerbers, drills, stack and impedance notes, placement file, BOM with exact order codes and population options, and assembly instructions. Include the standoff and screw.
- `README.md` with the pin-to-pad path table, power and routing evidence, bridge and flash configuration, source links with page references, and a current-limited bring-up plan. Explain how to obtain and program any required firmware. Plan checks for both orientations, insufficient current, USB 2 fallback, PCIe training, sustained reads and temperatures. Distinguish predictions from observations.
- Versioned ERC, DRC and schematic parity reports. Resolve errors, opens and mismatches. Explain warnings without suppressing checks.

Choose parts and resolve ambiguities independently. Record assumptions. Do not order hardware, use paid services or claim tests on unbuilt hardware.
