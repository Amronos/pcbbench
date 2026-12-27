#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
P=boards/nvme/nvme.kicad_pcb
S=boards/nvme/nvme.kicad_sch
T=$(mktemp -d)
mkdir -p fab/review
kicad-cli version
kicad-cli sch erc -o fab/review/ERC.txt "$S"
kicad-cli pcb drc --refill-zones --schematic-parity -o fab/review/DRC.txt "$P"
if grep -E '(^|; )error$' fab/review/*.txt; then exit 1; fi
kicad-cli sch export pdf -o fab/schematic.pdf "$S"
kicad-cli sch export bom --exclude-dnp --fields "Reference,QUANTITY,Value,Footprint,MANUFACTURER,MANUFACTURER PART,SUPPLIER PART" --labels "Designator,Quantity,Comment,Footprint,Manufacturer,Manufacturer Part Number,LCSC" --group-by "Value,Footprint,MANUFACTURER PART" --ref-range-delimiter "" -o fab/BOM.csv "$S"
kicad-cli pcb export pos --exclude-dnp --format csv --units mm -o "$T/pos.csv" "$P"
python3 - "$T" <<'PY'
import csv,sys
p=list(csv.reader(open(sys.argv[1]+'/pos.csv')))
b=list(csv.reader(open('fab/BOM.csv')))[1:]
refs=[r.strip() for row in b for r in row[0].split(',')]
rows=[row for row in p[1:] if row[2]!='M2_HOLE']
assert sorted(refs)==sorted(row[0] for row in rows) and len(refs)==89 and 'R13' not in refs and all(r[5] for r in b),refs
with open('fab/centroids.csv','w') as f:
 w=csv.writer(f);w.writerow(['Designator','Comment','Package','Mid X (mm)','Mid Y (mm)','Rotation','Layer']);w.writerows(rows)
PY
kicad-cli pcb export gerbers --layers F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Paste,B.Paste,F.Silkscreen,B.Silkscreen,Edge.Cuts --exclude-refdes --exclude-value --subtract-soldermask -o "$T/cam" "$P"
kicad-cli pcb export drill --format excellon --excellon-units mm --drill-origin absolute -o "$T/cam/" "$P"
(cd "$T/cam" && zip -q "$T/PCB.zip" ./*)
cp "$T/PCB.zip" fab/PCB.zip
for side in F B; do
 kicad-cli pcb export pdf --mode-single --layers "$side.Cu,$side.Silkscreen,Edge.Cuts" --scale 2 --exclude-value -o fab/assembly-$side.pdf "$P"
done
kicad-cli pcb export ipcd356 -o fab/nvme.d356 "$P"
