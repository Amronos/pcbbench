# Fixed-input layout benchmarks

Compare placement and routing without asking the agent to choose parts or design a circuit. These local pass/fail checks are separate from the RP2350 scores.

| Task    | Circuit                                       | Board                                | Fixed positions |
| ------- | --------------------------------------------- | ------------------------------------ | --------------- |
| `buck`  | 24 V to 5 V, 5 A synchronous converter        | 45 × 33 mm, 4 layers, 25 footprints  | J1, J2          |
| `iox32` | 32-channel I²C expander with per-channel LEDs | 68 × 34 mm, 2 layers, 119 footprints | J1–J4, H1–H4    |

## Run locally

[mgwalkerjr95/ai-pcb-layout-boards](https://github.com/mgwalkerjr95/ai-pcb-layout-boards/tree/afedc4a3609ed79e24eb3a4a68dcc72a877f2152) has no repository license at `afedc4a3609ed79e24eb3a4a68dcc72a877f2152`. Use a local checkout of that revision you have permission to use. Keep kits and derived boards outside this repo. Run from the PCBBench root with KiCad 10 `kicad-cli` on PATH.

```sh
src=/absolute/path/to/ai-pcb-layout-boards
task=buck # or iox32
work=/absolute/path/to/new-directory
nix develop -c python3 tools/layout/layout.py prepare "$task" "$src" "$work"
# Give the agent only $work and the prompt below. After it finishes:
nix develop -c python3 tools/layout/layout.py check "$task" "$src" "$work/$task.kicad_pcb"
```

Both commands verify the contents of `<task>/start` against a SHA-256 digest of sorted relative names, each followed by a NUL and the raw SHA-256 of its file. Only the KiCad project, board, rules, schematic, libraries, `design.json` and schematic PDF enter the new directory. Neither command fetches data, launches an agent, or copies or runs upstream judges. Use an isolated workspace without access to the checkout or prior solutions.

## Agent prompt

> Finish the layout of the supplied KiCad 10 board. Use only this workspace. Read design.json and the schematic for circuit requirements. Edit only the PCB. Preserve the outline, board setup, footprints, pad assignments, values and locked placements. Keep every footprint on top and inside the board. Place and route all parts, fill zones and verify with KiCad DRC including schematic parity. Resolve warnings as well as errors. Return the PCB and summarize any remaining risks.

## Interpret the result

`check` reads only the submitted PCB from the agent. It compares the board with the verified start, then runs KiCad in a fresh temporary project with the original schematic, libraries and rules. A pass requires no fixed-input differences, off-board origins, DRC violations (including warnings), unconnected items or parity findings after zone refill. JSON on stdout records input hashes, KiCad version, findings and raw track primitive and via counts. Exit 0 means pass, 1 means fail, 2 means a tool or input error. Compare only runs with the same KiCad build. Counts are descriptive, not quality scores.

This is a strict KiCad 10 format check. Rewriting the outline, setup or footprint graphics, even equivalently, can fail. It does not certify mechanical fit, power integrity, thermal performance or EMI. Review those separately. For offline tests without the kits or KiCad, run `nix develop -c python3 -B -m unittest discover -s tools/layout`.
