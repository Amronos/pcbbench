# Optional ngspice diagnostics

From the repo root with workspace dependencies installed:

```sh
nix develop .#simulation -c bun bench/simulation/run.ts
nix develop .#simulation -c bun bench/simulation/run.ts --power
nix develop .#simulation -c bun test bench/simulation
```

The first command prints [M.2 results](results.json), the second [RP2350 results](power.json). Add `--details` to either for source paths, references and extracted values. Tests rerun both snapshots with ngspice 45 from the locked Nix shell. Without ngspice, the two snapshot tests skip. Only numeric component values enter benchmark-owned circuits. Each run uses a fresh temporary directory with startup files disabled (`-n`), never submission scripts, SPICE decks or device models. No scores or run files change.

## RP2350 power and battery

[power.ts](power.ts) reads six submitted KiCad boards. Each deck contains independent tests, not a connected board model. The parser uses populated footprint values and pad nets, not routed copper or measured parts.

- **Supply:** Sum the nominal bypass capacitance between W25Q flash pins 8 and 4. Ramp a common source from 0 to 3.3 V in 1 ms through 0.2 Ω. At 2 ms draw 400 mA for 20 µs with 1 µs edges. Measure time to 2.97 V and minimum rail voltage during the pulse. The ramp, impedance and load are test choices. No converter feedback, current limit, capacitor derating or parasitics are modeled. These are not predictions of regulator startup or stability.
- **Monitor:** Trace charger BAT pin 2 through the upper resistor to an [RP2350 ADC pin](../tasks/rp2350-devboard/pins.ts), then use the fitted lower resistor and shunt capacitance. Treat the BSS8402DW switch as closed where present. Ramp from 0 to 4.2 V in 1 µs into an initially discharged filter. Measure the node at 10 ms and time to 99% of its final value. This represents connection or enable, not every ADC read. It ignores leakage, sampling current and switch timing.
- **Fast charge:** For five BQ24074 boards, check the BAT and OUT pin pairs, grounded CE and EN2, high EN1 strap or equal 10 kΩ input divider, and 10 kΩ TS bias. Use the fitted ISET resistor and BAT capacitor. [TI SLUS810N](https://www.ti.com/lit/ds/symlink/bq24074.pdf), sections 7, 8.5, 9.3.4 and 9.3.5, gives the USB500 mode, input sharing and charge equation. Use typical KISET of 890 AΩ and the low end of the USB500 limit, 450 mA. An ideal current source delivers `min(890 / Riset, 0.45 - Isystem)` amperes into a 3.7 V cell behind 0.1 Ω. System demand steps from 50 to 350 mA at 2 ms and back at 3 ms. Sample cell current at 1, 2.9 and 4 ms. This is a steady current budget with ideal sharing, not a vendor macromodel. It assumes valid USB input and fast-charge conditions, ignoring control delays, device consumption, thermal limits, taper, termination and state of charge. The BQ25185 uses different programming and has `charging: null`. No battery safety conclusion follows.

The runner halves the maximum timestep from 2 to 1 µs. It checks startup agreement within 1 µs, rail minimum and 10 ms ADC agreement within 0.1 mV, recovery to 3.3 V, and cell currents against the budget within 10 µA. The 99% crossing must agree with `ln(100) × (Rtop ∥ Rbottom) × C + 0.5 µs` within 2 µs.

All six dividers settle to 2.1 V, but their 99% times range from 2.303 to 230.259 ms. The 1 MΩ pair on `claude-code--opus-5.6` reaches only 0.381 V at 10 ms. The supply minima span 3.231 to 3.247 V. Under heavy demand all five modeled chargers deliver 100 mA because the assumed input budget binds.

## M.2 load pulse

For the site, import the snapshot at build time and match `row.runId === run.id`. Omit the diagnostic if absent. Label it "Simulated M.2 capacitor bank, common source fixture" and show `nominalUf` (µF), `nominal` and `halfCapacitance` (each `minV` and `maxV` in volts). Keep the site independent of ngspice. Regenerate the snapshot when boards, extraction or the circuit change.

### What the test isolates

How does the capacitor bank on the SSD rail respond to the **same** load pulse and source impedance? On these six boards J2 is the M.2 socket. We check that pins 2, 4, 12, 14, 16, 18, 70, 72 and 74 share a net and use pin 3 as return. We count fitted `C<number>` parts across those nets using footprint values, including regulator and bridge bypass on that same net. The parser excludes DNP and BOM-excluded parts. Net labels do not establish routed continuity.

The fixture assumes a 3.3 V source behind 30 mΩ and 50 nH, ideal return and 10 mΩ ESR plus 1 nH ESL per capacitor. At 2 µs the load rises from 0.2 to 1.7 A in 200 ns, holds for 30 µs, then falls in 200 ns. These are stress-test choices, not measured SSD or converter behavior. The second run halves all capacitances to probe sensitivity, not to predict DC bias loss.

### Results with ngspice 45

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
