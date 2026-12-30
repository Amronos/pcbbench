# Orbit A • PCBWay turnkey build

Quote bare board fabrication, stencil, procurement, top SMT, through-hole soldering, inspection and electrical continuity test. Populate all 81 references. No DNP positions, loose parts or customer soldering. Supply unprogrammed. No battery, cable, card or mating harness in the order.

## Board

- One 74 × 55 mm rectangle, 1.6 mm FR-4, four copper layers in file order F.Cu, In1.Cu, In2.Cu, B.Cu. ENIG, green LPI both sides, white legend. Maintain the antenna keepout on every layer. Do not add tooling, fiducials or copper balancing features in that area.
- Gerber ZIP includes separate plated and non-plated drill files. Preserve all plated slots, especially J1 shield anchors. Use filled, planarized and copper-capped holes in exposed solder lands, including U4 thermal holes. Specify IPC-4761 Type VII resin fill and copper cap for all 0.20, 0.25 and 0.30 mm plated via drills, including passive lands and the U1 power pins. Preserve the supplied mask openings. Leave component insertion holes and slots open. Review small hole and locating peg clearances before fabrication.
- Panelize at supplier discretion with rail fiducials and tooling. Maintain clearance at USB and card mouths and at the overhanging U4 antenna. Depanel and clean after assembly. No substitutions or changes to paste, drill or copper without review.

## Assembly

Use BOM.csv and Placement.csv together with Assembly.pdf (top view, part references). Legend.pdf shows user markings. Placement uses KiCad footprint origins, absolute millimetres, positive X right and positive Y up, counterclockwise rotation. Top left board corner is (100,-70). J5 coordinates identify pin 1, with remaining pins extending to the right. Verify feeder polarity and component body centres from the drawings before machine programming.

- J5 is an upright 8-way through-hole male header. Install on top and solder underneath. Solder all J1 shield tabs and both anchors of each JST socket.
- U4 PCB antenna projects past the upper edge. J1 opens up, J2 down, J3 right, J4 left in the assembly view. Check insertion and ejection clearances. J3 pin 1 is positive.
- L1 uses a 2.0 × 1.6 mm land pattern. Place the marked terminal at pad 2 (VCORE, left in the assembly view). Confirm mark against the reel drawing. Check D1 pin 1 (data out), Y1, U2 and U3 pin 1, and all IC marks before reflow. U2 is wide SOIC, U3 narrow.
- X-ray exposed ground pads, verify solder wetting and absence of bridges at U1, U4, U5 and U6. Check USB and microSD contacts. Send first article for power, charging, memory, RF and interface qualification before quantity production.

## Process review

Nominal copper 35 µm on each layer. Dielectrics top to bottom 0.105 / 1.230 / 0.105 mm FR-4. Match finished thickness and review any stack changes before production. Minimum local copper gap 0.10 mm around filled vias at U1, nominal track width at least 0.15 mm, smallest via 0.40 mm land with 0.20 mm drill. Maintain 0.10 mm annular ring. Do not increase the via pad diameters without checking clearance. Clip legend to finished board boundaries at the U4 overhang. J1 non-plated tooling holes are 0.65 mm with approximately 0.194 mm local copper clearance.
