#!/usr/bin/env python3
"""Regenerates everything in fab/ from the KiCad project. Stops on any ERC/DRC error. Run: python3 fab/export.py"""
import csv, json, os, re, shutil, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
F = os.path.dirname(os.path.abspath(__file__)); N = 'rp2350-devboard'
D = os.path.join(F, '..', 'boards', N, N); SCH, PCB = D + '.kicad_sch', D + '.kicad_pcb'
def k(*a):
    r = subprocess.run(['kicad-cli', *a], capture_output=True, text=True)
    if r.returncode: sys.exit(f"FAILED {a}\n{r.stdout}{r.stderr}")
for d in ('gerbers', 'assembly', 'reports', 'docs'):
    shutil.rmtree(f'{F}/{d}', ignore_errors=True); os.makedirs(f'{F}/{d}')
# 1. gate
with ThreadPoolExecutor(2) as ex:
    list(ex.map(lambda a: k(*a), [
        ('sch', 'erc', '--severity-all', '--format', 'report', '-o', f'{F}/reports/erc.rpt', SCH),
        ('pcb', 'drc', '--severity-all', '--schematic-parity', '--format', 'json', '-o', f'{F}/reports/drc.json', PCB)]))
d = json.load(open(f'{F}/reports/drc.json'))
bad = [v for v in d['violations'] if v['severity'] == 'error'] + d['unconnected_items'] + d['schematic_parity']
if bad or not re.search(r'Errors 0\s+Warnings 0', open(f'{F}/reports/erc.rpt').read()): sys.exit(f'ERC/DRC not clean: {bad[:3]}')
# 2. outputs
L = 'F.Cu,In1.Cu,In2.Cu,B.Cu,F.Paste,B.Paste,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts'
jobs = [
 ('pcb', 'export', 'gerbers', '-o', f'{F}/gerbers', '-l', L, '--subtract-soldermask', PCB),
 ('pcb', 'export', 'drill', '-o', f'{F}/gerbers/', '--excellon-separate-th', '--excellon-units', 'mm', '--excellon-oval-format', 'route', '--generate-map', '--map-format', 'gerberx2', PCB),
 ('pcb', 'export', 'pos', '-o', f'{F}/assembly/_pos.csv', '--format', 'csv', '--units', 'mm', '--side', 'both', '--exclude-dnp', PCB),
 ('sch', 'export', 'bom', '-o', f'{F}/assembly/_bom.csv', '--fields', 'Reference,Value,Footprint,MPN,Manufacturer,LCSC,${QUANTITY}', '--labels', 'Ref,Value,Footprint,MPN,Mfr,LCSC,Qty', '--group-by', 'MPN', '--ref-range-delimiter', '', SCH),
 ('sch', 'export', 'pdf', '-o', f'{F}/docs/{N}-schematic.pdf', SCH),
 ('pcb', 'export', 'svg', '-o', f'{F}/assembly/_top.svg', '-l', 'F.Fab,Edge.Cuts', '--mode-single', '--black-and-white', '--page-size-mode', '2', '--exclude-drawing-sheet', PCB),
 ('pcb', 'export', 'svg', '-o', f'{F}/assembly/_bottom.svg', '-l', 'B.Fab,B.SilkS,Edge.Cuts', '--mode-single', '--mirror', '--black-and-white', '--page-size-mode', '2', '--exclude-drawing-sheet', PCB),
 ('pcb', 'export', 'step', '-o', f'{F}/docs/{N}.step', '--force', '--subst-models', PCB)]
