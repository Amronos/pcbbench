"""Export the checked-in KiCad project, not an intermediate route."""
import csv
from pathlib import Path
from subprocess import run
from zipfile import ZipFile, ZIP_DEFLATED

fab=Path('fab')
gerber=fab/'gerber'
gerber.mkdir(exist_ok=True,parents=True)

def export(kind,filename,*args,sch=False):
    source='sch' if sch else 'pcb'
    run(['kicad-cli',source,'export',kind,*args,'-o',str(filename),f'Horizon.kicad_{source}'],check=True)

export('gerbers',gerber,'--layers','F.Cu,In1.Cu,In2.Cu,In3.Cu,In4.Cu,In5.Cu,In6.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,B.Silkscreen,F.Paste,Edge.Cuts','--no-protel-ext','--subtract-soldermask','--check-zones')
export('drill',gerber,'--excellon-separate-th','--excellon-oval-format','route')
export('ipcd356',fab/'Horizon.d356')
export('stackup',fab/'Stackup.csv')
export('pdf',fab/'Assembly-top.pdf','--mode-single','--layers','F.Fab,Edge.Cuts','--scale','0')
export('pdf','docs/Schematic.pdf',sch=True)
export('png','docs/','--dpi','150',sch=True)
export('pos',fab/'Placement.csv','--units','mm','--format','csv','--exclude-bom')
export('bom',fab/'BOM.csv','--fields','Reference,QUANTITY,Value,Manufacturer,MPN,Footprint,Datasheet','--labels','Designators,Quantity,Description,Manufacturer,MPN,Footprint,Datasheet','--group-by','MPN,Footprint','--ref-delimiter',',','--ref-range-delimiter','',sch=True)
with (fab/'Placement.csv').open() as f:
    placement=[r['Ref'] for r in csv.DictReader(f)]
with (fab/'BOM.csv').open() as f:
    bom=list(csv.DictReader(f))
refs=[]
for row in bom:
    group=row['Designators'].split(',')
    assert len(group)==int(row['Quantity']) and row['MPN'] and row['Manufacturer']
    refs.extend(group)
assert sorted(refs)==sorted(placement) and len(set(refs))==len(refs)
print(len(refs),'placements,',len(bom),'order lines')
assert len(list(gerber.glob('*.gbr')))==14 and len(list(gerber.glob('*.drl')))==2
with ZipFile(fab/'Horizon-A-CAM.zip','w',ZIP_DEFLATED) as z:
    for path in sorted(gerber.iterdir()):z.write(path,path.name)
