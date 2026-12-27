#!/bin/bash
set -eu
cd "$(dirname "$0")"
s=boards/Orbit/Orbit.kicad_sch
p=boards/Orbit/Orbit.kicad_pcb
mkdir -p fab review
kicad-cli version
kicad-cli sch erc --severity-error --exit-code-violations -o review/ERC.txt "$s"
kicad-cli pcb drc --severity-error --exit-code-violations --refill-zones --schematic-parity -o review/DRC.txt "$p"
kicad-cli pcb drc --refill-zones --schematic-parity -o review/DRC.txt "$p"
kicad-cli sch export pdf -o fab/Schematic.pdf "$s"
kicad-cli sch export bom --fields Reference,QUANTITY,Value,Manufacturer,MPN,Footprint --group-by MPN,Value --ref-range-delimiter '' -o fab/BOM.csv "$s"
kicad-cli pcb export pos --format csv --units mm --side both --exclude-dnp -o fab/Placement.csv "$p"
kicad-cli pcb export pdf --mode-single --layers F.Fab,Edge.Cuts --exclude-value --scale 0 -o fab/Assembly.pdf "$p"
kicad-cli pcb export pdf --mode-single --layers F.Silkscreen,Edge.Cuts --scale 0 -o fab/Legend.pdf "$p"
tmp=$(mktemp -d)
kicad-cli pcb export gerbers --subtract-soldermask --layers F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,B.Silkscreen,F.Paste,Edge.Cuts -o "$tmp/" "$p"
kicad-cli pcb export drill --format excellon --excellon-separate-th --excellon-units mm --drill-origin absolute -o "$tmp/" "$p"
zip -jq "$tmp.zip" "$tmp"/*
mv "$tmp.zip" fab/Orbit-Gerbers.zip
python3 - <<'PY'
import csv,json
rows=list(csv.DictReader(open("fab/BOM.csv")))
parts={r:p for p in rows for r in p['Reference'].split(',')}
pos=list(csv.DictReader(open('fab/Placement.csv')))
assert len(pos)==len(parts)==sum(int(p['QUANTITY']) for p in rows)==81
assert all(p['MPN'] and p['Manufacturer'] for p in rows)
assert {p['Ref'] for p in pos}==set(parts)
for p in pos:
 assert parts[p['Ref']]['Footprint'].split(':')[-1]==p['Package']
print('Verified',len(parts),'references in',len(rows),'BOM lines')
PY
