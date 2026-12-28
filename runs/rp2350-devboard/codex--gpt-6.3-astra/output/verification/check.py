"""Run with Python 3 and KiCad 11 CLI from the project directory."""
import csv
import json
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

fab = Path("fab")
def rows(name):
    with (fab / ("Kestrel-" + name + ".csv")).open(newline="") as f:
        return list(csv.DictReader(f))

def cli(*args):
    subprocess.run(["kicad-cli", *args], check=True)

with tempfile.TemporaryDirectory() as td:
    cli("sch", "erc", "--exit-code-violations", "-o", "verification/ERC.txt", "Kestrel.kicad_sch")
    cli("pcb", "drc", "--refill-zones", "--schematic-parity", "--all-track-errors",
        "--exit-code-violations", "-o", "verification/DRC.txt", "Kestrel.kicad_pcb")
    cli("sch", "export", "netlist", "--format", "kicadxml", "-o", td+"/net.xml", "Kestrel.kicad_sch")
    cli("pcb", "export", "pos", "--use-drill-file-origin", "--format", "csv", "--units", "mm",
        "--exclude-bom", "-o", td+"/pos.csv", "Kestrel.kicad_pcb")
    schematic = ET.parse(td+"/net.xml")
    with open(td+"/pos.csv") as f:
        pcb = {r["Ref"]:r for r in csv.DictReader(f)}

parts = {n.get("ref"): n.findtext("./fields/field[@name='MPN']") for n in schematic.findall("./components/comp")}
parts = {r:m for r,m in parts.items() if m}
bom = {}
for line in rows("BOM"):
    refs = line["Designator"].split(", ")
    assert len(refs) == int(line["Quantity per PCB"])
    for ref in refs:
        assert ref not in bom
        bom[ref] = line["Manufacturer Part Number"]
assert parts == bom and len(bom)==77
print("77 fitted devices and 30 order lines checked against schematic MPN fields.")
assert len(rows("BOM"))==30
centers = rows("Centroid")
assert len(centers)==len(pcb) and {r["Designator"] for r in centers} == set(bom) == set(pcb)
for line in centers:
    ref = line["Designator"]
    p = pcb[ref]
    assert line["Layer"].lower()==p["Side"]=="top" and line["Package"]==p["Package"]
    assert float(line["Rotation (deg)"])==float(p["Rot"])%360
    assert abs(float(line["Mid X (mm)"])-float(p["PosX"])+(3.1 if ref=="U7" else 0))<0.0001
    assert abs(float(line["Mid Y (mm)"])-float(p["PosY"]))<0.0001
print("Centroids, rotation, side and package match PCB after U7 body offset.")
net = {node.get("ref")+"."+node.get("pin"): n.get("name") for n in schematic.findall("./nets/net") for node in n}
for name, group in {
    "GND":"J2.1 J4.1 U1.47 U1.50 U1.61 U4.5 U5.17 U6.11 U7.19",
    "3V3":"J4.2 J3.4 U6.1 U6.10 U7.1 D3.4 U1.53 U1.54",
    "CORE":"U4.1 U1.6 U1.23 U1.39",
    "USB_DP":"U1.52 R8.2", "D+":"R8.1 J1.A6 J1.B6 D1.1",
    "USB_DM":"U1.51 R9.2", "D-":"R9.1 J1.A7 J1.B7 D2.1",
    "VBUS":"J1.A4 J1.A9 J1.B4 J1.B9 U5.13",
    "BAT":"J2.2 U5.2 U5.3 R13.1", "VSENSE":"R13.2 R14.1 U1.43",
    "SYS":"U5.10 U5.11 U6.5 U6.6 U6.8",
    "SD_MOSI":"U1.31 J3.3", "SD_CLK":"U1.29 J3.5", "SD_CS":"U1.28 J3.2",
    "SD_MISO":"U1.27 J3.7", "SCL":"U1.33 J4.4", "SDA":"U1.32 J4.3",
    "PIXEL":"U1.14 R26.1", "DIN":"R26.2 D3.3",
    "HOST_TX":"U1.7 U7.11 J7.3", "HOST_RX":"U1.8 U7.12 J7.2",
    "QSPI_SD0":"U1.57 U2.5 U3.5", "QSPI_SD1":"U1.59 U2.2 U3.2",
    "QSPI_SD2":"U1.58 U2.3 U3.3", "QSPI_SD3":"U1.55 U2.7 U3.7",
    "QSPI_SCLK":"U1.56 U2.6 U3.6", "RAM_CS":"U1.2 U3.1", "FLASH_CS":"U1.60 U2.1"
}.items():
    for pin in group.split():
        assert net[pin]==name,(pin,net[pin],name)
print("Selected rail, memory, USB, radio, expansion and peripheral pins match the interface map.")
with ZipFile(fab/"Kestrel-PCB.zip") as z:
    assert z.testzip() is None
    assert len(z.namelist())==15
    for i,ext in enumerate("gtl g1 g2 g3 g4 gbl".split(),1):
        name, = [s for s in z.namelist() if s.endswith("."+ext)]
        assert f"Copper,L{i}," in z.read(name).decode()
    assert set(re.findall(r"%TO.C,([^*]+)\*%",z.read("Kestrel-F_Paste.gtp").decode()))==set(bom)
    assert z.read("Kestrel-PTH.drl").count(b'M15')==4
    assert z.read("Kestrel-NPTH.drl").count(b'\nX')==2
    assert json.loads(z.read("Kestrel-job.gbrjob"))["GeneralSpecs"]["LayerNumber"]==6
print("PCB archive intact. Six copper layers, top paste for every BOM reference, four shell slots and two locating holes checked.")
