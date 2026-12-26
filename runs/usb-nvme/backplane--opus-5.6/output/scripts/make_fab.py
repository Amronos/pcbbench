#!/usr/bin/env python3
"""Regenerate everything in fab/ from the KiCad project.

Needs kicad-cli (or KICAD_CLI), openpyxl and pymupdf. For component bodies in the STEP
file, set KICAD10_3DMODEL_DIR to a KiCad packages3D checkout.
Parts, values and part numbers come from the schematic. Only the assembly notes
and the approved substitutes below are kept here.
"""
import csv, io, os, re, shutil, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import pymupdf
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

ROOT = Path(__file__).resolve().parent.parent
PRJ = ROOT / "boards/usbc-nvme"
PCB, SCH = PRJ / "usbc-nvme.kicad_pcb", PRJ / "usbc-nvme.kicad_sch"
FAB = ROOT / "fab"
CLI = os.environ.get("KICAD_CLI") or os.environ.get("BACKPLANE_KICAD_CLI") or "kicad-cli"
NAME = "usbc-nvme_revA"

CUST = "Do not substitute without written approval."
NOTE = {
    "ASM2362": "Genuine ASMedia ASM2362 only, QFN-64 9x9 mm. Not stocked by the large distributors: source from an ASMedia agent or broker, check marking and date code. X-ray after reflow.",
    "GD25Q16ETIGR": "150 mil body. Ships blank; no programming by PCBWay unless ordered separately. Alternate: Winbond W25Q16JVSNIQ.",
    "12401610E4#2A": "SMT contacts plus through-hole shell legs. Solder all four legs (pin-in-paste or selective/hand). Shell overhangs the board edge: keep clear of panel rails. X-ray or microscope check of the hidden contact row.",
    "MDT420M02001": "M.2 key M socket, 4.2 mm height. " + CUST,
    "TPS62135RGXR": "2x3 mm VQFN-HR with long power pads. X-ray after reflow.",
    "TPD4E02B04DQAR": "Three on two sides: D1, D2 top, D3 bottom. " + CUST,
    "LTST-C191KGKT": "Cathode on pad 1 (silkscreen bar).",
    "PESD5V0S1BB,115": "Bidirectional, orientation not critical.",
    "SMF5.0A": "Cathode on pad 1 (silkscreen bar) = VBUS.",
    "9774005243R": "SMT M2 threaded spacer, 0.5 mm height. Reel with pick-up tape; remove tape after reflow.",
    "9774025243R": "SMT M2 threaded spacer, 2.5 mm height. Reel with pick-up tape; remove tape after reflow.",
    "X322525MQB4SI": "Alternate: any 25 MHz, 16 pF load, ESR 50 ohm or lower, +/-20 ppm, 3225 4-pad crystal with GND on pads 2 and 4, after approval.",
    "XFL4020-102MEC": CUST,
    "FNR3015S2R2MT": "Alternate: 2.2 uH, 3.0x3.0 mm, Isat at least 2 A, after approval.",
}
PASSIVE = "Same value, size, dielectric/tolerance and equal or higher rating from Murata, Samsung, TDK, Yageo, Taiyo Yuden or UNI-ROYAL is approved."
KIT = [  # hardware that is not on the PCB
    ("SCREW-A", 1, "M2 x 3 mm pan head machine screw, steel, head dia. 4 mm max", "Generic", "ISO 7045 / DIN 7985 M2x3", "Fit loosely in H4 (2280 position) after test. For 2280 SSDs."),
    ("SCREW-B", 1, "M2 x 5 mm pan head machine screw, steel, head dia. 4 mm max", "Generic", "ISO 7045 / DIN 7985 M2x5", "Bag with the board. For 2230/2242/2260 SSDs."),
    ("SPACER-B", 1, "Spacer, plain bore 2.1-2.4 mm, OD 4.0-4.5 mm, length 2.0 mm, brass or nylon", "Generic", "M2 clearance spacer x 2.0 mm", "Bag with SCREW-B. Goes between nut H1/H2/H3 and the SSD."),
]


