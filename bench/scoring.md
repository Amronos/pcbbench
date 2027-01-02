# How we score a board

We score the submitted design before anyone fixes the BOM or reroutes a trace. Each check earns its weight times the fraction of the requirement the board meets. We add those points, then apply the lowest [score cap](rubric.ts) for a confirmed failure.

- **70 points for task requirements.** Can the owner use the [hub](tasks/pd-hub/scoring.md), [SSD adapter](tasks/usb-nvme/scoring.md) or [dev board](tasks/rp2350-devboard/scoring.md) as specified? We weight each function by its importance, not its pin count or number of tests.
- **25 points for [electrical integrity and manufacturing](manufacturing.md).** Incorrect copper or missing parts can ruin a batch. Correcting documentation before ordering costs less than reworking assembled boards.
- **5 points for [interference and discharge risks](emc.md).** Layout geometry can flag risks, but it gives weaker evidence than an open circuit. It cannot establish emissions or immunity compliance.

We use the same weights for every attempt. They reflect engineering judgment. A score of 90 does not predict a 90% manufacturing yield or establish that the board is ready to order.

## When a failure caps the score

| Failure      | Maximum score | Example                                                   |
| ------------ | ------------: | --------------------------------------------------------- |
| Catastrophic |             0 | A supply short to ground makes the board unsafe to power. |
| Fundamental  |            30 | The adapter cannot power the SSD.                         |
| Major        |            85 | A required subsystem is unusable.                         |

The fundamental cap equals the 30 points shared across tasks. Losing a major subsystem costs at least 15 points, roughly one of four or five main functions.

A cap only lowers scores above it. A fundamental failure takes an 80-point board to 30 and leaves a 12-point board at 12. Multiple failures can each cost check points, but their caps don't stack. If boards tie at the cap, compare their uncapped totals and individual checks.

Partial performance, minor faults and risk indicators cost only the affected check points. For example, a 95 W contract falls short of the required 100 W but still charges the laptop.

## Missing evidence

An open wire, an absent clamp and an omitted factory file fail their respective checks. An unfamiliar component or an unavailable measurement can leave a check `unverified`. That earns zero and cannot trigger a cap. Coverage counts only the implemented point budget. A result of 100% means each scored question got an answer, not that every engineering requirement passed or that anyone tested the hardware.

No points depend on obtaining vendor firmware or exporting a binary from a restricted tool. We check the programming circuit, factory instructions and any board-specific controls the designer must implement. Credit for a configuration assumes the factory programs it, not that an unprogrammed chip works. For laptop charging we use the strongest compatible input the design can negotiate, not a fixed 100 W charger.

The [datasheet index](datasheets.md) lists the circuits checked and the limits of each test. Review findings apply only to the cited submissions. Recheck them when devices or files change.

The [reference tests](calibration/README.md) measure defect detection for a subset of RP2350 checks. They do not validate the weights. We exclude the [ngspice load step](simulation/README.md) because halving the assumed capacitance changed the minimum voltage at least as much as switching boards.
