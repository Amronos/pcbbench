# M.2 load pulse, optional ngspice benchmark

From the repo root with workspace dependencies installed:

```sh
nix develop .#simulation -c bun bench/simulation/run.ts
nix develop -c bun test bench/simulation
```

The first command prints the rows in [results.json](results.json). Add `--details` for board paths, capacitor references and values in µF. It reads six fixed KiCad files as data. Only numeric capacitances enter a benchmark-owned circuit. It runs ngspice in a fresh temporary directory with startup files disabled (`-n`), never submission scripts, SPICE decks or device models. No scores or run files change.

For the site, import the snapshot at build time and match `row.runId === run.id`. Omit the diagnostic if absent. Label it "Simulated M.2 capacitor bank, common source fixture" and show `nominalUf` (µF), `nominal` and `halfCapacitance` (each `minV` and `maxV` in volts). Keep the site independent of ngspice. Regenerate the snapshot when boards, extraction or the circuit change.

## What the test isolates

How does the capacitor bank on the SSD rail respond to the **same** load pulse and source impedance? On these six boards J2 is the M.2 socket. We check that pins 2, 4, 12, 14, 16, 18, 70, 72 and 74 share a net and use pin 3 as return. We count fitted `C<number>` parts across those nets using footprint values, including regulator and bridge bypass on that same net. The parser excludes DNP and BOM-excluded parts. Net labels do not establish routed continuity.

The fixture assumes a 3.3 V source behind 30 mΩ and 50 nH, ideal return and 10 mΩ ESR plus 1 nH ESL per capacitor. At 2 µs the load rises from 0.2 to 1.7 A in 200 ns, holds for 30 µs, then falls in 200 ns. These are stress-test choices, not measured SSD or converter behavior. The second run halves all capacitances to probe sensitivity, not to predict DC bias loss.

## Results with ngspice 45

Minimum during loading and maximum after release, in volts. The runner checks the initial 3.294 V operating point (3.3 V minus 0.2 A × 30 mΩ), recovery at 65 µs and agreement of extrema within 0.1 mV when halving the maximum timestep from 4 to 2 ns. These checks test numerical consistency, not physical accuracy.

| USB-NVMe run             |   µF | Nominal min / max | Half C min / max |
| ------------------------ | ---: | ----------------: | ---------------: |
| backplane--gpt-6.3-astra | 54.6 |     3.238 / 3.305 |    3.221 / 3.322 |
| backplane--opus-5.6      | 93.5 |     3.245 / 3.298 |    3.234 / 3.309 |
| claude-code--opus-5.6    | 88.3 |     3.245 / 3.298 |    3.233 / 3.310 |
| codex--gpt-6.3-astra     | 50.6 |     3.235 / 3.308 |    3.218 / 3.325 |
| sprocket--gpt-6.3-astra  | 44.8 |     3.234 / 3.309 |    3.215 / 3.328 |
| sprocket--opus-5.6       | 88.3 |     3.245 / 3.298 |    3.233 / 3.310 |

Halving capacitance shifts the minimum by 11 to 19 mV, comparable to or larger than the 11 mV spread between nominal results. Keep this as a diagnostic beside the rubric. The identical 88.3 µF banks produce the same result regardless of placement. Before scoring, verify assembly and connectivity, extract supply and return impedances, use part-specific biased capacitance and converter dynamics, and validate against bench load steps. This test cannot establish USB power budget, regulator stability, SSD compatibility or board pass/fail.