with ThreadPoolExecutor(3) as ex: list(ex.map(lambda a: k(*a), jobs))
for side in ('top', 'bottom'):  # enlarged vector drawing, board area only (needs rsvg-convert or inkscape, and gs)
    svg, pdf = f'{F}/assembly/_{side}.svg', f'{F}/assembly/{N}-assembly-{side}.pdf'
    cmd = ['rsvg-convert', '-f', 'pdf', '-z', '3', '-o', pdf, svg] if shutil.which('rsvg-convert') else ['inkscape', svg, '-o', pdf]
    subprocess.run(cmd, check=True); os.remove(svg)
    bb = subprocess.run(['gs', '-q', '-dBATCH', '-dNOPAUSE', '-sDEVICE=bbox', pdf], capture_output=True, text=True).stderr  # crop to the drawing
    x0, y0, x1, y1 = map(int, re.search(r'%%BoundingBox: (\d+) (\d+) (\d+) (\d+)', bb).groups()); m = 15
    subprocess.run(['gs', '-q', '-dBATCH', '-dNOPAUSE', '-sDEVICE=pdfwrite', f'-dDEVICEWIDTHPOINTS={x1-x0+2*m}', f'-dDEVICEHEIGHTPOINTS={y1-y0+2*m}', '-dFIXEDMEDIA',
                    '-o', pdf + '.tmp', '-c', f'<</PageOffset [{m-x0} {m-y0}]>> setpagedevice', '-f', pdf], check=True); os.replace(pdf + '.tmp', pdf)
# 3. PCBWay BOM and centroid
THT = {'J6', 'J7'}
pos = {r['Ref']: r for r in csv.DictReader(open(f'{F}/assembly/_pos.csv'))}
NOTE = {
 'U6': 'Raspberry Pi RM2. LCSC part number given; not found at DigiKey/Mouser. Antenna end flush with board edge.',
 'L1': 'POLARISED: marking dot on the pad next to the silkscreen dot (pad 1). Do not substitute.',
 'J2': 'Side-entry SMT. LCSC may be out of stock: buy from DigiKey or Mouser.',
 'J6': 'Fit on BOTTOM side, pins pointing down, solder on top. Any 1x20 2.54 mm straight male header, 6 mm pins, is acceptable.',
 'D2': 'Low stock at LCSC; also stocked by DigiKey/Mouser. Any 0603 green LED of the same polarity is acceptable.',
 'C11': 'C11/C12 decouple the RP2350 core regulator. Do not substitute with a larger package.'}
rows = [r for r in csv.DictReader(open(f'{F}/assembly/_bom.csv'))]
refs = []
with open(f'{F}/assembly/{N}-BOM-PCBWay.csv', 'w', newline='') as o:
    w = csv.writer(o); w.writerow(['Item #', 'Designator', 'Qty', 'Manufacturer', 'Mfg Part #', 'Description / Value', 'Package/Footprint', 'Type', 'LCSC Part #', 'Notes'])
    for i, r in enumerate(rows, 1):
        rs = [x for x in r['Ref'].split(',')]; refs += rs
        assert r['MPN'] and int(r['Qty']) == len(rs), r
        pk = r['Footprint'].split(',')[0].split(':')[-1].replace('_Gap0.57mm', '')
        w.writerow([i, ', '.join(rs), r['Qty'], r['Mfr'], r['MPN'], r['Value'], pk, 'Thru-hole' if rs[0] in THT else 'SMD', r['LCSC'], next((NOTE[x] for x in rs if x in NOTE), '')])
assert set(refs) == set(pos), (set(refs) ^ set(pos))
key = lambda s: (re.sub(r'\d', '', s), int(re.sub(r'\D', '', s)))
with open(f'{F}/assembly/{N}-centroid.csv', 'w', newline='') as o:
    w = csv.writer(o); w.writerow(['Designator', 'Mid X (mm)', 'Mid Y (mm)', 'Rotation', 'Layer', 'Type', 'Value', 'Footprint'])
    for r in sorted(pos, key=key):
        p = pos[r]; w.writerow([r, p['PosX'], p['PosY'], p['Rot'], p['Side'].capitalize(), 'THT' if r in THT else 'SMD', p['Val'], p['Package']])
os.remove(f'{F}/assembly/_pos.csv'); os.remove(f'{F}/assembly/_bom.csv')
with zipfile.ZipFile(f'{F}/{N}-gerbers.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir(f'{F}/gerbers')): z.write(f'{F}/gerbers/{f}', f)
print(len(refs), 'parts,', len(rows), 'BOM lines;', len(os.listdir(f'{F}/gerbers')), 'gerber/drill files')
