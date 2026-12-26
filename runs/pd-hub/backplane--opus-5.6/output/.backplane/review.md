# Design review

ok · scope full · 0 must change, 0 should, 3 notes

## Notes

- **No Gerber and drill files in mfg/ yet** (outputs) A buy thread exports them when it orders; nothing to check before. Fix: Export Gerbers and drill files into mfg/<date>/ (kicad-cli pcb export gerbers / drill).
- **C2, C3, C46, C47 (GRM1555C1H221JA01D) is an extended part of the fab's stock** (bom: C2, C3, C46, C47) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C5, C23, C24, C25, C49 (CL31B106KBHNNNE) is an extended part of the fab's stock** (bom: C5, C23, C24, C25) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).

## Not checked

- Fab options and board size: the board has no fab file (<name>.fab.json) to check
- BOM stock: lookup pending for C7, C8, C11, C12, C16, C19, C36; C9, C13, C17, C21; C10, C14, C18, C22; C27; C29; C30, C31, C32, C33, C34, C43, C44; C35, C83, C88; C37, C61, C66, C72, C77, C115; C38, C41, C53, C57, C58, C59, C60, C62, C63, C64, C65, C67, C68, C69, C70, C71, C73, C74, C75, C76, C82, C87, C90, C91, C99, C101, C102, C110, C113, C114, C116, C117, C118, C119; C39, C40, C42, C92, C98, C103, C109; C51, C52, C79, C80, C84, C85, C93, C94, C95, C96, C104, C105, C106, C107; C55, C56
