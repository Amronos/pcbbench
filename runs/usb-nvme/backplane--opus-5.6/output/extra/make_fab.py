#!/usr/bin/env python3
"""Regenerate ../fab from the KiCad project. Needs kicad-cli (KiCad 10), openpyxl, pillow, poppler-utils and
rsvg-convert. Add --renders to redraw docs/*.png too."""
import csv, os, shutil, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill

ROOT = Path(__file__).resolve().parent.parent
PCB = ROOT / "boards/usbc-nvme/usbc-nvme.kicad_pcb"
SCH = PCB.with_suffix(".kicad_sch")
FAB = ROOT / "fab"
G = FAB / "gerbers"
N = "usbc-nvme"
LAYERS = "F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Paste,B.Paste,F.SilkS,B.SilkS,Edge.Cuts"

def k(*a):
    r = subprocess.run(["kicad-cli", *map(str, a)], capture_output=True, text=True)
    if r.returncode: sys.exit(f"{' '.join(map(str, a))}\n{r.stdout}{r.stderr}")

FAB.mkdir(exist_ok=True)
for d in (G, FAB / "reports"):
    if d.exists(): shutil.rmtree(d)
    d.mkdir(parents=True)
# gate: no output from a design with errors
k("sch", "erc", "-o", FAB / "reports/erc.rpt", "--severity-all", "--exit-code-violations", SCH)
k("pcb", "drc", "-o", FAB / "reports/drc.rpt", "--severity-all", "--schematic-parity", "--exit-code-violations", PCB)

TMP = Path("/tmp/fab_tmp"); TMP.mkdir(exist_ok=True)
# KiCad's library names models for J1, L1, L2 and U3 that it does not ship. Export with a merged model
# folder holding the nearest body, so that the STEP is complete and the board file stays untouched.
STD = next(p for p in (Path(os.environ.get("KICAD10_3DMODEL_DIR", "/none")), *Path.home().glob(".local/share/backplane/kicad/*/share/kicad/3dmodels"),
                       Path("/usr/share/kicad/3dmodels")) if p.is_dir())
M3D = TMP / "3dmodels"
if M3D.exists(): shutil.rmtree(M3D)
for want, have in {
    "Connector_USB.3dshapes/USB_C_Receptacle_Molex_105450-0101.step": PCB.parent / "3d/USB_C_Molex_105450-0101.step",
    "Inductor_SMD.3dshapes/L_Coilcraft_XxL4020.step": STD / "Inductor_SMD.3dshapes/L_Coilcraft_XAL4020-XXX.step",
    "Inductor_SMD.3dshapes/L_Taiyo-Yuden_NR-40xx.step": STD / "Inductor_SMD.3dshapes/L_Changjiang_FNR4018S.step",
    "Package_DFN_QFN.3dshapes/VQFN-16-1EP_3x3mm_P0.5mm_EP1.68x1.68mm.step": STD / "Package_DFN_QFN.3dshapes/WQFN-16-1EP_3x3mm_P0.5mm_EP1.68x1.68mm.step",
}.items():
    (M3D / want).parent.mkdir(parents=True, exist_ok=True); (M3D / want).symlink_to(have)
for lib in STD.iterdir():
    if not (M3D / lib.name).exists(): (M3D / lib.name).symlink_to(lib)
    elif lib.is_dir():
        for f in lib.iterdir():
            if not (M3D / lib.name / f.name).exists(): (M3D / lib.name / f.name).symlink_to(f)
VAR = ("-D", f"KICAD10_3DMODEL_DIR={M3D}")
DOCS = ROOT / "docs"; DOCS.mkdir(exist_ok=True)
VIEW = ("--quality", "high", "--use-board-stackup-colors", "-w", "2400", *VAR)

