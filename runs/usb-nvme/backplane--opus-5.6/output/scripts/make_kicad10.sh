#!/bin/bash
# Rebuild kicad10/, the copy of the project that KiCad 10.0 can open.
set -e
cd "$(dirname "$0")/.."
K=${KICAD_CLI:-${BACKPLANE_KICAD_CLI:-kicad-cli}}; P=boards/usbc-nvme; T=$(mktemp -d)
mkdir "$T/sym"; cp $P/usbc-nvme.kicad_sym "$T/sym/"
$K sch downgrade --target 10.0 --libraries "$T/sym" -o "$T/out" $P/usbc-nvme.kicad_sch
$K pcb downgrade --target 10.0 --libraries $P/usbc-nvme.pretty -o "$T/out/usbc-nvme.kicad_pcb" $P/usbc-nvme.kicad_pcb
mv "$T/out/sym/usbc-nvme.kicad_sym" "$T/out/"; rmdir "$T/out/sym"
cp $P/usbc-nvme.kicad_dru $P/sym-lib-table $P/fp-lib-table "$T/out/"
rm -rf kicad10; mv "$T/out" kicad10; chmod -R u+rwX,go+rX kicad10
