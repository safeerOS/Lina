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

    def test_konec_moznosti_pred_potmi(self):
        # Suricode 16. 12. 2026 (tek 2f7408dc): poti za pdftoppm sele za »--«
        u = kp.pdftoppm_ukaz("/usr/bin/pdftoppm", "-a.pdf", "-izhod")
        i = u.index("--")
        self.assertEqual(u[i + 1:], ["-a.pdf", "-izhod"])
        self.assertTrue(all(a.startswith("-") or a.isdigit() for a in u[1:i]))


if __name__ == "__main__":
    unittest.main()
