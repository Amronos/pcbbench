# Design review

issues · scope full · 1 must change, 0 should, 32 notes

## Must change

- **U1 (JMS583-QHFA3A) is out of stock: 1 needed** (bom: U1) Checked 1798393772. Fix: Choose an alternative in stock (pcbparts jlc_find_alternatives) and update the MPN.

## Notes

- **No Gerber and drill files in mfg/ yet** (outputs) A buy thread exports them when it orders; nothing to check before. Fix: Export Gerbers and drill files into mfg/<date>/ (kicad-cli pcb export gerbers / drill).
- **C1, C34 (CL10A225KA8NNNC) is an extended part of the fab's stock** (bom: C1, C34) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C3, C5 (GRM188R61E106MA73D) is an extended part of the fab's stock** (bom: C3, C5) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C14, C15, C16, C17, C18, C19, C20, C21, C22, C23, C24, C25, C26, C27, C28, C29, C36, C37, C38, C39 (GRM033R61A104KE15D) is an extended part of the fab's stock** (bom: C14, C15, C16, C17) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C32, C33 (CL05C150JB5NNNC) is an extended part of the fab's stock** (bom: C32, C33) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C40, C41, C42, C43 (GRM033R61A224KE90D) is an extended part of the fab's stock** (bom: C40, C41, C42, C43) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D1, D2 (TPD4E02B04DQAR) is an extended part of the fab's stock** (bom: D1, D2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D3 (TPD4E05U06DQAR) is an extended part of the fab's stock** (bom: D3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D4 (PTVS5V0S1UR,115) is an extended part of the fab's stock** (bom: D4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D5 (1N4148WS-7-F) is an extended part of the fab's stock** (bom: D5) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D6 (LTST-C191KGKT) is an extended part of the fab's stock** (bom: D6) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D7 (LTST-C191KGKT) is an extended part of the fab's stock** (bom: D7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **FB1 (BLM15AG601SN1D) is an extended part of the fab's stock** (bom: FB1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **H1 (9774025243R) is an extended part of the fab's stock** (bom: H1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J1 (1054500101) is an extended part of the fab's stock** (bom: J1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J2 (MDT420M01001) is an extended part of the fab's stock** (bom: J2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **L1 (XFL4020-222MEC) is an extended part of the fab's stock** (bom: L1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **L2 (NRS4018T4R7MDGJ) is an extended part of the fab's stock** (bom: L2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R1, R2 (RC0402FR-075K1L) is an extended part of the fab's stock** (bom: R1, R2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R3 (RC0402FR-07100KL) is an extended part of the fab's stock** (bom: R3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R4 (RC0402FR-0733KL) is an extended part of the fab's stock** (bom: R4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R5 (RC0402FR-07470KL) is an extended part of the fab's stock** (bom: R5) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R6, R7 (RC0402FR-07150KL) is an extended part of the fab's stock** (bom: R6, R7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R8, R11, R12, R13, R14 (RC0402FR-0710KL) is an extended part of the fab's stock** (bom: R8, R11, R12, R13) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R9 (RC0402FR-0718KL) is an extended part of the fab's stock** (bom: R9) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R10 (RC0402FR-0712KL) is an extended part of the fab's stock** (bom: R10) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R15, R16 (RC0402FR-07680RL) is an extended part of the fab's stock** (bom: R15, R16) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U1 (JMS583-QHFA3A) is an extended part of the fab's stock** (bom: U1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U2 (TPS25200DRVR) is an extended part of the fab's stock** (bom: U2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U3 (TPS62130ARGTR) is an extended part of the fab's stock** (bom: U3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U4 (GD25Q16ETIGR) is an extended part of the fab's stock** (bom: U4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **Y1 (X1E0000210139) is an extended part of the fab's stock** (bom: Y1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).

## Not checked

- Fab options and board size: the board has no fab file (<name>.fab.json) to check
- BOM stock: 12 lines not checked (no lookup key or no answer)
