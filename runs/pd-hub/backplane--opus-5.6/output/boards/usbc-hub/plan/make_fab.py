#!/usr/bin/env python3
"""Rebuild fab/ from the saved KiCad files. Run from anywhere; needs kicad-cli on PATH."""
import csv, json, os, re, shutil, subprocess, zipfile
from pathlib import Path
R = Path(__file__).resolve().parents[3]
B = R / 'boards/usbc-hub/usbc-hub.kicad_pcb'; S = B.with_suffix('.kicad_sch'); F = R / 'fab'; G = F / 'gerbers'
W = Path(os.environ.get('TMPDIR', '/tmp')) / 'usbc-hub-fab'; W.mkdir(exist_ok=True)
def k(*a): subprocess.run(['kicad-cli', *map(str, a)], check=True, stdout=subprocess.DEVNULL)
G.mkdir(parents=True, exist_ok=True)
for f in G.iterdir(): f.unlink()
CU = ['F.Cu', 'In1.Cu', 'In2.Cu', 'In3.Cu', 'In4.Cu', 'B.Cu']
k('pcb', 'export', 'gerbers', '-o', G, '--layers', ','.join(CU + ['F.Paste', 'B.Paste', 'F.SilkS', 'B.SilkS', 'F.Mask', 'B.Mask', 'Edge.Cuts']), '--subtract-soldermask', '--precision', '6', B)
k('pcb', 'export', 'drill', '-o', G, '--format', 'excellon', '--excellon-units', 'mm', '--excellon-separate-th', '--drill-origin', 'absolute', '--generate-map', '--map-format', 'gerberx2', B)
with zipfile.ZipFile(F / 'usbc-hub-gerbers.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(G.iterdir()): z.write(f, f.name)
    z.write(F / 'PCBWAY-NOTES.txt', 'PCBWAY-NOTES.txt')  # stack, impedance, via filling
k('pcb', 'export', 'ipcd356', '-o', F / 'usbc-hub-netlist.d356', B)
# parts from the schematic netlist
k('sch', 'export', 'netlist', '-o', W / 'n.net', S)
t = (W / 'n.net').read_text(); parts = {}
for m in re.split(r'\n\s*\(comp\b', t[t.index('(components'):t.index('(libparts')])[1:]:
    g = lambda key: re.search(r'\(%s "([^"]*)"' % key, m)[1]
    parts[g('ref')] = dict(value=g('value'), fp=g('footprint').split(':')[1], **{a: b for a, b in re.findall(r'\(field\s+\(name "([^"]+)"\)\s*"([^"]*)"\)', m)})
fit = {r: p for r, p in parts.items() if p.get('MPN') not in ('N/A', None, '')}
THT = {'J5', 'J6'}; HYB = {'J1', 'J2', 'J3', 'J4'}
nat = lambda r: (re.match(r'\D+', r)[0], int(re.search(r'\d+', r)[0]))
rows = {}
for r in sorted(fit, key=nat): rows.setdefault(fit[r]['MPN'], []).append(r)
head = ['Item', 'Designator', 'Qty', 'Manufacturer', 'Mfg Part #', 'Description / Value', 'Package/Footprint', 'Type', 'LCSC # (reference)', 'Notes']
bom = []
for i, (mpn, rs) in enumerate(sorted(rows.items(), key=lambda x: nat(x[1][0])), 1):
    p = fit[rs[0]]
    bom.append([i, ', '.join(rs), len(rs), p.get('Manufacturer', ''), mpn, ' / '.join(dict.fromkeys(fit[r]['value'] for r in rs)), p['fp'],
                'THT' if rs[0] in THT else 'SMD + through-hole tabs' if rs[0] in HYB else 'SMD', p.get('LCSC', ''),
                'No substitution' if rs[0][0] in 'UJQ' or rs[0] in ('L1', 'L2', 'D1', 'D9', 'R3', 'Y1') else 'Equivalent of same value, tolerance, rating and package allowed'])
with open(F / 'usbc-hub-bom.csv', 'w', newline='') as f: csv.writer(f).writerows([head] + bom)
k('pcb', 'export', 'pos', '-o', W / 'pos.csv', '--format', 'csv', '--units', 'mm', '--side', 'both', B)
pos = list(csv.DictReader(open(W / 'pos.csv'))); out = []
for p in pos:
    if p['Ref'] in fit or p['Ref'].startswith('FID'):
        out.append([p['Ref'], fit.get(p['Ref'], {}).get('MPN', 'Fiducial, no part'), p['Package'], f"{float(p['PosX']):.3f}", f"{float(p['PosY']):.3f}", p['Side'].capitalize(), f"{float(p['Rot']):.1f}"])
missing = set(fit) - {o[0] for o in out}
with open(F / 'usbc-hub-centroid.csv', 'w', newline='') as f:
    csv.writer(f).writerows([['Designator', 'Mfg Part #', 'Footprint', 'Mid X (mm)', 'Mid Y (mm)', 'Layer', 'Rotation (deg)']] + sorted(out, key=lambda o: nat(o[0])))
k('sch', 'export', 'pdf', '-o', F / 'usbc-hub-schematic.pdf', S)
import assembly_pdf; assembly_pdf.make(B, F / 'usbc-hub-assembly-top.pdf', skip=set(parts) - set(fit))
k('pcb', 'export', 'step', '-o', F / 'usbc-hub.step', '--force', '--subst-models', B)
hexf = R / 'firmware/build/usbc-hub.hex'
if hexf.exists():
    for e in ('hex', 'bin'): shutil.copy(hexf.with_suffix('.' + e), F / f'usbc-hub-firmware.{e}')
print('fitted', len(fit), 'lines', len(bom), 'placed', len(out), 'missing from centroid', missing)
