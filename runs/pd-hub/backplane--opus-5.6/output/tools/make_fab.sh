#!/usr/bin/env bash
# Regenerates everything in fab/ from the KiCad project and firmware/. Needs kicad-cli (KiCad 10), python3 with openpyxl, zip.
set -euo pipefail
R=$(cd "$(dirname "$0")/.." && pwd); S=$R/boards/usb-c-hub/usb-c-hub.kicad_sch; B=$R/boards/usb-c-hub/usb-c-hub.kicad_pcb
O=$R/fab; G=$O/gerbers; N=usb-c-hub; PY=${PYTHON:-python3}
mkdir -p "$G" "$O/assembly" "$O/docs" "$O/firmware"
kicad-cli sch erc --severity-all --exit-code-violations -o "$O/docs/erc.rpt" "$S" >/dev/null &
kicad-cli pcb drc --severity-all --refill-zones --schematic-parity --exit-code-violations -o "$O/docs/drc.rpt" "$B" >/dev/null & p2=$!
wait %1; wait $p2
( kicad-cli pcb export gerbers -o "$G/" --layers F.Cu,In1.Cu,In2.Cu,In3.Cu,In4.Cu,B.Cu,F.Mask,B.Mask,F.Paste,B.Paste,F.SilkS,B.SilkS,Edge.Cuts \
    --subtract-soldermask --use-drill-file-origin --precision 6 "$B"
  kicad-cli pcb export drill -o "$G/" --format excellon --drill-origin plot --excellon-units mm --excellon-separate-th --generate-map --map-format gerberx2 "$B"
  kicad-cli pcb export ipcd356 -o "$G/$N.d356" "$B" ) >/dev/null &
( kicad-cli pcb export pos -o "$O/assembly/raw.csv" --format csv --units mm --side both --use-drill-file-origin --exclude-dnp "$B"
  kicad-cli sch export bom --fields 'Reference,QUANTITY,Value,Manufacturer,MPN,LCSC,Specification,Footprint' --labels 'Ref,Qty,Value,Manufacturer,MPN,LCSC,Description,Footprint' \
    --group-by 'MPN' --ref-range-delimiter '' --exclude-dnp -o "$O/assembly/bom_raw.csv" "$S"
  kicad-cli pcb export pdf --layers F.Fab,F.Courtyard,Edge.Cuts --mode-single --exclude-value --scale 0 --black-and-white -o "$O/assembly/assembly-top.pdf" "$B"
  kicad-cli pcb export pdf --layers B.Fab,B.Courtyard,Edge.Cuts --mode-single --exclude-value --scale 0 --black-and-white --mirror -o "$O/assembly/assembly-bottom.pdf" "$B" ) >/dev/null &
( kicad-cli sch export pdf -o "$O/docs/schematic.pdf" "$S"; kicad-cli pcb export step --subst-models --force -o "$O/docs/$N.step" "$B" ) >/dev/null 2>&1 &
( kicad-cli pcb render --side top --zoom 1.4 -w 1600 --height 1040 -o "$O/docs/top.png" "$B"; kicad-cli pcb render --side bottom --zoom 1.4 -w 1600 --height 1040 -o "$O/docs/bottom.png" "$B" ) >/dev/null &
make -s -C "$R/firmware" && cp "$R"/firmware/build/hub-pd.{hex,bin} "$O/firmware/"
wait
"$PY" "$R/tools/fab_tables.py" "$O/assembly"
rm -f "$O/assembly/raw.csv" "$O/assembly/bom_raw.csv" "$O/$N-gerbers.zip" "$O/$N-pcbway-package.zip"
( cd "$G" && zip -qX "../$N-gerbers.zip" ./* )
( cd "$O" && zip -qrX "$N-pcbway-package.zip" gerbers assembly firmware docs FABRICATION_AND_ASSEMBLY_NOTES.md )
echo "fab/ written"
