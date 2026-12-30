import csv,re
pos={row['Ref']:row for row in csv.DictReader(open('fab/placement.csv'))}
bom=[]
for row in csv.DictReader(open('fab/BOM.csv')):
 refs=[]
 for i in row['Designator'].split(','):
  if '-' in i:
   a,b=i.split('-')
   refs += [a[0]+str(k) for k in range(int(a[1:]),int(b[1:])+1)]
  else: refs.append(i)
 assert len(refs)==int(row['Qty'])
 for ref in refs: assert pos[ref]['Val']==row['Comment'] and pos[ref]['Package']==row['Footprint'].split(':')[-1]
 bom+=refs
assert len(bom)==len(set(bom))==len(pos)==50
print('50 placements and BOM references agree')
