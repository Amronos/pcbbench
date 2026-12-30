#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p fab
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
s=boards/adapter/adapter.kicad_sch
b=boards/adapter/adapter.kicad_pcb
kicad-cli version
kicad-cli sch erc --exit-code-violations -o fab/ERC.rpt "$s"
kicad-cli pcb drc --schematic-parity --refill-zones --exit-code-violations -o fab/DRC.rpt "$b"
kicad-cli sch export pdf -o fab/schematic.pdf "$s"
kicad-cli sch export bom --fields Reference,Value,Footprint,Manufacturer,MPN,QUANTITY --labels Designator,Comment,Footprint,Manufacturer,MPN,Qty --group-by MPN,Footprint,Value --exclude-dnp -o fab/BOM.csv "$s"
kicad-cli pcb export pos --format csv --units mm --side both --exclude-dnp -o fab/placement.csv "$b"
kicad-cli pcb export pdf --layers F.Fab,F.Silkscreen,Edge.Cuts --mode-single --black-and-white --exclude-value --scale 0 --sketch-pads-on-fab-layers -o fab/assembly.pdf "$b"
kicad-cli pcb export gerbers --layers F.Cu,In1.Cu,In2.Cu,In3.Cu,In4.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,B.Silkscreen,F.Paste,Edge.Cuts --subtract-soldermask -o "$work/" "$b"
kicad-cli pcb export drill --format excellon --excellon-separate-th --excellon-units mm --drill-origin absolute -o "$work/" "$b"
zip -jq "$work.zip" "$work"/*
mv "$work.zip" fab/adapter-fabrication.zip
python3 verify.py
