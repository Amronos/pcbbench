# Choosing a score for a blocked board

We held the check results fixed across 18 submissions and varied how a confirmed functional failure changes the score. The six hubs illustrate the trade-off. Two policies reserve 5 W out of 100 W, leaving at most 95 W for the laptop. A third offers the full input while drawing from it. Two designs lack a required controller image, and another is unfinished. See the [evidence for each hub](tasks/pd-hub/review.ts).

| Rule                                | 95 W hub, Sprocket + Opus | Unfinished hub | Distinct hub scores |
| ----------------------------------- | ------------------------: | -------------: | ------------------: |
| Add all earned points               |                      92.1 |            8.8 |                   6 |
| Zero on a blocker                   |                         0 |              0 |                   1 |
| Clamp at the severity limit         |                        70 |            8.8 |                   3 |
| Multiply by the severity percentage |                      64.5 |            3.1 |                   6 |

We use the multiplier because a confirmed blocker must matter, and fixing other defects should still improve a blocked design. Even a board below a hard ceiling can earn more points. The cost is that a four-point improvement on a fundamentally blocked board moves its final score by only 1.4 points. The reports show both scores and every blocker.

The percentages are policy choices, not estimates of yield. Catastrophic electrical hazards retain 10%, missing core operation 35%, and a broken major requirement 70%. Only the worst confirmed failure applies. An unresolved dependency can lose raw points but cannot trigger a multiplier. For example, the [NVMe reviews](tasks/usb-nvme/review.ts) found no verified bridge boot across the six submissions. That does not prove that the bridges cannot boot. All four rules give identical results on boards without confirmed blockers.

After building the site, run `nix develop -c bun site/scripts/compare-scores.ts`. The script reads `site/dist/scores.json` and also compares a hypothetical four-point loss at each severity. It does not change any submission. The [reference tests](calibration/README.md) assess defect detection on a subset of the RP2350 checks, not the accuracy of these percentages.

## Evidence boundaries

Recordings suggested which problems to investigate. The grader uses the design files, saved measurements and cited reviews of the submissions. A missing or mismatched review leaves the corresponding questions open. Review the device mappings and cited files before applying findings to new revisions.

The EMC points screen USB return continuity, clamp placement, local discharge paths and switch-node extent. These geometry thresholds are not regulatory limits. They do not measure emissions, immunity, cable currents, enclosure behavior or radio compliance. The [load-step simulation](simulation/README.md) also stays outside the score: capacitor derating changes the simulated minima by as much as or more than the spread between boards.