jobs = [
    ("pcb", "export", "gerbers", "-o", G, "-l", LAYERS, "--subtract-soldermask", "--use-drill-file-origin", "--precision", "6", PCB),
    ("pcb", "export", "drill", "-o", str(G) + "/", "--format", "excellon", "--drill-origin", "plot", "--excellon-units", "mm",
     "--excellon-separate-th", "--generate-map", "--map-format", "gerberx2", PCB),
    ("pcb", "export", "ipcd356", "-o", FAB / f"{N}-ipc-d-356.ipc", PCB),
    ("pcb", "export", "pos", "-o", TMP / "pos.csv", "--format", "csv", "--units", "mm", "--side", "both", "--use-drill-file-origin", "--exclude-dnp", PCB),
    ("sch", "export", "bom", "-o", TMP / "bom.csv", "--fields", "Reference,Value,QUANTITY,MPN,Manufacturer,LCSC,Part Description,Footprint",
     "--labels", "Ref,Value,Qty,MPN,Mfr,LCSC,Desc,Footprint", "--group-by", "MPN,Footprint", "--ref-range-delimiter", "", SCH),
    ("sch", "export", "pdf", "-o", FAB / f"{N}-schematic.pdf", SCH),
    ("pcb", "export", "pdf", "-o", FAB / f"{N}-assembly-top.pdf", "-l", "Edge.Cuts,F.Fab", "--mode-single", "--sketch-pads-on-fab-layers", "--exclude-value", "--black-and-white", "--scale", "0", PCB),
    ("pcb", "export", "pdf", "-o", FAB / f"{N}-assembly-bottom.pdf", "-l", "Edge.Cuts,B.Fab", "--mode-single", "--mirror", "--sketch-pads-on-fab-layers", "--exclude-value", "--black-and-white", "--scale", "0", PCB),
    ("pcb", "export", "step", "-o", FAB / f"{N}.step", "--force", "--subst-models", *VAR, PCB),
]
if "--renders" in sys.argv: jobs += [  # slow: about 40 s
    ("pcb", "render", "--side", "top", "--height", "800", "--zoom", "1.6", "-o", DOCS / "top.png", *VIEW, PCB),
    ("pcb", "render", "--side", "bottom", "--height", "800", "--zoom", "1.6", "-o", DOCS / "bottom.png", *VIEW, PCB),
    ("pcb", "render", "--rotate", "-45,0,30", "--height", "1300", "--zoom", "1.3", "--perspective", "-o", DOCS / "iso.png", *VIEW, PCB),
]
with ThreadPoolExecutor(3) as ex: list(ex.map(lambda a: k(*a), jobs))

# assembly drawings: page 1 whole board, page 2 the dense USB end enlarged
# (cropped from page 1, whose board outline is 118 mm wide on the autoscaled sheet)
import re
for side in ("top", "bottom"):
    pdf = FAB / f"{N}-assembly-{side}.pdf"
    one, svg, big = (TMP / f"{side}-{x}" for x in ("full.pdf", "zoom.svg", "zoom.pdf"))
    shutil.move(pdf, one)
    out = subprocess.run(["pdftocairo", "-png", "-r", "72", "-gray", "-singlefile", one, TMP / side], check=True)
    from PIL import Image, ImageOps
    x0, y0, x1, y1 = ImageOps.invert(Image.open(TMP / f"{side}.png")).point(lambda v: 255 * (v > 20)).getbbox()
    w, h = (x1 - x0) * 48 / 118, y1 - y0
    x = x0 - 3 if side == "top" else x1 + 3 - w
    subprocess.run(["pdftocairo", "-svg", one, svg], check=True)
    t = re.sub(r'<svg ([^>]*?)width="[^"]*" height="[^"]*" viewBox="[^"]*"', rf'<svg \1width="282mm" height="{282 * (h + 6) / w:.1f}mm" viewBox="{x:.1f} {y0 - 3} {w:.1f} {h + 6}"', svg.read_text(), count=1)
    svg.write_text(t)
    subprocess.run(["rsvg-convert", "-f", "pdf", "--background-color", "white", "-o", big, svg], check=True)
    subprocess.run(["pdfunite", one, big, pdf], check=True)

THT = {"J1": "SMD + through-hole shell tabs"}
NOTE = {
    "U1": "MUST be JMS583 revision A3 (or A2). LCSC lists it at zero stock: source from a broker, or use parts the customer consigns. Ask before any substitution. Bake if the moisture bag is open.",
    "J2": "Key M, 4.2 mm high. Do not substitute: the 2.5 mm standoff height matches it.",
    "H1": "SMT steel spacer, thread M2, 2.5 mm. Reflow on the 2280 pad.",
    "J1": "Shell tabs are through-hole: paste-in-hole or hand solder, all 4 tabs.",
    "D4": "Unidirectional. Cathode (bar) toward VBUS, see assembly drawing.",
    "D6": "Green LED. Cathode marked in assembly drawing.",
    "D5": "Bottom side.",
    "L1": "Do not substitute without asking (3 A SSD rail).",
    "D1": "Pin 1 per drawing. 10 Gb/s lines: no higher-capacitance substitute.",
}
fitted, rows = {}, []
for r in csv.DictReader(open(TMP / "bom.csv")):
    if r["MPN"].startswith("none"): continue
    refs = r["Ref"].split(",")
    for x in refs: fitted[x] = r
    rows.append((refs, r))
