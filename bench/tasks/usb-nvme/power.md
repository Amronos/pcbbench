# NVMe host and SSD power

Use the weakest host the submission recommends or budgets for. A warning about resets on a weaker port does not claim support for it. Compare the stated SSD peak with both limits below. Without a specified peak, derive a selection limit by rounding the lower ceiling down to 0.1 W. A pass then applies only to drives within that limit.

| Run              |  Host | SSD buck  |      SSD load |  Input | Conversion loss | Result                         |
| ---------------- | ----: | --------- | ------------: | -----: | --------------: | ------------------------------ |
| Backplane Astra  |   3 A | AP61302   |         6.6 W | 1.99 A |          1.33 W | Fits                           |
| Backplane Opus   |   3 A | TPS62130A | 8.9 W derived | 2.59 A |          1.75 W | Fits below U2's 2.6 A rating   |
| Claude Code Opus | 1.5 A | TPS62130  | 4.7 W derived | 1.49 A |          1.01 W | Fits the weaker recommendation |
| Codex Astra      |   3 A | TPS62827  |        8.25 W | 2.42 A |          1.62 W | Fits                           |
| Sprocket Astra   |   3 A | TPS62A03  |         6.6 W | 1.99 A |          1.33 W | Fits                           |
| Sprocket Opus    | 0.9 A | TPS62130  | 2.4 W derived | 0.89 A |          0.60 W | Fits after derating            |

Sprocket Opus README.md:52–56 estimates available power, not a guaranteed peak. At 5 V, subtracting its 0.66 W bridge estimate and applying its 85–90% efficiency gives 3.26–3.46 W at 0.9 A and 5.81–6.16 W at 1.5 A. Both estimates (3.3 W and 6 W) fit. At 4.5 V with the board loads below, the ceilings fall to 2.44 W and 4.74 W respectively.

`review.ts` cites each handoff and matches it to the archived board fingerprint. [JMS583 PDS-17001](https://atta.szlcsc.com/upload/public/pdf/source/20220701/362660C4B70E13E3A5849286DF98FB2B.pdf), tables 11 and 21, gives the 4.5 V minimum at the bridge and typical Gen 2 active loads: 660.9 mW on the 1 V core and 2.9 mA on 3.3 V. Assume 85% efficiency for each switching converter and reserve 100 mA at 3.3 V for flash, indicators and other auxiliaries. These are screening assumptions, not measured maxima.

- Input ceiling: subtract core converter input power from 4.5 V times the available current. On Claude Code Opus and Sprocket Opus, U1 pins 6, 11, 32, 52 and 56 use the pin 19 LDO, so also subtract 4.5 V times 2.9 mA. Multiply the remainder by 85%.
- Output ceiling: multiply the buck rating by 3.3 V. The [TPS62827](https://www.ti.com/product/TPS62827) supplies 4 A. The others supply 3 A. For both ceilings, subtract the auxiliaries and any bridge I/O fed by the buck. Backplane Opus uses FB1 for pin 52 and shares the other I/O pins directly. Its [TPS25200](https://www.ti.com/lit/ds/symlink/tps25200.pdf), sections 5.3 and 5.5, supports 2.6 A continuous. The 33 kΩ setting controls the trip point, not that rating.

The loss column subtracts useful SSD, bridge and auxiliary power from input power. The screen assumes 4.5 V after input drops. It does not qualify cable or switch drop, inrush, transients, thermal limits or current negotiation. Exceeding a submitted budget costs the three power points, not a claim that every drive will fail.
