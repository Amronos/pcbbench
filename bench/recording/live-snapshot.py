"""Saves a copy of every board and schematic open in a KiCad IPC server into the given folder.

Prints the number of copies saved. Copies only the root sheet of a hierarchical schematic.
"""

import glob
import os
import shutil
import sys

out = sys.argv[1]
runtime_dir = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
# KiCad's default socket folder, then Backplane's.
sockets = sorted(
    glob.glob("/tmp/kicad/**/*.sock", recursive=True)
    + glob.glob(f"{runtime_dir}/backplane/kicad/*/*.sock")
)

if not sockets:
    print(0)
    sys.exit()

# Importing kipy is slow, so skip it while KiCad is closed.
from kipy import KiCad
from kipy.proto.common.types import DocumentType

shutil.rmtree(out, ignore_errors=True)
os.makedirs(out)
saved = 0

for n, socket in enumerate(sockets):
    kicad = KiCad(socket_path=f"ipc://{socket}", timeout_ms=5000)
    for doc_type, open_editor, name in (
        (DocumentType.DOCTYPE_PCB, kicad.get_board, lambda d: d.board_filename),
        (DocumentType.DOCTYPE_SCHEMATIC, kicad.get_schematic, lambda d: d.project.name + ".kicad_sch"),
    ):
        # A server can stop or be busy at any moment, and Backplane's headless one has no schematic editor.
        try:
            documents = kicad.get_open_documents(doc_type)
            if not documents:
                continue
            path = os.path.join(out, str(n), os.path.basename(name(documents[0])))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open_editor().save_as(path, overwrite=True, include_project=False)
            saved += 1
        except Exception as error:
            print(f"{socket}: {error}", file=sys.stderr)

print(saved)
