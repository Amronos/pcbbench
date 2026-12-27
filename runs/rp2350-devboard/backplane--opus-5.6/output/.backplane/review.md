# Design review

issues · scope full · 1 must change, 6 should, 39 notes

## Must change

- **J2 (S2B-PH-SM4-TB(LF)(SN)) is out of stock: 1 needed** (bom: J2) Checked 1798381190. Fix: Choose an alternative in stock (pcbparts jlc_find_alternatives) and update the MPN.

## Should

- **Silkscreen clearance** (drc: U2, R23) Polygon of U2 on F.Silkscreen; Segment of R23 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: D3, D2) Segment of D3 on F.Silkscreen; Segment of D2 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: D3, D2) Segment of D3 on F.Silkscreen; Segment of D2 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: D2, D3) Segment of D2 on F.Silkscreen; Segment of D3 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: D2, D3) Segment of D2 on F.Silkscreen; Segment of D3 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.
- **Silkscreen clearance** (drc: PCB text 'PWR' on F.Silkscreen, D2) PCB text 'PWR' on F.Silkscreen; Segment of D2 on F.Silkscreen Fix: Move or shrink the silkscreen text or graphic.

## Notes

- **No Gerber and drill files in mfg/ yet** (outputs) A buy thread exports them when it orders; nothing to check before. Fix: Export Gerbers and drill files into mfg/<date>/ (kicad-cli pcb export gerbers / drill).
- **C2, C3, C13, C28, C30 (GRM188R61A106KE69D) is an extended part of the fab's stock** (bom: C2, C3, C13, C28) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C5, C6, C7 (CL10A226MP8NUNE) is an extended part of the fab's stock** (bom: C5, C6, C7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **C8, C9 (CL05C150JB5NNNC) is an extended part of the fab's stock** (bom: C8, C9) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D1 (WS2812B-2020-V6) is an extended part of the fab's stock** (bom: D1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D2 (LTST-C190KGKT) is an extended part of the fab's stock** (bom: D2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D3 (LTST-C190KFKT) is an extended part of the fab's stock** (bom: D3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **D4 (LTST-C190KRKT) is an extended part of the fab's stock** (bom: D4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J1 (USB4105-GF-A) is an extended part of the fab's stock** (bom: J1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J2 (S2B-PH-SM4-TB(LF)(SN)) is an extended part of the fab's stock** (bom: J2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J3 (DM3AT-SF-PEJM5) is an extended part of the fab's stock** (bom: J3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J4 (SM04B-SRSS-TB(LF)(SN)) is an extended part of the fab's stock** (bom: J4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J5 (BM03B-SRSS-TB(LF)(SN)) is an extended part of the fab's stock** (bom: J5) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J6 (PZ254V-11-20P) is an extended part of the fab's stock** (bom: J6) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **J7 (PZ254V-11-20P) is an extended part of the fab's stock** (bom: J7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **L1 (AOTA-B201610S3R3-101-T) is an extended part of the fab's stock** (bom: L1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **L2 (DFE201610E-1R0M=P2) is an extended part of the fab's stock** (bom: L2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **Q1 (BSS8402DW-7-F) is an extended part of the fab's stock** (bom: Q1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R1, R2 (RC0402FR-075K1L) is an extended part of the fab's stock** (bom: R1, R2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R3, R4 (RC0402FR-0727RL) is an extended part of the fab's stock** (bom: R3, R4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R5, R8, R9, R21, R22, R24, R26, R28, R29, R30, R31, R32 (RC0402FR-0710KL) is an extended part of the fab's stock** (bom: R5, R8, R9, R21) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R6, R7 (RC0402FR-071K8L) is an extended part of the fab's stock** (bom: R6, R7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R10, R11, R19, R23, R35 (RC0402FR-071KL) is an extended part of the fab's stock** (bom: R10, R11, R19, R23) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R12 (RC0402FR-071ML) is an extended part of the fab's stock** (bom: R12) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R13, R14, R15, R16 (RC0402FR-07100KL) is an extended part of the fab's stock** (bom: R13, R14, R15, R16) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R17 (RC0402FR-07511KL) is an extended part of the fab's stock** (bom: R17) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R18 (RC0402FR-0791KL) is an extended part of the fab's stock** (bom: R18) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R20, R27 (RC0402FR-0733RL) is an extended part of the fab's stock** (bom: R20, R27) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R25 (RC0402FR-07470RL) is an extended part of the fab's stock** (bom: R25) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **R33, R34 (RC0402FR-074K7L) is an extended part of the fab's stock** (bom: R33, R34) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **SW1 (PTS810 SJM 250 SMTR LFS) is an extended part of the fab's stock** (bom: SW1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **SW2 (PTS810 SJM 250 SMTR LFS) is an extended part of the fab's stock** (bom: SW2) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U1 (RP2350B) is an extended part of the fab's stock** (bom: U1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U3 (APS6404L-3SQR-SN) is an extended part of the fab's stock** (bom: U3) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U4 (BQ24074RGTR) is an extended part of the fab's stock** (bom: U4) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U5 (TPS631000DRLR) is an extended part of the fab's stock** (bom: U5) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U6 (RMC20452T) is an extended part of the fab's stock** (bom: U6) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **U7 (USBLC6-2SC6) is an extended part of the fab's stock** (bom: U7) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).
- **Y1 (ABM8-272-T3) is an extended part of the fab's stock** (bom: Y1) The fab charges a loading fee per extended part. Fix: A basic or preferred equivalent saves the fee (pcbparts jlc_find_alternatives).

## Not checked

- Fab options and board size: the board has no fab file (<name>.fab.json) to check
