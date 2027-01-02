# USB entry layout, 5 points

All three tasks put a USB cable in the user's hands. Long connections at the cable entry add inductance. Fast changes in common-mode or discharge current can then produce larger voltage excursions.

- **3 points, connector grounds.** Score the fraction of USB-A, USB-C and Micro-B ground contacts with local copper to a same-net fill extending beyond 6 mm from the contact. Allow direct pours, plated contacts and vias. Shell bonding depends on the enclosure and is excluded.
- **2 points, clamp layout.** Score the fraction of connected USB data nets per port that reach a fitted external ESD input over local copper. Every ground pin of that device must also reach extended fill locally. Count a shared Type-C D+ or D- net once, but check both contacts. Include SuperSpeed TX and RX in both orientations. Exclude unused pins, CC, SBU and VBUS.

Local means pad and via centers, track endpoints and arc midpoints within 3 mm for ground or 10 mm for a data connection. These review radii allow a short ground escape and room for a connector breakout. They are not path lengths or compliance limits.

**Absent protection fails.** Start at the connector, not the list of clamps. A bridge, mux, series component, unfitted diode or TVS on another net does not protect the connector-side data net for this check. A known device with the wrong pin, an open trace or a remote return also fails. An unfamiliar diode or ESD candidate on the data net needs a pinout review. Missing saved fill evidence or no identifiable data port also gives `unverified`, worth zero. A confirmed failure on another net still fails the check. Only verified nets earn partial credit.

## Pinout evidence

- TI [TPD4E02B04](https://www.ti.com/lit/ds/symlink/tpd4e02b04.pdf) and [TPD4E05U06](https://www.ti.com/lit/ds/symlink/tpd4e05u06.pdf), DQA pin functions: inputs 1, 2, 4, 5 and grounds 3, 8. Pins 6, 7, 9, 10 are NC. A trace can cross them but must reach an active pin.
- TI [TPD2E2U06](https://www.ti.com/lit/ds/symlink/tpd2e2u06.pdf), §5, DRL: inputs 3 and 5, ground 4. Pins 1 and 2 are NC. DCK has a different pinout.
- ST [USBLC6-2SC6](https://www.st.com/resource/en/datasheet/usblc6-2.pdf), functional diagram and §2.3: either end of each channel (1/6, 3/4) can face the connector. Pin 2 is ground and 5 is VBUS.
- Nexperia [PESD5V0X1UALD](https://assets.nexperia.com/documents/data-sheet/PESD5V0X1UALD.pdf), table 2: one unidirectional diode per line, cathode 1 to signal and anode 2 to ground.

## Audit of submitted boards

Each cell counts passing port/net combinations over all connected data lines. The seven zeros had no external data clamp. All eleven other boards assigned every data line to a known protection input. Three missed the local copper screen.

| Run                        | PD hub | RP2350 devboard | USB NVMe |
| -------------------------- | -----: | --------------: | -------: |
| `backplane--gpt-6.3-astra` |   0/42 |             0/2 |     0/10 |
| `backplane--opus-5.6`      |  42/42 |             2/2 |     6/10 |
| `claude-code--opus-5.6`    |  40/42 |             2/2 |     2/10 |
| `codex--gpt-6.3-astra`     |   0/42 |             2/2 |     0/10 |
| `sprocket--gpt-6.3-astra`  |   0/42 |             2/2 |     0/10 |
| `sprocket--opus-5.6`       |  42/42 |             2/2 |    10/10 |

- On the Claude Code hub, J5.2 and J6.2 miss the local path to D18 and D20 respectively.
- On the Backplane Opus adapter, D3 misses the ground screen and J1.B10/B11 miss the local path to D2. On the Claude Code adapter, D1 and D2 miss the ground screen.
- The protected hubs and adapters use TPD4E02B04 arrays, with TPD4E05U06 or TPD2E2U06 on some USB 2.0 pairs. The Codex devboard uses two PESD5V0X1UALD diodes. The other protected devboards use USBLC6-2SC6. VBUS-only ESDA25P35-1U1M, TVS2200, PTVS5V0S1UR and SMF5.0A devices earn no data-line credit.

The three calibration boards are separate from the submissions. Both Raspberry Pi Minimal designs (Micro-B J1) and Olimex BB48 (USB-C1) pass connector grounding but score 0/2 data lines. Their 27 Ω series resistors are not external clamps.

## Physical tests

The copper graph assumes through vias and saved fills. It cannot establish plane continuity beyond the landing, current division, signal integrity or system immunity. Check working voltage and capacitance against the interface separately. Test the assembled product for IEC 61000-4-2 contact and air discharge and monitor USB operation and recovery. A component rating or a passing layout score is not a system test result.
