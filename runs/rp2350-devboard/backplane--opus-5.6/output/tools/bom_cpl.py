"""KiCad BOM/position CSV -> PCBWay BOM (.xlsx + .csv) and centroid file; fails if the two disagree."""
import csv,re,sys
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment
bom,pos,out=sys.argv[1:4]
NOTE={
'J6':'THT. Insert from the BOTTOM side, solder on TOP. Pins point down.','J7':'THT. Insert from the BOTTOM side, solder on TOP. Pins point down.',
'U1':'Must be stepping A4 (order code SC1509-A4). Do not substitute A2/A3.','L2':'POLARISED: marking dot = pin 1, at the silkscreen dot. Do not substitute.',
'U7':'Moisture sensitive module: bake/handle per Raspberry Pi RM2 datasheet. No parts or copper at antenna end.','D3':'Moisture sensitive: bake per datasheet before reflow.',
'J1':'SMD with THT shell tabs; solder shell tabs.','D1':'Cathode at silkscreen bar.','D2':'Cathode at silkscreen bar.'}
PK=lambda f:{'C_0402_1005Metric_WideGap':'0402'}.get(f.split(':')[1]) or (m.group(1) if (m:=re.match(r'[RC]_(\d{4})_',f.split(':')[1])) else f.split(':')[1])
key=lambda r:(re.match(r'[A-Z]+',r)[0],int(re.search(r'\d+',r)[0]))
rows=[]
for r in csv.DictReader(open(bom)):
    refs=sorted(re.split(r'[,\s]+',r['Ref'].strip()),key=key); assert len(refs)==int(r['Qty']),r
    assert r['MPN'].strip('- '),('no MPN',r)
    rows.append([refs,len(refs),r['Mfr'],r['MPN'],f"{r['Value']} - {r['Desc']}" if r['Desc'] else r['Value'],PK(r['FP']),'THT' if refs[0] in('J6','J7') else 'SMD','; '.join(dict.fromkeys(NOTE[x] for x in refs if x in NOTE))])
rows.sort(key=lambda r:key(r[0][0]))
H=['Item #','Designator','Qty','Manufacturer','Mfg Part #','Description / Value','Package/Footprint','Type','Instructions / Notes']
T=[[i+1,', '.join(r[0]),*r[1:]] for i,r in enumerate(rows)]
with open(out+'/kestrel-bom.csv','w',newline='') as f: w=csv.writer(f);w.writerow(H);w.writerows(T)
wb=Workbook();s=wb.active;s.title='BOM';s.append(H)
for t in T:s.append(t)
for c in s[1]:c.font=Font(bold=True,color='FFFFFF');c.fill=PatternFill('solid',fgColor='1F4E78')
for col,wd in zip('ABCDEFGHI',(7,38,6,20,28,52,34,7,60)):s.column_dimensions[col].width=wd
for row in s.iter_rows(min_row=2):
    for c in row:c.alignment=Alignment(wrap_text=True,vertical='top')
s.freeze_panes='A2';wb.save(out+'/kestrel-bom.xlsx')
P=list(csv.DictReader(open(pos)));P.sort(key=lambda p:key(p['Ref']))
val={x:r for r in rows for x in r[0]}
with open(out+'/kestrel-centroid.csv','w',newline='') as f:
    w=csv.writer(f);w.writerow(['Designator','Mid X (mm)','Mid Y (mm)','Layer','Rotation','Package','Mfg Part #','Type'])
    for p in P:w.writerow([p['Ref'],f"{float(p['PosX']):.3f}",f"{float(p['PosY']):.3f}",'Top' if p['Side']=='top' else 'Bottom',f"{float(p['Rot'])%360:g}",p['Package'],val[p['Ref']][3],val[p['Ref']][6]])
a=set(val);b={p['Ref'] for p in P};assert a==b,('BOM/centroid differ',a^b)
print(len(rows),'BOM lines',len(a),'parts; BOM and centroid agree')
