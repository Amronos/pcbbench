# Design review

ok · scope full · 0 must change, 9 should, 5 notes

## Should

- **Silkscreen clearance** (drc: U6, U6) Reference field of U6; Polygon of U6 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: D17, U4) Reference field of D17; Polygon of U4 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: U8, C98) Polygon of U8 on F.Silkscreen; Segment of C98 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: U8, C98) Polygon of U8 on F.Silkscreen; Segment of C98 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Via is not connected or connected on only one layer** (drc: +3V3) Via [+3V3] on F.Cu - B.Cu Fix: Remove the stub, or route it to where it was going.
- **Via is not connected or connected on only one layer** (drc: +3V3) Via [+3V3] on F.Cu - B.Cu Fix: Remove the stub, or route it to where it was going.
- **Via is not connected or connected on only one layer** (drc: +3V3) Via [+3V3] on F.Cu - B.Cu Fix: Remove the stub, or route it to where it was going.
- **Via is not connected or connected on only one layer** (drc: +3V3) Via [+3V3] on F.Cu - B.Cu Fix: Remove the stub, or route it to where it was going.
- **The fab's limits are not in the project's DRC rules** (fab: boards/usbc-hub/usbc-hub.kicad_dru) DRC does not check the board against the fab: tracks, holes, rings and clearances the fab cannot make pass unseen. Fix: Call fab_profile with action "drc" (the Fab panel's Write): it writes the fab's section and keeps every rule of the project's own.

## Notes

- **No Gerber and drill files in mfg/ yet** (outputs) A buy thread exports them when it orders; nothing to check before. Fix: Export Gerbers and drill files into mfg/<date>/ (kicad-cli pcb export gerbers / drill).
- **C1, C6 (CC0805KKX7R9BB225) is an extended part of the fab's stock** (bom: C1, C6) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C2, C5, C7, C10, C14, C19, C22, C23, C39, C40, C41, C43, C48, C49, C50, C51, C52, C53, C54, C55, C58, C59, C60, C61, C62, C63, C64, C65, C66, C72, C73, C76, C78, C80, C83, C85, C87, C91, C93, C97, C99 (GRM155R71H104KE14D) is an extended part of the fab's stock** (bom: C2, C5, C7, C10) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C3, C4, C8, C9 (GRM1555C1H331JA01D) is an extended part of the fab's stock** (bom: C3, C4, C8, C9) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C11, C16 (GRM155R71H332KA01D) is an extended part of the fab's stock** (bom: C11, C16) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).

## Not checked

- Fab options and board size: the board has no fab file (<name>.fab.json) to check
- BOM stock: lookup pending for C12, C13, C17, C18, C44, C45; C15, C20, C21; C24, C31, C35; C25, C26, C27, C28; C29, C92, C98; C30, C32, C33, C34, C36, C37; C38; C42, C57, C68, C69; C46, C47; C56, C67; C70, C71, C74, C75, C81, C82, C88, C89, C94, C95; C77, C79, C84, C86, C90, C96
