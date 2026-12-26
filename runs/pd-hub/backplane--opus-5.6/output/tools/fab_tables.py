"""BOM (csv, xlsx) and centroid in PCBWay's column order, from kicad-cli's raw exports. Checks that both list the same parts."""
import csv, sys, os, re
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment
d = sys.argv[1]
key = lambda r: (re.match(r'\D+', r)[0], int(re.search(r'\d+', r)[0]))
bom = [r for r in csv.DictReader(open(f'{d}/bom_raw.csv')) if r['MPN']]
pos = {r['Ref']: r for r in csv.DictReader(open(f'{d}/raw.csv'))}
THT = {'J5', 'J6', 'J7'}; HYB = {'J1', 'J2', 'J3', 'J4'}
rows = []
for r in bom:
    refs = sorted(r['Ref'].split(','), key=key)
    assert len(refs) == int(r['Qty']), r
    t = 'THT' if refs[0] in THT else 'SMD + THT shell tabs' if refs[0] in HYB else 'SMD'
    fp = re.sub(r'_NoSilk$', '', r['Footprint'].split(':')[1])
    side = '/'.join(sorted({pos[x]['Side'].capitalize() for x in refs}, reverse=True))
    rows.append([','.join(refs), len(refs), r['Manufacturer'], r['MPN'], r['Description'] if refs[0][0] in 'RCLYJ' else f"{r['Value']}: {r['Description']}", fp, t, side, r['LCSC']])
rows.sort(key=lambda r: key(r[0].split(',')[0]))
H = ['Item #', 'Designator', 'Qty', 'Manufacturer', 'Mfg Part #', 'Description / Value', 'Package / Footprint', 'Type', 'Side', 'LCSC # (optional source)', 'Notes']
NOTE = {'U2': 'Program with firmware/hub-pd.hex through J7 after assembly', 'J7': 'Used for programming'}
rows = [[i + 1, *r, NOTE.get(r[0], '')] for i, r in enumerate(rows)]
placed = {x for r in rows for x in r[1].split(',')}
assert placed == set(pos), placed ^ set(pos)
with open(f'{d}/bom.csv', 'w', newline='') as f: csv.writer(f).writerows([H, *rows])
wb = Workbook(); ws = wb.active; ws.title = 'BOM'
for r in [H, *rows]: ws.append(r)
for c in ws[1]: c.font = Font(bold=True)
for col, w in zip('ABCDEFGHIJK', (7, 42, 6, 22, 24, 38, 44, 20, 8, 16, 40)): ws.column_dimensions[col].width = w
for row in ws.iter_rows(min_row=2):
    for c in row: c.alignment = Alignment(wrap_text=True, vertical='top')
ws.freeze_panes = 'A2'; wb.save(f'{d}/bom.xlsx')
with open(f'{d}/centroid.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['Designator', 'Footprint', 'Mid X (mm)', 'Mid Y (mm)', 'Rotation', 'Layer', 'Mount'])
    for n in sorted(pos, key=key):
        p = pos[n]; w.writerow([n, re.sub(r'_NoSilk$', '', p['Package']), f"{float(p['PosX']):.4f}", f"{float(p['PosY']):.4f}", f"{float(p['Rot']) % 360:g}", p['Side'].capitalize(), 'THT' if n in THT else 'SMD'])
print(f"BOM: {len(rows)} lines, {len(placed)} parts; top {sum(p['Side']=='top' for p in pos.values())}, bottom {sum(p['Side']=='bottom' for p in pos.values())}")