pos = [r for r in csv.DictReader(open(TMP / "pos.csv")) if r["Ref"] in fitted]
missing = set(fitted) - {r["Ref"] for r in pos}
if missing: sys.exit(f"parts in the BOM without a position: {missing}")
bottom = {r["Ref"] for r in pos if r["Side"] == "bottom"}
with open(FAB / f"{N}-centroid.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["Designator", "Mid X (mm)", "Mid Y (mm)", "Layer", "Rotation", "Value", "Package"])
    for r in sorted(pos, key=lambda r: (r["Side"] != "top", r["Ref"][0], len(r["Ref"]), r["Ref"])):
        w.writerow([r["Ref"], f'{float(r["PosX"]):.3f}', f'{float(r["PosY"]):.3f}', "Top" if r["Side"] == "top" else "Bottom", f'{float(r["Rot"]) % 360:.0f}', r["Val"], r["Package"]])

HEAD = ["Item #", "*Designator", "*Qty", "Manufacturer", "*Mfg Part #", "Description / Value", "*Package/Footprint", "Type", "Your Instructions / Notes", "LCSC # (reference)"]
table = []
for i, (refs, r) in enumerate(rows, 1):
    nb = sum(x in bottom for x in refs)
    side = "Bottom side." if nb == len(refs) else (f"Both sides ({nb} on the bottom: {', '.join(x for x in refs if x in bottom)})." if nb else "")
    note = " ".join(x for x in (next((NOTE[x] for x in refs if x in NOTE), ""), side) if x).replace("Bottom side. Bottom side.", "Bottom side.")
    table.append([i, ", ".join(refs), len(refs), r["Mfr"], r["MPN"], r["Desc"], r["Footprint"].split(":")[1], THT.get(refs[0], "SMD"), note, r["LCSC"]])
n = len(table)
for d, q, desc, note in (
    ("KIT-1", 1, "Machine screw M2 x 3 mm, pan head, steel zinc", "Holds a 2280 drive on H1"),
    ("KIT-2", 1, "Machine screw M2 x 8 mm, pan head, steel zinc", "Holds a 2230/2242/2260 drive with KIT-3 and KIT-4"),
    ("KIT-3", 1, "Spacer, unthreaded, for M2, 2.5 mm long, OD 4 mm max", "Between board and drive at 2230/2242/2260"),
    ("KIT-4", 1, "Hex nut M2, steel zinc", "Under the board at 2230/2242/2260")):
    n += 1; table.append([n, d, q, "any", "generic (any brand to this size)", desc, "hardware", "Loose", "DO NOT FIT. Bag loose with each board. " + note + ".", ""])
with open(FAB / f"{N}-bom.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(HEAD); w.writerows(table)
wb = Workbook(); s = wb.active; s.title = "BOM"; s.append(HEAD)
for r in table: s.append(r)
for c in s[1]: c.font = Font(bold=True); c.fill = PatternFill("solid", fgColor="DDDDDD")
for col, wd in zip("ABCDEFGHIJ", (7, 38, 6, 24, 24, 48, 34, 16, 70, 16)): s.column_dimensions[col].width = wd
for row in s.iter_rows():
    for c in row: c.alignment = Alignment(wrap_text=True, vertical="top")
s.freeze_panes = "A2"; wb.save(FAB / f"{N}-bom.xlsx")

with zipfile.ZipFile(FAB / f"{N}-gerbers.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(G.iterdir()): z.write(p, p.name)
print(f"{len(rows)} BOM lines, {len(fitted)} placed parts ({len(fitted) - len(bottom)} top, {len(bottom)} bottom), {len(list(G.iterdir()))} files in the Gerber zip")
