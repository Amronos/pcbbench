# Four-port USB Gen 2 hub · P0

**Incomplete engineering draft. Do not fabricate, power or connect to a laptop.** Open [hub.kicad_pro](boards/hub/hub.kicad_pro) in KiCad. The root [schematic](boards/hub/hub.kicad_sch) includes [Power](boards/hub/Power.kicad_sch). The [six-layer PCB](boards/hub/hub.kicad_pcb) has a 108 × 68 mm outline, provisional top-side placement and a few local tracks. The design was drawn from component information without importing an existing board or development kit.

## Interfaces

| Jack | Intended use | Circuit in the draft |
|---|---|---|
| J1 | Laptop, USB-C data upstream and PD power source | U1 port 0, U17 TPS25751D |
| J2 | USB-C downstream 1 | U7 attach and direction, U8/U9 enable logic, U2 current limit |
| J3 | USB-A downstream 2 | U3 current limit |
| J4 | USB-A downstream 3 | U4 current limit |
| J5 | USB-C downstream 4 | U10 attach and direction, U11/U12 enable logic, U5 current limit |
| J6 | Charger input only | U16 HUSB238A-BB004, I²C address 0x42 |

I selected the [VIA Labs VL822-Q8](https://www.via-labs.com/product_show.php?id=99) for its three integrated reversible SuperSpeed paths. Each link targets 10 Gb/s. All four devices share one upstream link. The [VL822 data sheet](https://atta.szlcsc.com/upload/public/pdf/source/20211012/72F8E2F3332DECEEFCD9DCC038E3007C.pdf) gives the Q8 pin list on page 15. Its references to startup and mux appendices remain unresolved. Check active levels, lane selection, reset timing, crystal loading, flash capacity, revision-specific firmware and provisioning with VIA Labs. No verified firmware is included. U1 is embedded in the schematic. The separate Hub library is empty because this runtime lacked the library save command. Do not refresh U1 from it. The ArtInChip QFN footprint only approximates the package. Verify the land pattern, exposed pad 89 and ground connection before routing.

Each [TPS2065C](https://www.ti.com/product/TPS2065C) has a separate fault return and switched output. The design assumes 900 mA maximum load per port. For the C ports [TUSB321](https://www.ti.com/lit/ds/symlink/tusb321.pdf) advertises default current. The inverter converts active-low ID to attach. An AND gate requires both attach and hub permission. Check fault thresholds, inrush, discharge and hot-plug response. Connector choices are provisional. In particular, the USB-A library part is described as USB 3.0. Require documented Gen 2 performance and confirm C connector current and EPR voltage ratings. Add appropriate ESD, CC short and surge protection.

## Power design and missing functions

I chose externally powered operation. At full load the proposed input is 28 V × 5 A from an EPR charger and cable. A 100 W input cannot supply a 100 W laptop plus the dock. At an assumed 94% source converter efficiency and 90% port converter efficiency, the 100 W laptop and four 4.5 W loads consume about 126.4 W at the input. This leaves 13.6 W for hub logic, VCONN, remaining losses and margin. Verify at minimum input voltage and worst-case temperature.

* [HUSB238A](https://atta.szlcsc.com/upload/public/pdf/source/20250807/BD7DDAA8DFA1B07F0B3606C6A260D6C7.pdf) requires a controller to request 28 V at 5 A. The bootstrap supply, I²C controller, fault handling, reverse blocking, controlled input switch and connection from VBUS5 to SYS28V are missing. Verify VDD operation from VBUS during startup.
* [LM76005](https://www.ti.com/lit/ds/symlink/lm76005.pdf) targets 5.02 V. Two [TPS62823](https://www.ti.com/lit/ds/symlink/tps62823.pdf) stages derive 1.05 V and 3.3 V. Validate sequencing, loop response, switch currents, actual capacitance under bias and heat dissipation. The drawings give nominal values only. In particular, verify the 150 µF output capacitors and replace footprints as required.
* [TPS25751D](https://www.ti.com/lit/ds/symlink/tps25751.pdf) has safe-mode straps. A programmable high-current converter supplying PD_HV, supervisory control, I²C pullups and a tested PD configuration are missing. Never bridge SYS28V to PD_HV or laptop VBUS. Provide valid default 5 V operation, contract-dependent voltage transitions, cable current checks, data-role negotiation for a laptop host, detach discharge and loss-of-input shutdown. Only offer 20 V at 5 A with adequate negotiated input, thermal margin and a 5 A cable. U17 GPIO assignments are proposed functions.

## Verification and release

Run `bash review/check.sh` from this directory with KiCad CLI and Python 3. [The port checks](review/ports.py) verify the proposed pin-to-net mapping, including the 16 TX capacitors, flipped paths, downstream enables and fault returns. They do not simulate USB or validate routing. KiCad 10.99.0-bp.17.3 reported 6 errors and 17 warnings in [ERC](review/ERC.rpt), 418 missing connections, five silkscreen warnings and zero schematic parity issues in [DRC](review/DRC.rpt).

Finish the power architecture before final placement. Revisit the crystal return path and decoupling. Set the stackup with PCBWay, preserve continuous ground references, route 90 Ω differential channels with verified skew and loss budgets, and review plane current density, stitching, thermal vias and exposed-pad assembly. Qualify both orientations of each C connection, simultaneous traffic, overcurrent isolation, cable removal and PD transitions with a protocol analyzer and electronic loads before laptop testing.

[The manufacturing hold](fab/DO_NOT_FABRICATE.md) lists the missing turnkey files. No PCBWay procurement, assembly approval or hardware validation has occurred.
