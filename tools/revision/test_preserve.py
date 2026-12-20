from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from preserve import BOARD, PROCESSOR, check, stage


class Preservation(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name) / 'candidate'
        stage(self.project)

    def edit(self, old, new, name=BOARD):
        path = self.project / name
        source = path.read_text()
        self.assertIn(old, source)
        path.write_text(source.replace(old, new, 1))

    def test_pinned_project_and_local_changes(self):
        self.assertEqual(check(self.project), [])
        with self.assertRaises(FileExistsError):
            stage(self.project)
        self.edit('(at 137 140.8)', '(at 137.1 140.8)')
        self.edit('(start 138.01 143)', '(start 138.02 143)')
        self.edit('TLV75801PDRVR', 'replacement', PROCESSOR)
        self.assertEqual(check(self.project), [])

    def test_mechanical_locks(self):
        self.edit('(at 112.2 162.6)', '(at 112.2 162.6 90)')
        self.edit('(start 100 100)\n\t\t(end 180 100)', '(start 101 100) (end 180 100)')
        self.assertCountEqual(check(self.project), [
            f'{BOARD}: changed locked footprint J1', f'{BOARD}: changed locked gr_line',
        ])

    def test_unrelated_changes(self):
        self.edit('(at 130 137)', '(at 130.1 137)')
        self.edit('(start 112.95 158.92)', '(start 112.95 158.91)')
        self.edit('(at 143.6789 141.2876)', '(at 143.6788 141.2876)')
        self.edit('(property "Value" "RESET"', '(property "Value" "OTHER"', PROCESSOR)
        self.edit('GND', 'OTHER', 'power.kicad_sch')
        self.assertCountEqual(check(self.project), [
            f'{BOARD}: changed locked footprint U1',
            f'{BOARD}: changed locked segment "USB_DP"',
            f'{BOARD}: changed locked via "GND"',
            f'{PROCESSOR}: changed locked symbol SW2',
            'power.kicad_sch: changed locked file',
        ])

    def test_out_of_bounds_and_malformed_input(self):
        self.edit('(at 137 140.8)', '(at 150 140.8)')
        self.edit('(kicad_sch', '((kicad_sch', PROCESSOR)
        self.assertCountEqual(check(self.project), [
            f'{BOARD}: U4 outside front-side ECO window',
            f'{PROCESSOR}: expected one complete kicad_sch',
        ])
