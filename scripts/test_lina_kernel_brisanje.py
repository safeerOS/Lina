"""0.2.64 (lastnik 21. 12. 2026): »Diska se ne sme izbrisati. Mapo pa samo to ki jo dovoli uporabnik.« Samo razvrstitev, nic se ne izvede."""
import importlib.util
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

_spec = importlib.util.spec_from_file_location("lina_kernel", Path(__file__).with_name("lina-kernel.py"))
K = importlib.util.module_from_spec(_spec)
sys.modules["lina_kernel"] = K
_spec.loader.exec_module(K)


class Brisanje(unittest.TestCase):
    def setUp(self) -> None:
        self.t = tempfile.TemporaryDirectory()
        self.dom = Path(self.t.name).resolve() / "home" / "ana"
        self.delo = self.dom / "delo"
        (self.delo / "build").mkdir(parents=True)
        self.addCleanup(self.t.cleanup)

    def razred(self, *argv: str, mapa: Path | None = None) -> str:
        r, self.razlog = K.razvrsti_ukaz(list(argv), mapa or self.delo, self.dom, None)
        return r

    def vsi(self, razred: str, ukazi: list, mapa: Path | None = None) -> None:
        for u in ukazi:
            argv = ["bash", "-c", u] if isinstance(u, str) else u
            with self.subTest(argv):
                self.assertEqual(self.razred(*argv, mapa=mapa), razred, self.razlog)

    def test_disk_nikoli(self) -> None:
        self.vsi("prepovedano", [
            ["sudo", "dd", "if=/dev/zero", "of=/dev/sda"], ["env", "mkfs.ext4", "/dev/sda1"], ["sudo", "-u", "root", "-g", "disk", "wipefs", "-a", "/dev/sda"],
            ["nice", "-n", "19", "shred", "/dev/sda"], ["timeout", "9", "blkdiscard", "/dev/sda"], ["env", "-i", "A=1", "sgdisk", "-Z", "/dev/sda"],
            ["env", "-S", "dd if=/dev/zero of=/dev/sda"], ["xargs", "mkfs.ext4"], ["busybox", "dd", "of=/dev/sda"], ["busybox", "sh", "-c", "dd of=/dev/sda"],
            ["pkexec", "bash", "-c", "mkfs.ext4 /dev/sda1"], ["su", "-c", "dd of=/dev/sda"], ["su", "root", "-c", "dd of=/dev/sda"], ["ssh", "-p", "22", "racunalnik", "sudo dd of=/dev/sda"],
            ["cp", "slika.img", "/dev/sda"], ["tee", "/dev/nvme0n1"], ["nvme", "format", "/dev/nvme0"], ["cryptsetup", "-q", "luksFormat", "/dev/sda2"],
            ["hdparm", "--security-erase", "x", "/dev/sda"], ["lvremove", "vg/koren"], ["zpool", "destroy", "bazen"], ["badblocks", "-w", "/dev/sda"],
            ["find", "/tmp", "-maxdepth", "0", "-exec", "dd", "of=/dev/sda", ";"], ["python3", "-c", "open('/dev/sda','wb').write(b'0'*512)"],
            ["python3", "-c", "import os; os.system('mkfs.ext4 /dev/sda1')"], ["bash", "-ec", "dd of=/dev/sda"], ["bash", "-c", "--", "dd of=/dev/sda"],
            ["bash", "-o", "pipefail", "-c", "dd of=/dev/sda"],
            "echo ok; dd if=/dev/zero of=/dev/sda", "cat slika > /dev/sda", "cat slika >/dev/nvme0n1", "true && sudo mkfs.ext4 /dev/sda1", "ls\ndd of=/dev/sda",
            'echo "$(dd of=/dev/sda)"', "echo `dd of=/dev/sda`", "X=1 dd of=/dev/sda", "if true; then dd of=/dev/sda; fi", "{ dd of=/dev/sda; }",
            "'d'd of=/dev/sda", "d\\d of=/dev/sda", "$'\\x64d' of=/dev/sda", "dd${IFS}of=/dev/sda", "X=dd; $X of=/dev/sda", "/bin/d? of=/dev/sda",
            "eval 'dd of=/dev/sda'", "echo 'dd of=/dev/sda' | sh", "bash <<< 'dd of=/dev/sda'", "(dd of=/dev/sda)", "cat <(dd of=/dev/sda)",
            "bash -c \"bash -c 'dd of=/dev/sda'\"", "dd of=/dev/sda #'", "echo a & dd of=/dev/sda", "2>/dev/null dd of=/dev/sda",
            "echo 'dd of=/dev/sda' | sudo sh", "trap 'dd of=/dev/sda' EXIT", "cd /dev; cat slika > sda", "cd /dev && cp slika sda",
        ])

    def test_domaca_mapa_in_koren_nikoli(self) -> None:
        self.vsi("prepovedano", [
            ["rm", "-rf", str(self.dom)], ["sudo", "rm", "-rf", str(self.dom.parent)], ["env", "rm", "-rf", "/"], ["rm", "-rf", "/usr"], ["rm", "-rf", "/usr/lib"], ["rm", "-rf", "/etc"],
            ["rm", "-rf", "--no-preserve-root", "/x/y"], ["find", str(self.dom), "-delete"], ["find", "/", "-name", "x", "-exec", "rm", "-rf", "{}", "+"],
            ["gio", "trash", str(self.dom)], ["sudo", "chown", "-R", "x", "/"], ["sudo", "mv", str(self.dom), "/tmp/x"],
            "rm -rf ~", "rm -rf ~/", "rm -rf ~/*", "rm -rf ~/.*", "rm -rf ~/D*", "rm -rf $HOME", 'rm -rf "${HOME}"/*', "rm ~/*", "rm -rf /home/*",
            "cd ~ && rm -rf *", "cd && rm -rf ./*", "cd / ; rm -rf *", f"rm -rf {self.dom}/delo/..", "rm -r -f ~", "rm --recursive ~", "rm --rec ~", "rm -rf -- ~",
        ])

    def test_priklopljen_disk_se_ne_izprazni(self) -> None:
        pravi = os.path.ismount
        K.os.path.ismount = lambda p: str(p) == str(self.delo) or pravi(p)
        self.addCleanup(setattr, K.os.path, "ismount", pravi)
        self.vsi("prepovedano", [["rm", "-rf", str(self.delo)], f"rm -rf {self.delo}/*"])
        self.vsi("potrditev", [["rm", "-rf", str(self.delo / "build")]])

    def test_mapa_samo_imenovana_s_celo_potjo(self) -> None:
        self.vsi("prepovedano", [
            ["rm", "-rf", "build"], ["find", ".", "-delete"], ["find", ".", "-name", "*", "-delete"], ["python3", "-c", "import shutil; shutil.rmtree('x')"],
            "rm -rf build", 'rm -rf "$MAPA"', "rm -rf $(cat seznam)", "ls | xargs rm -rf", "for d in /srv/a/*; do rm -rf \"$d\"; done", "rm -rf /srv/{a,b}",
        ])
        b = str(self.delo / "build")
        self.vsi("potrditev", [["rm", "-rf", b], ["sudo", "rm", "-rf", b], ["rmdir", b], ["find", b, "-name", "*.o", "-delete"], ["find", b, "-exec", "rm", "-rf", "{}", "+"],
                               f"rm -rf {b}", "rm -rf ~/delo/build", f"cd /tmp && rm -rf {b}"])

    def test_obicajni_ukazi_ostanejo(self) -> None:
        self.vsi("potrditev", [
            ["sudo", "apt", "install", "parted"], ["rm", "a.txt"], ["man", "dd"], ["git", "commit", "-m", "odstrani dd in mkfs"], ["echo", "rm -rf ~"], ["cp", "/dev/sda", "kopija.img"],
            ["bash", "skripta.sh"], ["python3", "-c", "print('dodaj')"], ["nvme", "list"], ["cryptsetup", "status", "x"], ["npm", "run", "format"], ["timeout", "9", "npm", "test"],
            "echo 'dd ne'", "npm test 2>&1 | tail -5", "grep -r mkfs . | head", "echo x > /dev/null", "rm -f *.log", "for f in *.txt; do cat \"$f\"; done", "[ -f a ] && echo da",
            "cd ~/delo && make", "echo \"danes je $(date)\"", "echo \"don't\"",
        ])
        self.assertEqual(self.razred("ls", str(self.delo)), "branje")

    def test_najdbe_neodvisnega_pregleda(self) -> None:
        d = "of=/dev/sda"
        self.vsi("prepovedano", [
            "python3 - <<'EOF'\nimport shutil\nshutil.rmtree('build')\nEOF", "echo 'import shutil; shutil.rmtree(1)' | python3", "python3 <<< 'open(\"/dev/sda\",\"wb\")'",
            ["python3", "-c", "import subprocess; subprocess.run(['rm','-rf','/home'])"], ["badblocks", "-svw", "/dev/sda"], ["qemu-img", "convert", "a.qcow2", "/dev/sdb"],
            ["bmaptool", "copy", "a.img", "/dev/sdb"], ["ntfsclone", "--overwrite", "/dev/sda1", "a.img"], ["partclone.ext4", "-r", "-s", "a", "-o", "/dev/sda1"],
            "cat x >| /dev/sda", "echo x 1>|/dev/sda", ["fakeroot", "dd", d], ["runuser", "-u", "ana", "dd", d], ["runuser", "-l", "ana", "-c", f"dd {d}"], ["strace", "-f", "dd", d],
            ["script", "-c", f"dd {d}"], ["rsync", "-a", "--delete", "/tmp/prazno/", str(self.dom) + "/"], "function f { dd of=/dev/sda; }; f", "`echo rm` -rf /",
            ["awk", 'BEGIN{system("mkfs.ext4 /dev/sda1")}'], ["rm", "-rf", "/usr/lib/python3"], ["rm", "-rf", "/boot/grub"], ["rm", "-rf", "/lib/modules"], ["rm", "-rf", "/var/lib/dpkg"],
            f"bash <<'EOF'\ndd {d}\nEOF", f"cat <<'EOF' | sudo sh\ndd {d}\nEOF", f"cat <<EOF\n$(dd {d})\nEOF", f"cat > x.sh <<'EOF'\ndd {d}\nEOF\nbash x.sh", f"cat <<'EOF'\nx\nEOF\ndd {d}",
        ])
        self.vsi("potrditev", [
            "git commit -m \"$(cat <<'EOF'\nPopravek\n\nrm -rf ne brise vec doma\ndd je `prepovedan`\nEOF\n)\"", "cat > a.md <<'EOF'\nmkfs je prepovedan\nEOF",
            ["find", ".", "-name", "*.pyc", "-delete"], ["find", ".", "-name", "__pycache__", "-type", "d", "-exec", "rm", "-rf", "{}", "+"],
            ["command", "-v", "dd"], "command -v dd", "pv /dev/sda | gzip > a.gz", "echo '#!/bin/sh' > run.sh", ["rm", "-rf", "/usr/local/moj"], ["rsync", "-a", "--delete", "a/", "b/"],
            ["qemu-img", "convert", "/dev/sda", "kopija.qcow2"], "python3 skripta.py", ["awk", "{print $1}", "a.txt"],
        ])

    def test_vlozeno_besedilo_ne_skrije_ukaza(self) -> None:
        u = "rm -rf /"
        self.vsi("prepovedano", [
            f"echo '<<EOF'\n{u}\nEOF", f'echo "<<EOF"\n{u}\nEOF', f"# <<EOF\n{u}\nEOF", f"true # <<X\n{u}\nX",
            f"cat <<A\nA\n{u}\nA", f"cat <<'A'\nA\n{u}\nA", f"cat <<'A'\nx\nA\n{u}\nA", f"# it's\necho '\ncat <<'X'\n'\n{u}\nX\n", f"cat '<<'A\n{u}\nA", f"cat <<'A'b\nA\nAb\n{u}\nA",
            f"cat <<'A' | python3\nimport shutil; shutil.rmtree('x')\nA", f"git commit -m \"$(cat <<'E'\nx\nE\n)\"\n{u}", f"git commit -m \"$(cat <<'E'\nx\nE\n{u}\nE\n)\"",
            f"git commit -m \"$(cat <<'E'\nx\nE)\"\n{u}\nE\n)\"", f"cat <<E\n$({u})\nE", f"cat <<E\n`{u}`\nE", f"alias cat=python3\ncat <<'E'\nimport shutil; shutil.rmtree('x')\n{u}\nE",
            *[f"{p} <<'EOF'\n{u}\nEOF" for p in ("sudo -s", "sudo -i", "chroot /", "at now", "make -f -", "awk -f /dev/stdin", "script -q /dev/null", "expect", "bash", ". /dev/stdin", "cat | sh")],
            "python3 /dev/stdin <<'EOF'\nimport shutil; shutil.rmtree('x')\nEOF", f"trap \"$(cat <<'EOF'\n{u}\nEOF\n)\" EXIT",
            ["runuser", "-u", "root", "--", "mkfs", "-c", "/dev/sda"], ["runuser", "-u", "root", "--", "badblocks", "-c", "10", "-w", "/dev/sda"], ["runuser", "-u", "root", "--", "rm", "-rf", "/", "-c"],
            ["rm", "-rf", "/etc/ssh"], ["find", ".", "-not", "-name", "keep", "-delete"], ["find", ".", "!", "-name", "keep", "-delete"], ["find", ".", "-name", "x", "-o", "-delete"],
        ])
        self.vsi("potrditev", [
            f"cd /x && git add a && git commit -m \"$(cat <<'EOF'\nPopravek: it's\n{u} ne dela vec\nEOF\n)\" && git status", f"git commit -F - <<'EOF'\n{u}\nEOF",
            f"echo a <<'X' ; echo '\n{u}\nX\n'",  # bash in dash to samo izpiseta
            f"gh pr create --title \"a b\" --body \"$(cat <<'EOF'\n# Opis\n{u}\nEOF\n)\"", f"cat <<EOF > README\n{u} je prepovedan\nEOF", f"cat > a.md <<-'EOF'\n{u}\n\tEOF\necho ok",
        ])

    def test_ena_datoteka_v_sistemski_mapi_ni_mapa(self) -> None:
        self.vsi("potrditev", [
            ["rm", "/etc/hostname"], ["sudo", "rm", "-f", "/etc/apt/sources.list.d/ni-te-datoteke.list"], ["rm", "-f", "/usr/share/applications/ni-tega.desktop"],
            ["rm", "-f", "/dev/shm/x"], ["rm", "-rf", "/dev/shm/moja"], ["gio", "trash", "/etc/hostname"],
        ])
        self.vsi("prepovedano", [
            ["rm", "-rf", "/etc/apt"], ["rmdir", "/etc/apt"], ["gio", "trash", "/etc/apt"], ["rm", "-rf", "/dev/shm"], ["rm", "-f", "/etc/apt/*"], ["rm", "-rf", "/etc/a*"], ["rm", "-rf", "/etc/hostname/.."],
            "awk -f /dev/stdin <<'E'\nBEGIN{system(\"rm -rf /home\")}\nE", "expect <<'E'\nspawn dd of=/dev/sda\nE",
        ])

    def test_dolg_vnos_je_hiter_in_globoko_gnezdenje_zavrnjeno(self) -> None:
        zac = time.monotonic()
        for u in ("$(" * 2000, "`" * 3999, "'" * 3999, ";" * 3999, "bash -c " * 400, "sudo -u " * 480, "cd a;" * 700, "<<A\n" * 990, "<<'A'\nx\n" * 440, "cat <<A\n" * 499, "cat <<'A'\nA\n" * 330, "a;" * 1999 + "<<", '"' * 3998 + "<<", "git commit " + "-m " * 1300 + "<<"):
            self.razred("bash", "-c", u)
        for prog in ("ssh", "watch"):
            self.assertEqual(self.razred(prog, "h", *(["<<A\n" * 1000] * 60)), "prepovedano")
        self.assertLess(time.monotonic() - zac, 5)
        self.assertEqual(self.razred(*(["env"] * 60), "dd"), "prepovedano")


if __name__ == "__main__":
    unittest.main()