def run(*a):
    r = subprocess.run([CLI, *map(str, a)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"{' '.join(map(str, a))}\n{r.stdout}{r.stderr}")


def natural(s):
    return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", s)]


def assembly_sheet(A, side):
    """A4 sheet: whole board at 2:1 on the left, the populated end at 3.8:1 on the right."""
    k = 72 / 25.4
    src = pymupdf.open(A / f"_{side}.pdf")
    w = src[0].rect.width / k
    x = 100 if side == "top" else w - 130      # board outline is x 100..130, y 50..175
    out = pymupdf.open()
    pg = out.new_page(width=210 * k, height=297 * k)
    T = lambda x, y, t, n=9: pg.insert_text((x * k, y * k), t, fontsize=n)
    T(12, 14, f"USB-C to NVMe SSD adapter, rev A - assembly drawing, {side.upper()}"
              + (" (seen from below)" if side == "bottom" else ""), 13)
    T(12, 20, "Red cross = do not place (R17, R18). Corner chamfer or arrow = pin 1. Diode bar = cathode. "
              "TP, FID and H5-H8 have no part.")
    R = lambda x, y, w, h: pymupdf.Rect(x * k, y * k, (x + w) * k, (y + h) * k)
    pg.show_pdf_page(R(8, 26, 64, 262), src, 0, clip=R(x - 1, 48, 32, 131))
    T(84, 30, "Detail")
    pg.show_pdf_page(R(80, 32, 121.6, 171), src, 0, clip=R(x - 1, 48, 32, 45))
    out.save(A / f"{NAME}_assembly_{side}.pdf", garbage=4, deflate=True)
    src.close()
    (A / f"_{side}.pdf").unlink()


def main():
    for d in ("gerbers", "assembly", "docs"):
        shutil.rmtree(FAB / d, ignore_errors=True)
        (FAB / d).mkdir(parents=True)
    G, A, D = FAB / "gerbers", FAB / "assembly", FAB / "docs"
    layers = "F.Cu,In1.Cu,In2.Cu,B.Cu,F.Paste,B.Paste,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts"
    pos, bom = D / "_pos.csv", D / "_bom.csv"
    jobs = [
        ("pcb", "drc", "--schematic-parity", "--severity-error", "--exit-code-violations", "-o", D / "drc_report.txt", PCB),
        ("sch", "erc", "--severity-all", "--exit-code-violations", "-o", D / "erc_report.txt", SCH),
        ("pcb", "export", "gerbers", "-l", layers, "--subtract-soldermask", "--use-drill-file-origin", "-o", G, PCB),
        ("pcb", "export", "drill", "--format", "excellon", "--drill-origin", "plot", "--excellon-units", "mm",
         "--excellon-separate-th", "--generate-map", "--map-format", "gerberx2", "-o", G, PCB),
        ("pcb", "export", "ipcd356", "-o", D / f"{NAME}_netlist.d356", PCB),
        ("pcb", "export", "pos", "--format", "csv", "--units", "mm", "--side", "both", "--use-drill-file-origin",
         "--exclude-dnp", "-o", pos, PCB),
        ("sch", "export", "bom", "-o", bom, "--fields", "Reference,QUANTITY,Value,MPN,Manufacturer,LCSC,Rating,Description,Footprint,DNP",
         "--labels", "Ref,Qty,Value,MPN,Mfr,LCSC,Rating,Desc,FP,DNP", "--group-by", "MPN,DNP", "--ref-range-delimiter", "", SCH),
        ("sch", "export", "pdf", "-o", D / f"{NAME}_schematic.pdf", SCH),
        ("pcb", "export", "step", "--force", "--subst-models", "--no-dnp", "--drill-origin", "-o", D / f"{NAME}.step", PCB),
        ("pcb", "export", "pdf", "--mode-single", "-l", "F.Fab,F.Mask,F.SilkS,Edge.Cuts", "--cdnp", "--sdnp", "-o", A / "_top.pdf", PCB),
        ("pcb", "export", "pdf", "--mode-single", "--mirror", "-l", "B.Fab,B.Mask,B.SilkS,Edge.Cuts", "--cdnp", "--sdnp", "-o", A / "_bottom.pdf", PCB),
    ]
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(lambda j: run(*j), jobs))
    for side in ("top", "bottom"):
        assembly_sheet(A, side)

    rows = list(csv.DictReader(io.StringIO(bom.read_text())))
    bom.unlink()
    fitted = [r for r in rows if not r["DNP"]]
    dnp = [r for r in rows if r["DNP"]]
    head = ["Item", "Designator", "Qty", "Manufacturer", "Mfg Part #", "Description / Value", "Package", "Type",
            "LCSC # (reference)", "Notes / substitutes"]
    out = []
    for i, r in enumerate(sorted(fitted, key=lambda r: natural(r["Ref"])), 1):
        c = r["Ref"][0]
        val = f'{r["Value"]} {r["Rating"]}'.strip()
        if c in "CR":
            desc = ("Capacitor " if c == "C" else "Resistor ") + val
        elif c == "L":
            desc = "Power inductor " + val
        elif c == "Y":
            desc = "Crystal 25 MHz, 3.2x2.5 mm"
        elif c == "H":
            desc = "SMT threaded spacer M2 (SSD mount)"
        elif r["Value"] == "GREEN":
            desc = "LED green 0603, drive activity"
        elif r["Value"].startswith("PESD"):
            desc = "ESD diode 5 V bidirectional"
        elif r["Value"].startswith("SMF"):
            desc = "TVS diode 5 V unidirectional 200 W"
        else:
            desc = r["Desc"]
        typ = "SMD + through-hole shell legs" if r["Ref"] == "J1" else "SMD"
        refs = ",".join(sorted(re.split(r"[ ,]+", r["Ref"]), key=natural))
        out.append([i, refs, int(r["Qty"]), r["Mfr"], r["MPN"], desc, r["FP"].split(":")[1], typ, r["LCSC"],
                    NOTE.get(r["MPN"], PASSIVE if c in "CR" else CUST)])
    n = len(out)
    kit = [[n + k + 1, d, q, m, p, desc, "-", "Hardware, not on PCB", "", note] for k, (d, q, desc, m, p, note) in enumerate(KIT)]
    dn = [["-", r["Ref"], r["Qty"], r["Mfr"], r["MPN"], f'{r["Value"]} {r["Rating"]}', r["FP"].split(":")[1], "SMD", r["LCSC"],
           "DO NOT PLACE (optional LED source)"] for r in dnp]
    wb = Workbook(); ws = wb.active; ws.title = "BOM"
    ws.append(["USB-C to NVMe SSD adapter, rev A - bill of materials for one board (quantities per board)"]); ws["A1"].font = Font(bold=True, size=13)
    ws.append(head)
    for r in out + kit + dn:
        ws.append(r)
    for c in ws[2]:
        c.font = Font(bold=True); c.fill = PatternFill("solid", fgColor="D9E1F2")
    for col, w in zip("ABCDEFGHIJ", (6, 34, 6, 22, 22, 38, 36, 20, 14, 70)):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "A3"
    wb.save(FAB / f"{NAME}_BOM.xlsx")
    with open(FAB / f"{NAME}_BOM.csv", "w", newline="") as f:
        csv.writer(f).writerows([head] + out + kit + dn)

    parts = {x for r in out for x in r[1].split(",")}
    P = [r for r in csv.DictReader(io.StringIO(pos.read_text())) if r["Ref"] in parts]
    pos.unlink()
    missing = parts - {r["Ref"] for r in P}
    if missing:
        sys.exit(f"in the BOM but not in the placement file: {missing}")
    by = {x: r for r in out for x in r[1].split(",")}
    with open(FAB / f"{NAME}_centroid.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Designator", "Mid X (mm)", "Mid Y (mm)", "Layer", "Rotation", "Mfg Part #", "Package"])
        for r in sorted(P, key=lambda r: natural(r["Ref"])):
            w.writerow([r["Ref"], f'{float(r["PosX"]):.3f}', f'{float(r["PosY"]):.3f}', r["Side"].capitalize(),
                        f'{float(r["Rot"]) % 360:g}', by[r["Ref"]][4], r["Package"]])

    with zipfile.ZipFile(FAB / f"{NAME}_gerbers.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(G.iterdir()):
            z.write(f, f.name)
    print(f"{n} BOM lines, {len(parts)} parts, {len(P)} placements, {len(list(G.iterdir()))} Gerber/drill files")


main()
