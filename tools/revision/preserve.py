"""Stage or check the Aster2350 regulator ECO against the original Git tree."""

import argparse
import json
from collections import Counter
from io import BytesIO
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile


TREE = 'aac0a04c0592f983d3a5f01a8936b6172de261c9'
BOARD = 'Aster2350.kicad_pcb'
PROCESSOR = 'processor.kicad_sch'
PARTS = {'U4', 'R8', 'R9', 'C18', 'C19'}
NETS = {'"+3V3"', '"+1V1"', '"GND"', '"CORE_FB"'}
WINDOW = (132, 139, 142, 145)
WIRING_WINDOWS = ((110, 60, 165, 105), (60, 194, 210, 210))
LIBRARY = 'libraries/Aster.kicad_sym'


def baseline():
    # Tree objects also work in shallow checkouts that still contain this run.
    archive = subprocess.check_output([
        'git', 'archive', '--format=zip', TREE, BOARD, '*.kicad_sch',
        'Aster2350.kicad_pro', 'libraries', 'sym-lib-table', 'fp-lib-table',
    ], cwd=Path(__file__).resolve().parents[2])
    with ZipFile(BytesIO(archive)) as files:
        return {p: files.read(p) for p in files.namelist() if not p.endswith('/')}


def stage(directory):
    files = baseline()
    directory.mkdir(parents=True, exist_ok=False)
    for name, data in files.items():
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def parse(data, root):
    # Keep the original spelling of atoms, including quoted strings and escapes.
    stack = [[]]
    for match in re.finditer(r'"(?:\\.|[^"\\])*"|[^()\s"]+|[()"]', data.decode()):
        token = match[0]
        if token == '(':
            stack.append([])
        elif token == ')':
            if len(stack) == 1 or not stack[-1]:
                raise ValueError('unexpected closing parenthesis')
            node = tuple(stack.pop())
            stack[-1].append(node)
        elif token == '"':
            raise ValueError('unterminated string')
        else:
            stack[-1].append(token)
    if len(stack) != 1 or len(stack[0]) != 1 or stack[0][0][0] != root:
        raise ValueError(f'expected one complete {root}')
    return stack[0][0][1:]


def children(node, key):
    return [x for x in node if isinstance(x, tuple) and x[0] == key]


def child(node, key):
    result, = children(node, key)
    return result


def inside(point, box):
    left, top, right, bottom = box
    return left <= float(point[1]) <= right and top <= float(point[2]) <= bottom


def local_wiring(node):
    if node[0] in {'global_label', 'label'} and node[1] not in NETS:
        return False
    if node[0] == 'wire':
        points = children(child(node, 'pts'), 'xy')
    elif node[0] in {'no_connect', 'junction', 'global_label', 'label'}:
        points = [child(node, 'at')]
    else:
        return False
    return bool(points) and any(all(inside(p, box) for p in points) for box in WIRING_WINDOWS)


def layers(node):
    for part in node:
        if isinstance(part, tuple):
            if part[0] == 'layer':
                yield part[1]
            yield from layers(part)


def check_part(node, ref):
    if not inside(child(node, 'at'), WINDOW) or child(node, 'layer')[1] != '"F.Cu"':
        raise ValueError(f'{ref} outside front-side ECO window')
    if children(node, 'zone') or '"Edge.Cuts"' in layers(node):
        raise ValueError(f'{ref} contains mechanical or zone edits')
    for pad in children(node, 'pad'):
        if pad[2] != 'smd':
            raise ValueError(f'{ref} must remain surface mount')
        for _, net in children(pad, 'net'):
            if net not in NETS and not net.startswith('"unconnected-(U4-'):
                raise ValueError(f'{ref} uses unrelated net {net}')


def locked(data, name):
    board = name == BOARD
    part_kind = 'footprint' if board else 'symbol'
    items = Counter()
    seen = set()
    for node in parse(data, 'kicad_pcb' if board else 'kicad_sch'):
        kind = node[0]
        label = kind
        if kind == part_kind:
            ref, = [p[2].strip('"') for p in children(node, 'property') if p[1] == '"Reference"']
            if ref in seen:
                raise ValueError(f'duplicate {ref}')
            seen.add(ref)
            if ref in PARTS:
                if board:
                    check_part(node, ref)
                continue
            label = f'{kind} {ref}'
        elif board and kind in {'segment', 'via'}:
            net = child(node, 'net')[1]
            points = ['at'] if kind == 'via' else ['start', 'end']
            if net in NETS and all(inside(child(node, k), WINDOW) for k in points):
                continue
            label = f'{kind} {net}'
        elif board and kind == 'zone':
            node = tuple(x for x in node if x[0] != 'filled_polygon')
        elif not board and local_wiring(node):
            continue
        elif not board and kind == 'lib_symbols':
            for symbol in children(node, 'symbol'):
                if symbol[1] not in {'"Aster:TLV75801PDRV"', '"Aster:CoreLDO"'}:
                    items[f'library {symbol[1]}', symbol] += 1
            continue
        items[label, node] += 1
    if 'U4' not in seen:
        raise ValueError('missing U4')
    return items


def library(data):
    return Counter(node for node in parse(data, 'kicad_symbol_lib')
                   if node[:2] != ('symbol', '"CoreLDO"'))


def check(directory):
    errors = []
    for name, original in baseline().items():
        try:
            candidate = (directory / name).read_bytes()
            if name in {BOARD, PROCESSOR}:
                before = locked(original, name)
                after = locked(candidate, name)
                changes = (before - after) + (after - before)
                for label in sorted({key for key, _ in changes}):
                    errors.append(f'{name}: changed locked {label}')
            elif name == LIBRARY:
                if library(candidate) != library(original):
                    errors.append(f'{name}: changed existing symbols')
            elif candidate != original:
                errors.append(f'{name}: changed locked file')
        except (OSError, ValueError, IndexError, AttributeError) as error:
            errors.append(f'{name}: {error}')
    return errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['stage', 'check'])
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    if args.action == 'stage':
        stage(args.directory)
    else:
        violations = check(args.directory)
        print(json.dumps(violations))
        raise SystemExit(1 if violations else 0)
