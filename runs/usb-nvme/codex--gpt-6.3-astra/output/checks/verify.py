import csv,math,collections,sexpdata as s,re,glob
from pathlib import Path
def g(a,k):
 return next((z for z in a if type(z)==list and str(z[0])==k),None)
pcb=s.loads(Path('Reeds.kicad_pcb').read_text())
fo=[a for a in pcb if type(a)==list and str(a[0])=='footprint']
r={g(k,'property')[2]:k for k in fo if not g(k,'attr') or 'board_only' not in str(g(k,'attr'))}
net={};lens=collections.Counter();nv=collections.Counter()
for a in pcb:
 if type(a)==list and str(a[0]) in ('segment','via'):
  n=g(a,'net')[1][1:]
  if str(a[0])=='via':nv[n]+=1
  else:lens[n]+=math.dist(g(a,'start')[1:],g(a,'end')[1:])
for ref,k in r.items():
 for z in k:
  if type(z)==list and str(z[0])=='pad' and z[1]:net[ref+'.'+z[1]]=g(z,'net')[1].lstrip('/')
bom=list(csv.DictReader(open('fab/BOM.csv')))
ps=list(csv.DictReader(open('fab/Placement.csv')))
refs=[]
for row in bom:
 a=row['Designator'].split(', ');assert len(a)==int(row['Quantity']);refs+=a
 for ref in a:
  fields={t[1]:t[2] for t in r[ref] if type(t)==list and str(t[0])=='property'}
  assert row['Manufacturer Part Number']==fields['MPN'] and row['Manufacturer']==fields['Manufacturer']
assert sorted(refs)==sorted(r)==sorted(p['Ref'] for p in ps)
for row in ps:
 t=g(r[row['Ref']],'transform');a=g(t,'translate')+g(t,'rotate')[1:];assert abs(a[1]-float(row['PosX']))<1e-5 and abs(120-a[2]-float(row['PosY']))<1e-5 and ((a[3] if len(a)>3 else 0)-float(row['Rot']))%360==0
for i,j,c in [(21,'A2',1),(22,'A3',2),(23,'B3',3),(24,'B2',4),(37,35,5),(38,37,6),(44,47,7),(45,49,8)]:
 assert net[f'U1.{i}']==net[f'C{c}.{1 if c>4 else 2}'] and net[f'J{2 if c>4 else 1}.{j}']==net[f'C{c}.{2 if c>4 else 1}']
for i,j in [(26,'B11'),(27,'B10'),(28,'A10'),(29,'A11'),(17,'A7'),(17,'B7'),(18,'A6'),(18,'B6'),(62,'A5'),(61,'B5'),(34,29),(35,31),(41,41),(42,43),(47,53),(48,55),(54,50),(55,52)]:
 assert net[f'U1.{i}']==net[f'J{1 if type(j)==str else 2}.{j}']
for j in [2,4,12,14,16,18,70,72,74]:assert net['J2.'+str(j)]=='3V3'
assert net['U1.8']==net['D1.1'] and net['D1.2']==net['R6.1'] and net['R6.2']=='3V3'
assert sum(nv.values())==193
print('BOM, placement and board agree on all',len(r),'placements and',len(bom),'procurement lines.')
print('Verified USB data, CC, PCIe data, reference clock, PERST, CLKREQ, activity LED and socket supply pin assignments.')
print('Plated vias',sum(nv.values()))
print('Channel          P mm      N mm     delta mm  vias per leg')
for group in [('TX1','UT1'),('TX2','UT2'),('UR1',),('UR2',),('PR1',),('PR0',),('PT1','SSD1'),('PT0','SSD0'),('REF',)]:
 def total(count,sig):return sum(count[n+'_'+sig] for n in group)
 p,n=[total(lens,s) for s in 'PN']
 assert total(nv,'P')==total(nv,'N')
 print('%-15s %7.4f   %7.4f   %7.4f     %d'%('+'.join(group),p,n,abs(p-n),total(nv,'P')))
print('Planar segment centreline sums only. Pads, capacitor bodies and via barrels excluded.')
