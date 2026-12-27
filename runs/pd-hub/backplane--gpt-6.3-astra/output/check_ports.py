"""Check the draft's schematic connectivity. This cannot assess PCB routing or USB compliance."""
import xml.etree.ElementTree as ET
import csv
from pathlib import Path
d = Path('fab/review')
root = ET.parse(d/'netlist.xml')
parts = {c.get('ref') for c in root.findall('.//components/comp')}
with (d/'placement-review.csv').open() as f:
    positions = {r['Ref'] for r in csv.DictReader(f)}
assert parts == positions, parts ^ positions
print(len(parts), 'matching part references')
nets = {n.get('name'): {a.get('ref')+'.'+a.get('pin') for a in n.findall('node')}
        for n in root.findall('.//nets/net')}
def check(net, *pins):
    assert nets[net] == set(pins), (net, nets[net], pins)
for i, (dp, tx, rx, cap) in enumerate([(89,91,94,1),(5,7,10,4),(14,16,19,9),(27,29,32,14),(34,36,39,18)]):
    port = '/P'+str(i) if i else '/UP'
    j = 'J'+str(i+2 if i else 1)+'.'
    mux = 'U'+str(i+3 if i else 2)+'.'
    for n, sign in enumerate('+-'):
        data = [j+b+str(6+n) for b in 'AB'] if i<3 else [j+str(3-n)]
        check(port+'_D'+sign, 'U1.'+str(dp+n), *data)
        c = 'C'+str(cap+n)
        assert {'U1.'+str(tx+n),c+'.1'} in nets.values()
        check(port+'_TX'+sign,c+'.2',mux+str(3+n) if i<3 else j+str(9-n))
        check(port+'_RX'+sign,'U1.'+str(rx+n),mux+str(7+n) if i<3 else j+str(6-n))
        if i<3:
            for k, a, b, p in [('1','A','B',15),('2','B','A',19)]:
                check(port+'_T'+k+sign,j+a+str(2+n),mux+str(p-n))
                check(port+'_R'+k+sign,j+b+str(11-n),mux+str(p-2-n))
    if i:
        sw='U'+str(i+5)+'.'
        check(port+'_CTL','U1.'+str(61-i),sw+('6' if i<3 else '4'),sw+('1' if i<3 else '3'))
        v=nets['VBUS'+str(i)]
        assert sw+('14' if i<3 else '1') in v and j+('A4' if i<3 else '1') in v
        assert v.isdisjoint(nets['+5V'])
    print(port, 'schematic topology matches draft')
