# Design review

ok · scope full · 0 must change, 2 should, 3 notes

## Should

- **Silkscreen clipped by solder mask** (drc: U2, C3) Segment of U2 on F.Silkscreen; Pad 1 [VBUS] of C3 on F.Cu Fix: Move or shrink the silkscreen text or graphic.
- **The fab's limits are not in the project's DRC rules** (fab: boards/usbc-nvme/usbc-nvme.kicad_dru) DRC does not check the board against the fab: tracks, holes, rings and clearances the fab cannot make pass unseen. Fix: Call fab_profile with action "drc" (the Fab panel's Write): it writes the fab's section and keeps every rule of the project's own.

## Notes

- **No Gerber and drill files in mfg/ yet** (outputs) A buy thread exports them when it orders; nothing to check before. Fix: Export Gerbers and drill files into mfg/<date>/ (kicad-cli pcb export gerbers / drill).
- **C2, C7 (GRM21BR61E106KA73L) is an extended part of the fab's stock** (bom: C2, C7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C4 (GRM155R71H103KA88D) is an extended part of the fab's stock** (bom: C4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).

## Not checked

- Fab options and board size: the board has no fab file (<name>.fab.json) to check
- BOM stock: lookup pending for C5, C6, C8, C9, C41, C42; C10, C15; C30; C33, C34, C35, C36, C37, C38, C39, C40; D1, D2, D3; D4; D5; D6; H1; H2; H3; H4
