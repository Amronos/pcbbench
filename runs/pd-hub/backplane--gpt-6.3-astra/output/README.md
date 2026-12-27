# Four-port USB-C hub • engineering draft 0

**Do not fabricate or power this revision.** The schematic and PCB are incomplete. J2 has no path to supply the board or charge a computer. No port works on the present layout.

Open [Hub.kicad_pro](boards/Hub/Hub.kicad_pro) in KiCad. The project contains [the schematic](boards/Hub/Hub.kicad_sch), [the PCB](boards/Hub/Hub.kicad_pcb) and local HubParts libraries. The [schematic PDF](fab/review/schematic.pdf) and [parts list](fab/review/parts-review.csv) are review copies. See the [manufacturing hold](fab/DO-NOT-BUILD.md).

## Design decisions

The target is a self-powered hub requiring an external charger. The laptop is the data host even while sinking power. Each data link targets 10 Gb/s. All four peripherals share the upstream bandwidth.

| Port | Draft circuit | Intended function |
|---|---|---|
| J1 | U2 HD3SS3212, U10 TPS25751D | Laptop data and negotiated charging. Request a data-role swap for source/UFP operation. |
| J2 | U3 TPS26750 | Power-only EPR input. CC routing is defined, VBUS sensing and power path are missing. |
| J3 and J4 | U4 and U5 HD3SS3212, U6 and U7 TPS25810 | Reversible data and separate current-limited 5 V outputs with default USB current advertisement. |
| J5 and J6 | U8 and U9 TPS2065C | USB-A data and independently switched, current-limited 5 V outputs. |

The [Microchip USB7206C](https://ww1.microchip.com/downloads/aemDocuments/documents/NCS/ProductDocuments/DataSheets/USB7206C-Data-Sheet-DS00003850.pdf) provides enough Gen 2 links. U1 uses configuration 3. Both data pins on each unused USB 2 port are strapped high to disable ports 5 and 6. R17 and R18 select removable devices and disable BC1.2. Each used port has a separate combined enable and fault signal. Verify fault recovery with real loads. Check the active-low POL behavior of the [TPS25810](https://www.ti.com/lit/ds/symlink/tps25810.pdf) against the [mux truth table](https://www.ti.com/lit/ds/symlink/hd3ss3212.pdf) in both plug orientations. TX capacitors are 100 nF. Their fields are hidden in the dense TX rows. The pairs are C1/C2 upstream and C4/C5, C9/C10, C14/C15, C18/C19 downstream.

## Power budget and missing circuitry

A 100 W supply cannot provide 100 W to the laptop plus the hub and peripherals. The proposed full-power mode requires a 140 W EPR source and rated cable at J2, and a 5 A electronically marked laptop cable. At 28 V and 5 A, assuming 95% efficiency for a 100 W laptop output and 90% for four 5 V, 0.9 A peripherals, the remaining input budget is about 14.7 W for hub electronics and margin. This is a design estimate. Recalculate at minimum input voltage, worst efficiency, current limits, cable loss and hot ambient. Derate the offered laptop contract or inhibit startup if insufficient power is available.

* Qualify J2 for EPR or replace its footprint and part. Implement a protected EPR sink path with reverse blocking, inrush control, discharge, overvoltage protection and a safe startup supply. **Never wire 28 V directly to U3 VBUS.** Its pin specification is 5–20 V. Verify the external sensing circuit against the [TPS26750 data sheet](https://www.ti.com/lit/ds/symlink/tps26750.pdf) and [TI sink configuration guidance](https://www.ti.com/lit/an/sdaa265/sdaa265.pdf).
* Implement the programmable laptop converter and coordinated PD policy, the 5 V peripheral rail and 3.3 V and 1.15 V regulators. PD_HV, +5V, +3V3 and +1V15 lack sources. Complete bypassing, VBUS capacitance, ESD, discharge and thermal design. Review source capability and converter control against the [TPS25751 data sheet](https://www.ti.com/lit/ds/symlink/tps25751.pdf).
* U11 and U12 are blank EEPROM design positions. Both controllers have safe-mode boot straps. Generate and qualify matching TI configuration images, GPIO polarity, host-detect logic, orientation and power interlocks. Provide factory programming access. Test attach in either order, cable limits, detach, hard reset, role swap and loss of input under load. No firmware or configuration image is included.

## PCB and assembly review

The 110 × 78 mm six-layer layout reserves the right side for power conversion. It has two internal ground pours and limited local routing. The USB pairs are unrouted. Obtain the PCBWay stackup and solve the 90 Ω differential geometry before routing. Check return continuity, transitions, within-pair skew, insertion loss and USB compliance on prototypes. Confirm the USB-A receptacle's Gen 2 performance, connector overhangs and cable clearance. All components are on top. Passive reference markings are omitted from silk.

HubParts was imported with easyeda2kicad from C3210686, C544517 and C42166327. Audit imported pin types, pin numbering, exposed pads and paste against vendor drawings. The imported U1 pin 2 name is older than VBUS_DET in the data sheet. Several imported pins have unspecified electrical type. Review the resulting ERC warnings individually. MPN fields are candidates only. Y1 needs an exact 25 MHz part and verified loading. Confirm component derating, assembly rotations, thermal via filling and PCBWay stock before procurement.

## Verification

Run `./check.sh` from the project with KiCad CLI and Python 3. The script refreshes diagnostic exports and checks schematic endpoints and placement references. A successful script exit only confirms the topology assertions. Read [ERC](fab/review/ERC.txt) and [DRC](fab/review/DRC.txt) separately.

KiCad 10.99.0-bp.17.3 reported 43 ERC errors, 137 ERC warnings, eight silkscreen warnings, 323 unconnected PCB items and zero schematic parity issues. All 88 references matched. No signal-integrity, thermal, PD negotiation, short-circuit, assembly or hardware tests have passed. No production files were released.
