"""Check proposed logical pin mapping. This does not test copper or link performance."""
from xml.etree import ElementTree as ET
from pathlib import Path
tree = ET.parse(Path(__file__).with_name("connectivity.xml"))
net = {(n.get("ref"), n.get("pin")): group.get("name") for group in tree.findall(".//net") for n in group}
def check(ref, pin, expected):
    got = net[ref, str(pin)]
    if got != expected:
        raise ValueError(f"{ref}.{pin} has {got}, expected {expected}")

# Physical Q8 pin numbers in D+/D-, TX+/TX-, RX+/RX- order, including flipped lanes.
mapping = [(65,66,55,56,60,61,58,57,63,62), (11,12,1,2,6,7,4,3,9,8),
           (20,21,14,15,17,18), (24,25,27,28,30,31), (43,44,33,34,38,39,36,35,41,40)]
for i,pins in enumerate(mapping):
    jack = f"J{i+1}"
    c = i in (0,1,4)
    for p,sign in enumerate("+-"):
        d = f"/D{i}{sign}"
        check("U1",pins[p],d)
        for j in (["A"+str(6+p),"B"+str(6+p)] if c else [3-p]):
            check(jack,j,d)
        for side,s in enumerate("AB" if c else [""]):
            tx,rx = pins[2+4*side+p],pins[4+4*side+p]
            tp = f"/TX{i}{s}{sign}"
            rp = f"/RX{i}{s}{sign}"
            check("U1",tx,tp)
            check("U1",rx,rp)
            check(jack,("BA"[side]+str(11-p)) if c else 6-p,rp)
            cap = f"C{[1,5,9,11,13][i]+2*side+1-p}"
            check(cap,2,tp)
            check(cap,1,net[jack,s+str(2+p) if c else str(9-p)])
    if i:
        switch = f"U{i+1}"
        check(switch,1,"VBUS"+str(i))
        check(switch,5,"+5V")
        check(switch,3,f"/OC{i}")
        check("U1",[0,87,85,22,46][i],f"/OC{i}")
        check("U1",[0,88,86,23,45][i],f"/PE{i}")
        check(switch,4,("/EN" if c else "/PE")+str(i))
        if c:
            gate = "U9" if i==1 else "U12"
            check(gate,1,f"/ATT{i}")
            check(gate,2,f"/PE{i}")
            check(gate,4,f"/EN{i}")
    for v in (["A4","A9","B4","B9"] if c else [1]):
        check(jack,v,f"VBUS{i}")
    print(jack,"logical mapping OK")
for pin in ["A4","A9","B4","B9"]:
    check("J6",pin,"VBUS5")
for idx in [1,2]:
    check("J6", "AB"[idx-1]+"5", f"CC5_{idx}")
    check("U16",idx+2,f"CC5_{idx}")
print("J6 input mapping OK")
