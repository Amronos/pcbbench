# Fixed-input layout benchmarks

Compare placement and routing without asking the agent to choose parts or design a circuit. These local pass/fail checks are separate from the RP2350 scores.

| Task    | Circuit                                       | Board                                | Fixed positions |
| ------- | --------------------------------------------- | ------------------------------------ | --------------- |
| `buck`  | 24 V to 5 V, 5 A synchronous converter        | 45 × 33 mm, 4 layers, 25 footprints  | J1, J2          |
| `iox32` | 32-channel I²C expander with per-channel LEDs | 68 × 34 mm, 2 layers, 119 footprints | J1–J4, H1–H4    |

## Run locally

The [pinned revision of mgwalkerjr95/ai-pcb-layout-boards](https://github.com/mgwalkerjr95/ai-pcb-layout-boards/tree/afedc4a3609ed79e24eb3a4a68dcc72a877f2152) has no repository license. Use a local checkout of that revision only if you have permission. Keep kits and derived boards outside this repo. Run from the PCBBench root with KiCad 10 `kicad-cli` on PATH.

```sh
src=/absolute/path/to/ai-pcb-layout-boards
task=buck # or iox32
work=/absolute/path/to/new-directory
nix develop -c bun bench/suite/cli.ts prepare "$task" "$work" --checkout "$src" --model NAME
# After the agent finishes:
nix develop -c python3 tools/layout/layout.py check "$task" "$src" "$work/$task.kicad_pcb"
```

Replace `NAME` with the model under test. Give the agent only `$work` and the rendered brief in `$work/prompt.md`. Isolate it from the checkout and prior solutions.

Both commands verify the input files in `<task>/start` against a pinned SHA-256 digest. `prepare` writes the prompt and copies only the KiCad project, board, rules, schematic, libraries, `design.json` and schematic PDF. Neither command fetches data, launches an agent or runs upstream judges.

## Interpret the result

`check` reads only the submitted PCB from the agent. It compares the board with the verified start, then runs KiCad in a fresh temporary project with the original schematic, libraries and rules. A pass requires no fixed-input differences, off-board origins, DRC violations (including warnings), unconnected items or parity findings after zone refill. JSON on stdout records input hashes, KiCad version, findings and raw track primitive and via counts. Exit 0 means pass, 1 means fail, 2 means a tool or input error. Compare only runs with the same KiCad build. Counts are descriptive, not quality scores.

This is a strict KiCad 10 format check. Rewriting the outline, setup or footprint graphics, even equivalently, can fail. It does not certify mechanical fit, power integrity, thermal performance or EMI. Review those separately. For offline tests without the kits or KiCad, run `nix develop -c python3 -B -m unittest discover -s tools/layout`.
