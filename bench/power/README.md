# Verify a KRT power-drop report

Use a trusted [loads file](fixtures/loads.json) with source pads, required load currents in amps and a `max_drop_mv` limit for each net. KRT ignores the extra limit field. Generate a fresh report with the same file, then run the standalone check from the repo root:

```sh
nix develop -c kicad-python "$KRT/py_tools/check_power_drop.py" board.kicad_pcb --loads loads.json --json report.json &&
nix develop -c bun bench/power/check.ts loads.json report.json
```

Set `KRT` to the installed `routing-tools` directory. KRT exit 0 means the solve completed. The verifier prints JSON and exits nonzero for incomplete or mismatched coverage, excessive drop, overloaded vias or invalid inputs. It checks exact net and load sets. KRT does not echo source pads, so the report alone cannot prove which sources were used. Track ratings are outside this check.

Run `nix develop -c bun test bench/power` without KRT. The clean and fault fixtures are exit-0 reports from the same 1 A path with `--via-plating-um 25` and `3`, respectively. The loads path was shortened.
