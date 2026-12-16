"""Suricode 16. 12. 2026 (fix, scripts/kontrola_tiska_preizkus.py:164): izhodna mapa iz sys.argv gre v pdftoppm;
pot, ki se zacne z »-«, bi orodje prebralo kot moznost. Izhodna mapa mora biti vedno absolutna pot.
Zagon iz korena projekta: python3 scripts/kontrola_tiska_pot_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kontrola_tiska_preizkus as kp  # noqa: E402


class IzhodnaMapa(unittest.TestCase):
    def test_pomisljaj_ni_moznost(self):
        p = kp.izhodna_mapa(["x", "3", "-singlefile"])
        self.assertTrue(os.path.isabs(p))
        self.assertFalse(p.startswith("-"))
        self.assertEqual(os.path.basename(p), "-singlefile")

    def test_privzeto_absolutno(self):
        self.assertEqual(kp.izhodna_mapa(["x"]), os.path.abspath("rezultati"))


if __name__ == "__main__":
    unittest.main()
