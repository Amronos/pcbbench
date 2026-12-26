#!/bin/bash
# Regenerates fab/ from the KiCad project. Needs kicad-cli (KiCad 10) and Python 3 with openpyxl and reportlab (set PY to choose the interpreter).
set -euo pipefail
R=$(cd "$(dirname "$0")/.." && pwd); P=$R/boards/kestrel/kestrel; F=$R/fab; PY=${PY:-python3}; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$F/gerbers" "$F/reports"; rm -f "$F"/gerbers/*
kicad-cli sch erc --severity-all --exit-code-violations --units mm -o "$F/reports/erc.rpt" $P.kicad_sch >/dev/null
kicad-cli pcb drc --severity-error --severity-warning --schematic-parity --units mm -o "$F/reports/drc.rpt" $P.kicad_pcb >/dev/null
kicad-cli pcb drc --severity-error --schematic-parity --exit-code-violations --units mm -o "$T/e.rpt" $P.kicad_pcb >/dev/null
kicad-cli pcb export gerbers --check-zones --subtract-soldermask --precision 6 -l F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Paste,B.Paste,F.SilkS,B.SilkS,Edge.Cuts -o "$F/gerbers/" $P.kicad_pcb >/dev/null &
kicad-cli pcb export drill --format excellon --excellon-units mm --excellon-separate-th --generate-map --map-format gerberx2 --drill-origin absolute -o "$F/gerbers/" $P.kicad_pcb >/dev/null &
kicad-cli sch export pdf -o "$F/kestrel-schematic.pdf" $P.kicad_sch >/dev/null &
"$PY" "$R/tools/assembly_drawing.py" $P.kicad_pcb "$F/kestrel-assembly-drawing.pdf" &
kicad-cli pcb export step --force --subst-models --no-dnp -o "$F/kestrel.step" $P.kicad_pcb >/dev/null 2>&1 &
kicad-cli pcb export pos --format csv --units mm --side both --exclude-dnp -o "$T/pos.csv" $P.kicad_pcb >/dev/null &
kicad-cli sch export bom --exclude-dnp --fields 'Reference,Value,Description,Manufacturer,MPN,Footprint,${QUANTITY}' --labels 'Ref,Value,Desc,Mfr,MPN,FP,Qty' --group-by MPN --ref-range-delimiter '' -o "$T/bom.csv" $P.kicad_sch >/dev/null &
for j in $(jobs -p); do wait $j; done
"$PY" "$R/tools/bom_cpl.py" "$T/bom.csv" "$T/pos.csv" "$F"
(cd "$F/gerbers" && rm -f ../kestrel-gerbers.zip && "$PY" -m zipfile -c ../kestrel-gerbers.zip *)
