#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
kicad-cli version
kicad-cli sch export netlist --format kicadxml -o review/connectivity.xml boards/hub/hub.kicad_sch
kicad-cli sch erc -o review/ERC.rpt boards/hub/hub.kicad_sch
kicad-cli pcb drc --schematic-parity -o review/DRC.rpt boards/hub/hub.kicad_pcb
python3 review/ports.py
