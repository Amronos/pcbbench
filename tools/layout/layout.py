"""Prepare or evaluate a fixed-input KiCad layout, entirely offline."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from sexpdata import ExpectClosingBracket, ExpectNothing, ExpectSExp, Symbol, loads


REVISION = "afedc4a3609ed79e24eb3a4a68dcc72a877f2152"
KITS = {
    "buck": "442af0e59ed73c2393e641a8932fe194e9ea3ccac68cb447af66cadd3cc0cd7a",
    "iox32": "d59fcb6f8a72b7e7505d5606722b8befe66c1ac6494e29a9365fc1e1240a618a",
}


def kit(root, task):
    start = root / task / "start"
    names = ["design.json", "schematic.pdf", "fp-lib-table", "sym-lib-table"]
    names.extend(f"{task}.kicad_{ext}" for ext in ("pcb", "pro", "dru", "sch", "sym"))
    names.extend(p.relative_to(start).as_posix() for p in start.glob(f"{task}.pretty/*.kicad_mod"))
    files = {}
    digest = sha256()
    for name in sorted(names):
        path = start / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Expected a regular file: {path}")
        files[name] = path.read_bytes()
        digest.update(name.encode() + b"\0" + sha256(files[name]).digest())
    if digest.hexdigest() != KITS[task]:
        raise ValueError(f"{start} does not match {REVISION}")
    return files


def stage(files, directory):
    directory.mkdir()
    for name, data in files.items():
        path = directory / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)


def children(node, name):
    return [x for x in node[1:] if isinstance(x, list) and x[0] == Symbol(name)]


def one(node, name):
    [item] = children(node, name)
    return item[1:]


def pose(node):
    x, y, *rotation = one(node, "at")
    [angle] = rotation or [0]
    return x, y, angle % 360


def pad_signature(pad, angle):
    # Pad coordinates are local, but KiCad stores their angles in board space.
    x, y, rotation = pose(pad)
    fields = [item for item in pad[4:] if str(item[0]) not in ("uuid", "at")]
    return repr((pad[1:4], x, y, (rotation - angle) % 360, fields))


def property_value(fp, name):
    [value] = [p[2] for p in children(fp, "property") if p[1] == name]
    return value


def parts(board):
    result = {}
    for fp in children(board, "footprint"):
        ref = property_value(fp, "Reference")
        if ref in result:
            raise ValueError(f"Duplicate reference: {ref}")
        result[ref] = fp
    return result


def pattern(fp):
    angle = pose(fp)[2]
    pads = Counter(pad_signature(p, angle) for p in children(fp, "pad"))
    editable = {"property", "pad", "at", "uuid", "locked", "layer", "fp_text"}
    fixed = [item for item in fp[2:] if str(item[0]) not in editable]
    return fp[1], property_value(fp, "Value"), pads, fixed


def fixed_checks(start, board):
    if board[0] != Symbol("kicad_pcb"):
        raise ValueError("Expected a KiCad board")
    issues = []
    for field in ("layers", "general", "setup"):
        if one(start, field) != one(board, field):
            issues.append(field)

    [outline] = children(start, "gr_rect")
    width, height = one(outline, "end")
    edges = [x for x in board[1:] if [Symbol("layer"), "Edge.Cuts"] in x]
    if edges != [outline]:
        issues.append("outline")

    expected, actual = parts(start), parts(board)
    for ref in sorted(expected.keys() ^ actual.keys()):
        issues.append(f"{ref}: missing or extra")
    for ref in sorted(expected.keys() & actual.keys()):
        original, fp = expected[ref], actual[ref]
        if pattern(original) != pattern(fp):
            issues.append(f"{ref}: footprint, value or pads changed")
        if one(fp, "layer") != ["F.Cu"]:
            issues.append(f"{ref}: not on top")
        placement = pose(fp)
        if children(original, "locked") and pose(original) != placement:
            issues.append(f"{ref}: moved anchor")
        x, y, _ = placement
        if not (0 <= x <= width and 0 <= y <= height):
            issues.append(f"{ref}: origin outside outline")
    return issues


def drc(directory, pcb):
    report = directory / "drc.json"
    subprocess.run(
        ["kicad-cli", "pcb", "drc", "--refill-zones", "--schematic-parity",
         "--severity-all", "--format", "json", "-o", report, directory / pcb],
        check=True, stdout=sys.stderr, timeout=180,
    )
    data = json.loads(report.read_bytes())
    return {
        "kicad": data["kicad_version"],
        "violations": Counter(v["severity"] + ":" + v["type"] for v in data["violations"]),
        "unconnected": len(data["unconnected_items"]),
        "parity": len(data["schematic_parity"]),
    }


def check(task, files, candidate):
    pcb = f"{task}.kicad_pcb"
    board = loads(candidate.decode())
    issues = fixed_checks(loads(files[pcb].decode()), board)
    with TemporaryDirectory() as tmp:
        directory = Path(tmp) / task
        stage({**files, pcb: candidate}, directory)
        result = drc(directory, pcb)
    return {
        "task": task, "revision": REVISION, "kit_sha256": KITS[task],
        "board_sha256": sha256(candidate).hexdigest(),
        "fixed_input_issues": issues, **result,
        "vias": len(children(board, "via")),
        "tracks": len(children(board, "segment")) + len(children(board, "arc")),
        "passed": not (issues or result["violations"] or result["unconnected"] or result["parity"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "check"))
    parser.add_argument("task", choices=KITS)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("path", type=Path, help="new directory for prepare, submitted PCB for check")
    args = parser.parse_args()
    try:
        files = kit(args.checkout, args.task)
        if args.action == "prepare":
            stage(files, args.path)
            return 0
        result = check(args.task, files, args.path.read_bytes())
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0 if result["passed"] else 1
    except (OSError, ValueError, IndexError, KeyError, TypeError, subprocess.SubprocessError,
            ExpectClosingBracket, ExpectNothing, ExpectSExp) as error:
        parser.error(str(error))


if __name__ == "__main__":
    sys.exit(main())
