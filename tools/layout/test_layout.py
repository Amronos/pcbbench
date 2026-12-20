import unittest
from unittest.mock import patch

from sexpdata import loads

from layout import check, fixed_checks


BOARD = '''(kicad_pcb (layers (0 "F.Cu" signal)) (general (thickness 1))
  (setup (stackup (layer "F.Cu"))) (gr_rect (start 0 0) (end 10 10) (layer "Edge.Cuts"))
  (footprint "test" (layer "F.Cu") (at 2 3) (property "Reference" "X1")
    (property "Value" "test") (pad "1" smd rect (at 1 0) (size 1 1) (net "N"))))'''


class LayoutTest(unittest.TestCase):
    def test_rotation_preserves_relative_pad_angle(self):
        moved = BOARD.replace("at 2 3", "at 5 5 90")
        self.assertTrue(fixed_checks(loads(BOARD), loads(moved)))
        rotated = moved.replace("at 1 0", "at 1 0 90")
        self.assertEqual(fixed_checks(loads(BOARD), loads(rotated)), [])

    def test_fixed_inputs(self):
        locked = BOARD.replace("(at 2 3)", "(locked yes) (at 2 3)")
        for old, new in [("at 2 3", "at 3 3"), ("end 10", "end 11"), ('net "N"', 'net "P"'),
                         ("size 1", "size 2"), ("F.Cu", "B.Cu"), ("X1", "X2")]:
            with self.subTest(old=old):
                self.assertTrue(fixed_checks(loads(locked), loads(locked.replace(old, new))))

    def test_drc_gates(self):
        files = {"buck.kicad_pcb": BOARD.encode()}
        clean = dict(kicad="test", violations={}, unconnected=0, parity=0)
        for delta in [{}, {"unconnected": 1}, {"parity": 1}, {"violations": {"warning:test": 1}}]:
            with self.subTest(delta=delta), patch("layout.drc", return_value=clean | delta):
                self.assertEqual(check("buck", files, BOARD.encode())["passed"], not delta)
