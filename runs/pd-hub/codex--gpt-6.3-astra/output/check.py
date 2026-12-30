"""Recheck Rill using KiCad 11 and Python 3. Run from the project folder."""
import csv
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

def rows(filename):
    with open(filename, newline="") as f:
        return list(csv.DictReader(f))

with TemporaryDirectory() as directory:
    file = Path(directory) / "nets.xml"
    for command in [
        ["sch", "erc", "--exit-code-violations", "-o", directory+"/erc", "Rill.kicad_sch"],
        ["pcb", "drc", "--refill-zones", "--schematic-parity", "--exit-code-violations",
         "-o", directory+"/drc", "Rill.kicad_pcb"],
        ["sch", "export", "netlist", "--format", "kicadxml", "-o", str(file), "Rill.kicad_sch"]
    ]:
        run(["kicad-cli", *command], check=True)
    doc = ET.parse(file)

components = {c.get("ref"):c.find('fields/field[@name="MPN"]').text
              for c in doc.findall("components/comp")}
placement = rows("fab/assembly/Centroid.csv")
bom = rows("fab/assembly/BOM.csv")
fitted = {}
for line in bom:
    group = line["Designators"].split(", ")
    assert len(group) == int(line["Quantity"])
    for ref in group:
        assert ref not in fitted, ref
        fitted[ref] = line["Manufacturer Part Number"]
assert len(placement) == len(components) == 175
assert components == fitted == {l["Designator"]:l["MPN"] for l in placement}
print(len(bom), "order codes and", len(components), "placements agree with schematic")
net = {(p.get("ref"), p.get("pin")):n.get("name")
       for n in doc.findall("nets/net") for p in n.findall("node")}

def pins(ref, *nums):
    return [net[ref,str(i)] for i in nums]

def pair(p, m, expected):
    assert sorted((p, m)) == sorted(expected), (p,m,expected)
    return "normal" if p == expected[0] else "inverted"

# Check actual pad numbers through both mux states. Scan each TX capacitor.
for i,base in enumerate([89,5,14,27,34]):
    jack = "J"+str(i+1)
    usb2 = pins("U1",base,base+1)
    tx = []
    for x in pins("U1",base+2,base+3):
        cap, = [ref for ref in components if ref.startswith("C") and net[ref,"1"]==x]
        assert components[cap] == "GRM155R71C104KA88D"
        tx.append(net[cap,"2"])
    rx = pins("U1",base+5,base+6)
    assert len(set(usb2 + rx + tx)) == 6
    if i < 3:
        assert usb2 == pins(jack,"A6","A7") == pins(jack,"B6","B7")
        mux = "U"+str(i+2)
        common = pins(mux,3,4,7,8) if not i else pins(mux,6,7,9,10)
        states = [(19,18,17,16),(15,14,13,12)] if not i else [(17,16,15,14),(21,20,19,18)]
        for orientation,(bank,side) in enumerate(zip(states,[("A2","A3","B11","B10"),
                                                                ("B2","B3","A11","A10")]),1):
            links = dict(zip(common, pins(mux,*bank)))
            t,r = [links[n] for n in tx],[links[n] for n in rx]
            print(jack,"CC"+str(orientation),"TX",pair(*t,pins(jack,*side[:2])),
                  "RX",pair(*r,pins(jack,*side[2:])))
        assert pins(jack,"A5","B5")==pins(mux if i else "U9",*([2,1] if i else [24,26]))
    else:
        assert usb2 == pins(jack,3,2)
        print(jack,"TX",pair(*tx,pins(jack,9,8)),"RX",pair(*rx,pins(jack,6,5)))
    if i:
        sw="U"+str(4+i)
        assert pins(sw,1,2,4,6)==["SYS5","GND",net["U1",str(61-i)],"VBUS"+str(i)]
        assert pins(sw,5)==pins("R"+str(18+2*i if i<3 else 21+i),1)
        assert net[sw,"3"] == (net[mux,"27"] if i<3 else net[sw,"4"])
    assert set(pins(jack,*(["A4","A9","B4","B9"] if i<3 else [1])))=={"VBUS"+str(i) if i else "HOST_VBUS"}
assert pins("J6","A9","B9","A5","B5")==pins("U11",1,8,7,6)
assert pins("U9",11,12,13,14,3,4)==["PD_REG"]*2+["HOST_VBUS"]*4
assert pins("U9",16,18,40,41,42)==["FLIP","USB_VALID","SEL9","SEL15","SEL20"]
print("Connector pin, lane, power switch and PD signal checks passed")
print("Static checks only. No SPI image or electrical performance verified.")
