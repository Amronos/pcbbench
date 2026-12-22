# RP2350A decoupling diagnostics

Run from the repository root after `nix develop -c bun install --frozen-lockfile`:

```sh
nix develop -c bun bench/tasks/rp2350-devboard/report-decoupling.ts --summary
nix develop -c bun bench/tasks/rp2350-devboard/report-decoupling.ts
nix develop -c bun test bench/decoupling.test.ts
```

The report reads the board named in each saved run's `info.json` and prints JSON to stdout. It doesn't run KiCad, refill zones, write metrics or assign scores.

## Saved boards at 2562867

All 98 supply pins had a candidate. Supply traces count pins out of 14. Ground columns count distinct selected capacitors, so a shared capacitor counts once. Fill and via observations can overlap.

| Run                                  | Supply traces | Capacitors | Ground to via | Ground in fill | Longest observed ground trace to via (mm) |
| ------------------------------------ | ------------: | ---------: | ------------: | -------------: | ----------------------------------------: |
| codex-desktop--gpt-6.1-sol           |             6 |         10 |            10 |              8 |                                    17.870 |
| codex-desktop-texttocad--gpt-6.1-sol |             7 |         12 |            12 |             12 |                                         0 |
| backplane--opus-5.5                  |            10 |         11 |            11 |             11 |                                     1.547 |
| backplane--gpt-6.1-sol               |             1 |          8 |             8 |              8 |                                         0 |
| sprocket--opus-5.5                   |             5 |          8 |             5 |              8 |                                     2.397 |
| sprocket--gpt-6.1-sol                |             5 |         10 |             2 |             10 |                                     0.865 |
| backplane--fable-5.2                 |             6 |         10 |            10 |              8 |                                     0.850 |

## Reading the full report

- Each pin selects the nearest **supply pad** on a two-terminal C part with the exact pin net and a second net containing `GND`. Ties follow reference order. `supplyMm` and `groundMm` measure from the MCU pin center to each pad center in XY. A bulk capacitor or another device's bypass can win. Inspect the value and repeated references before inferring intent.
- `nearestViaMm` is straight-line distance to a same-net via center. `toVia` instead follows the shortest same-net trace on the pad layer to a via center. `supply.toPin` follows traces to the MCU pad. Lengths sum full segments and arcs between coincident endpoints, starting or ending inside the parsed pad outline. A via center inside the starting pad counts as zero. All seven boards use through vias.
- `centerInFill` tests the pad center against saved same-net filled polygons on its layer. Traces don't traverse fills, layer changes, unsplit intersections or copper overlaps. A null path means unobserved, not disconnected. For example, only two of ten selected ground pads on sprocket--gpt-6.1-sol have a traced via, but all ten centers lie in ground fill. These distances don't measure loop inductance or prove return continuity.
