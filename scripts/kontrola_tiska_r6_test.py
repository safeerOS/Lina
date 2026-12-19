"""R6 (NAJDBE 24. 11. 2026): _razred_po_kosih deli po tockah, ne po vrsticah - zelo siroka slika ne potrebuje GB.
Zagon iz korena projekta: python3 scripts/kontrola_tiska_r6_test.py"""
import os
import sys
import tracemalloc
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kontrola_tiska as kt  # noqa: E402

LAB_PAL = kt.rgb2lab((np.array([[0, 0, 255], [0, 255, 0], [255, 0, 0], [0, 0, 0], [255, 255, 255],
                                [0, 255, 255], [255, 0, 255], [255, 255, 0], [128, 128, 128]], np.float64)[:, ::-1] / 255.0)[None])[0]


class R6(unittest.TestCase):
    def test_siroka_slika_brez_velikega_pomnilnika(self):
        bgr = np.random.default_rng(1).integers(0, 256, (1, 1_000_000, 3)).astype(np.float64)
        tracemalloc.start()
        kt._razred_po_kosih(bgr, LAB_PAL)
        _, vrh = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        self.assertLess(vrh, 100 * 1024 * 1024, f"vrh {vrh / 1e6:.0f} MB")

    def test_enak_izid_kot_neposredno(self):
        bgr = np.random.default_rng(2).integers(0, 256, (37, 53, 3)).astype(np.float64)
        prej = np.linalg.norm(kt._lab(bgr)[..., None, :] - LAB_PAL, axis=-1).argmin(axis=-1)
        np.testing.assert_array_equal(kt._razred_po_kosih(bgr, LAB_PAL), prej)


class MejeNastavitevBrezAssert(unittest.TestCase):
    """Suricode/Bandit B101: meje nastavitev ne smejo izginiti pod python -O (assert se tam ne izvede)."""
    def test_meje_veljajo_tudi_pod_O(self):
        import subprocess
        koda = ("import kontrola_tiska as kt\n"
                "for vnos in ('{\"px_na_mm\": 99}', '{\"obmocje_mm\": [5, 5, 1, 1]}', '{\"oznake\": {}}'):\n"
                "    try:\n        kt.nastavitve_iz_json(vnos); print('SPREJETO', vnos)\n"
                "    except kt.NapakaVhoda:\n        pass\n")
        izid = subprocess.run([sys.executable, "-O", "-c", koda], cwd=os.path.dirname(os.path.abspath(__file__)),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(izid.returncode, 0, izid.stderr)
        self.assertNotIn("SPREJETO", izid.stdout)


if __name__ == "__main__":
    unittest.main()
