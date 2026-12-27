#!/bin/bash
set -eu
cd "$(dirname "$0")"
kicad-cli version
b=boards/Hub/Hub
d=fab/review
mkdir -p "$d"
kicad-cli sch erc -o "$d/ERC.txt" "$b.kicad_sch"
kicad-cli pcb drc --schematic-parity --refill-zones -o "$d/DRC.txt" "$b.kicad_pcb"
kicad-cli sch export netlist --format kicadxml -o "$d/netlist.xml" "$b.kicad_sch"
kicad-cli sch export pdf -o "$d/schematic.pdf" "$b.kicad_sch"
kicad-cli sch export bom --fields Reference,Value,Footprint,MPN,Manufacturer -o "$d/parts-review.csv" "$b.kicad_sch"
kicad-cli pcb export pos --format csv --units mm --side both -o "$d/placement-review.csv" "$b.kicad_pcb"
python3 check_ports.py
