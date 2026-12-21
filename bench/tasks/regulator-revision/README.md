# Regulator revision pilot

Use the [brief](prompt.md) with a fresh copy of Aster2350 Rev A. This unbuilt, four-layer prototype has a routed core supply, separate processor sheet and local libraries. It comes from [the original delivery](https://github.com/Amronos/pcbbench/tree/25628673944b9704fa979ddc05de84862c3185d9/runs/rp2350-devboard/codex-desktop--gpt-6.1-sol/output). The checker reads Git tree `aac0a04c0592f983d3a5f01a8936b6172de261c9`, never the candidate or working tree, as its reference. If that object is missing, fetch the pinned commit.

From the repository root, stage the project and brief in a new directory outside the repository:

```sh
nix develop -c bun bench/suite/cli.ts prepare regulator-revision /tmp/aster-eco --model NAME
# After the participant returns the project:
nix develop -c bun bench/suite/cli.ts check regulator-revision /tmp/aster-eco
```

Give the participant only the staged directory. The suite reports `failed` for preservation violations and `unverified` when preservation passes but the replacement still needs review. To check preservation alone, run `nix develop -c python3 tools/revision/preserve.py check /tmp/aster-eco`. It prints a JSON list of violations and exits 0 for an empty list.

The checker compares locked objects, including UUIDs. It ignores whitespace between tokens, top-level object order and cached zone fill polygons. Unedited files must be byte-identical. A KiCad format migration can fail this check even if geometry looks unchanged.

## Acceptance

1. Require preservation. The unchanged project passes this step by design.
2. Verify a different regulator and package in the schematic, board, library and BOM delta. Reject a no-op, relabel or missing evidence. Use the manufacturer's datasheet to verify pin mapping, rail limits, automatic startup and stability with the effective input and output capacitances. Calculate worst-case junction temperature at 200 mA and 40 °C ambient. Review local routing, pad extents and extra files manually. The checker tests component origins and trace endpoints, not copper envelopes or electrical correctness.
3. Independently refill and run ERC, DRC and schematic parity on disposable copies of both projects with the same KiCad version. Require no new violations, no opens or parity errors and no added exclusions. Record the tool version and findings. Do not count a tool failure as a pass.

Record these three outcomes separately. This pilot has no leaderboard score or automatic model run.
