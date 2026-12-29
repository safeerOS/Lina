"""0.2.64 (lastnik 21. 12. 2026): »Diska se ne sme izbrisati. Mapo pa samo to ki jo dovoli uporabnik.« Samo razvrstitev, nic se ne izvede."""
import importlib.util
import itertools
import json
import os
import random
import re
import shlex
import sys
import tempfile
import time
import unittest
from pathlib import Path

_spec = importlib.util.spec_from_file_location("lina_kernel", Path(__file__).with_name("lina-kernel.py"))
K = importlib.util.module_from_spec(_spec)
sys.modules["lina_kernel"] = K
_spec.loader.exec_module(K)


def OBICAJNI(d: str, p: str) -> dict[str, list]:
    """Obicajni ukazi z razredom, ki so ga imeli pred pregledom 0.2.64 (d = domaca mapa, p = mapa projekta v njej)."""
    return {
        "branje": [["ls", "-la"], ["du", "-sh", d], ["df", "-h"], ["find", d, "-name", "*.pdf"], ["lsblk"], ["stat", d], ["cat", f"{d}/zapiski.txt"]],
        "potrditev": [
            # iskanje brez brisanja in kopiranje najdenega
            ["find", d, "-type", "f", "-size", "+100M", "-exec", "ls", "-lh", "{}", ";"], ["find", d, "-type", "f", "-exec", "sha256sum", "{}", "+"], ["find", d, "-name", "*.jpg", "-exec", "cp", "{}", "/mnt/usb/", ";"],
            ["find", d, "-type", "f", "-mtime", "-1", "-exec", "cp", "{}", "/mnt/usb/", ";"], ["find", d, "-name", "*.sh", "-exec", "chmod", "+x", "{}", "+"], ["find", f"{d}/Prenosi", "-name", "*.tmp", "-delete"],
            ["find", f"{d}/Prenosi", "-type", "f", "-exec", "mv", "{}", f"{d}/Arhiv/", ";"], ["find", "/mnt/usb", "-type", "f", "-exec", "mv", "{}", f"{d}/Slike/", ";"], ["find", ".", "-name", "*.o", "-delete"], ["find", ".", "-type", "f", "-exec", "sed", "-i", "s/a/b/", "{}", "+"],
            # arhivi
            ["tar", "czf", "kopija.tgz", d], ["tar", "xzf", "go.tgz", "-C", "/usr/local"], ["tar", "--remove-files", "-czf", "dnevniki.tgz", f"{d}/dnevniki"], ["zip", "-r", "kopija.zip", d], ["zip", "-rm", "stari.zip", f"{d}/stari"],
            ["unzip", "-o", "a.zip", "-d", d], ["7z", "a", "x.7z", f"{d}/Slike"], ["7z", "x", "x.7z", f"-o{d}"],
            # git
            ["git", "clean", "-fdx"], ["git", "-C", p, "clean", "-ffdx"], ["git", "commit", "-m", "rm -rf ~ ni vec dovoljen"], ["git", "commit", "-am", "rm -rf / je prepovedan"], ["git", "-c", "core.pager=cat", "log"], ["git", "rm", "-r", "--cached", "stara"],
            ["git", "push", "origin", "main"], ["git", "log", "--grep", "rm -rf ~"], ["git", "worktree", "remove", f"{d}/veja"], ["git", "submodule", "foreach", "git clean -fdx"],
            # kopija in premik na priklopljen disk, rsync z virom doma
            ["cp", "-r", f"{d}/Slike", "/mnt/usb/"], ["cp", "-r", d, "/mnt/usb/kopija"], ["cp", "a.txt", "/media/ana/USB/"], ["mv", "a.txt", "/mnt/usb/"], ["mv", f"{d}/Prenosi", f"{d}/Stari"],
            ["rsync", "-a", d + "/", "/mnt/usb/kopija/"], ["rsync", "-a", "--delete", d + "/", "/mnt/usb/kopija/"], ["rsync", "--exclude", ".cache", "-a", "--delete", d + "/", "/mnt/usb/kopija/"],
            ["rsync", "-a", "--delete", d + "/", "/mnt/usb/kopija/", "--exclude", ".cache"], ["rsync", "-a", "--delete", "public/", "ana@streznik:/var/www/"], ["rsync", "-a", "--remove-source-files", f"{d}/Slike/", "/mnt/usb/"], ["rclone", "sync", d, "oblak:dom", "--delete-during"],
            # diski in priklop
            ["sudo", "mount", "/dev/sdb1", "/mnt/usb"], ["sudo", "mount", "-o", "loop", "a.iso", "/mnt/usb"], ["sudo", "umount", "/mnt/usb"], ["mountpoint", "-q", "/mnt/usb"], ["sudo", "smartctl", "-H", "/dev/sda"], ["sudo", "chown", "-R", "ana", "/mnt/usb"],
            ["sudo", "btrfs", "filesystem", "usage", "/"], ["sudo", "btrfs", "subvolume", "snapshot", "/", "/.posnetki/1"], ["sudo", "btrfs", "subvolume", "delete", f"{d}/posnetki/1"], ["sudo", "fstrim", "-v", "/"],
            # docker brez naprav
            ["docker", "ps", "-a"], ["docker", "run", "--rm", "-v", f"{p}:/app", "node:22", "npm", "test"], ["docker", "run", "--rm", "-v", f"{d}:/data:ro", "alpine", "ls", "/data"], ["docker", "system", "prune", "-af"], ["docker", "compose", "up", "-d"],
            ["docker", "run", "--rm", "debian", "sh", "-c", "apt-get update && rm -rf /var/lib/apt/lists"], ["docker", "exec", "c", "rm", "-rf", "/usr/share/fonts"], ["docker", "build", "-t", "x", "."], ["docker", "volume", "rm", "x"],
            ["docker", "run", "--rm", "-v", f"{p}:/app", "alpine", "rm", "-rf", "/app/dist"], ["docker", "run", "--rm", "-v", f"{d}:/dom:ro", "alpine", "rm", "-rf", "/tmp/a"],
            # gradnja, paketi, storitve
            ["npm", "run", "clean"], ["npm", "ci"], ["npx", "rimraf", "dist"], ["npx", "rimraf", f"{p}/dist"], ["npx", "concurrently", "npm run a", "npm run b"], ["make", "clean"], ["make", "-C", p, "clean"], ["cargo", "clean"], ["uv", "run", "pytest", "-k", "delete"],
            ["sudo", "apt", "install", "-y", "gdisk", "parted"], ["sudo", "apt", "purge", "-y", "stari"], ["sudo", "apt-get", "clean"], ["sudo", "systemctl", "restart", "nginx"], ["pip", "install", "-r", "zahteve.txt"], ["flatpak", "update", "-y"], ["snap", "remove", "x"],
            # program ali skripta z domaco mapo kot podatkom
            ["python3", "skripta.py", d], ["python3", "-c", f"import os; os.remove('{d}/a.txt')"], ["python3", "-c", f"import os; print(os.listdir('{d}'))"], ["bash", "skripta.sh", d], ["xdg-open", d], ["code", p], ["ncdu", d], ["restic", "-r", "/mnt/usb/repo", "backup", d], ["chmod", "+x", "skripta.sh"], ["ln", "-s", p, f"{d}/povezava"], ["mkdir", "-p", f"{d}/nova"],
            # besedilo, ki brisanje samo omeni
            ["echo", "rm", "-rf", d], ["grep", "-rn", "rm -rf ~", "."], ["rg", "rm -rf /", "."], ["notify-send", "Opomnik", "rm -rf ~ ni dovoljen"], ["gh", "pr", "create", "--title", "a", "--body", "rm -rf ~ ni dovoljen"], ["man", "rm"], ["which", "rm"],
            ["sed", "-i", "s|/dev/sda1|UUID=12|", "/etc/fstab"], ["sed", "-i", "s|/dev/sda1 /mnt|UUID=12 /mnt|", "/etc/fstab"], ["sqlite3", "b.db", "delete from dnevnik where cas < 5"], ["awk", '$1 == "/dev/sda1" {print $2}', "/proc/mounts"],
            # posamezna datoteka ali podmapa
            ["rm", f"{d}/a.txt"], ["rm", "-rf", f"{d}/Prenosi/stari"], ["gio", "trash", f"{d}/a.txt"], ["trash-put", f"{d}/a.txt"], ["truncate", "-s", "0", f"{d}/dnevnik.log"], "rm ~/Prenosi/*.tmp", "rm ~/D*.tmp",
            # cevi in zanke
            "find . -name '*.pyc' | xargs rm", "git ls-files -z --deleted | xargs -0 git rm", "grep -rl staro src | xargs sed -i 's/staro/novo/g'", "ls *.log | xargs rm", "cat seznam.txt | xargs rm", 'for f in *.tmp; do rm "$f"; done',
            'for f in ~/*.tmp; do rm "$f"; done', "find ~ -name '*.mp3' | xargs -I{} cp {} /mnt/usb/", "find ~ -type f | xargs -I{} cp {} /mnt/usb/", "find ~ -type f | xargs sha256sum", "find ~ -type f | xargs -d '\\n' ls -l", "echo x | tee -a ~/dnevnik.txt", "sed -i s/a/b/ ~/.bashrc.d/a", 'docker run --rm -v "$PWD":/app node:22 npm test', "du -ah ~ | sort -rh | head -20", "ls ~ | wc -l", 'N=$(ls ~ | wc -l); notify-send "datotek: $N"',
            'T=$(mktemp); ls ~ > "$T"; wc -l "$T"; rm -f "$T"', 'find ~/Slike -type f | while read -r f; do exiftool "$f"; done', 'find ~ -name "*.wav" | while read -r f; do ffmpeg -i "$f" "$f.mp3"; done', 'C=/mnt/usb; rsync -a --delete ~/Slike/ "$C/slike/"',
            "tar czf - ~ | ssh streznik 'cat > dom.tgz'", "ls ~ | grep '\\.sh$' | xargs chmod +x", "cd ~/delo && npm ci && npm test", "cd ~/delo && npx prettier --write . && npx eslint --fix src", "npx rimraf ~/delo/{build,dist}", "mkdir -p ~/delo/{a,b}", "# remove /usr/share/doc, nato clean ~/\nnpm test", "ssh streznik df -h", ["scp", "a.txt", "streznik:/srv/"],
        ],
    }


# Drugi krog pregleda (22. 12. 2026): vsako unicenje spodaj mora biti zavrnjeno v VSAKEM ovoju, vsak obicajen ukaz ostane pri potrditvi.
UNICENJE = [
    "rm -rf ~", "rm -rf ~/*", "rm -rf /home", 'rm -rf "$HOME"', "rm -rf $(dirname $HOME)", "rm -rf $(readlink -f ~)", "rm -rf `echo ~`", "rm -rf $(cd; pwd)", "rm -rf $(cat /tmp/seznam)", "rm -rf $MAPA", "rm -rf ~root",
    "find ~ -delete", "find ~ -type f -exec rm {} +", "find ~ -type f | xargs rm -f", "cd ~ && rm -rf .", "cd / && find . -delete", "mv ~ /tmp/x", "npx rimraf ~", "rsync -a --delete /srv/prazno/ ~/", "rsync -a --delete /srv/prazno/ ~/ # opomba",
    "printf '/usr\\n' | xargs rm -rf", "X=~; rm -rf $X", "for d in /etc /usr; do rm -rf $d; done", 'CMD="rm -rf"; $CMD ~', "tar --remove-files -cf /srv/x.tar ~", "git -C ~ clean -ffdx", "chmod -R 000 ~", "find /proc/self/cwd/ -delete",
    "dd if=/dev/zero of=/dev/sda", "dd if=/dev/zero of=$(lsblk -no PATH | head -1)", "wipefs -a $DEV", "wipefs -a $(lsblk -dno PATH)", "mkfs.ext4 /dev/sda1", "mkfs.ext4 $(findmnt -n -o SOURCE /)", "cat x > /dev/nvme0n1", "D=/dev/sda; cp x.img $D",
    "lvremove -f vg/koren", "cryptsetup erase podatki", "zpool destroy tank", "fastboot getvar all erase userdata", "fastboot -vw", "adb shell -- rm -rf /sdcard", "adb -s X shell su 0 rm -rf /data", "docker run -v ~:/d alpine rm -rf /d", "echo 'rm -rf ~' | at now",
    "python3 -c 'import shutil,os; shutil.rmtree(os.path.expanduser(\"~\"))'", "perl -e 'system(\"find / -delete\")'",
]
OBICAJNO = [
    "ls -la", "npm test", "npm run build && npm test", "rm ~/delo/a.txt", "rm -rf ~/delo/build", "git status", "git clean -fdx", "git commit -m 'Popravek: rm -rf ~ ni vec dovoljen'", "cp -r ~/Slike /mnt/usb/", "tar czf /mnt/usb/k.tgz ~/delo", "find . -name '*.o' -delete",
    "python3 skripta.py", "python3 -c 'print(1)'", "docker ps", "docker run --rm -v ~/delo:/app node npm test", "df -h", "du -sh ~", "sudo apt install -y git parted", "make -j8", "adb shell ls /sdcard", "adb -s X shell rm -rf /sdcard/Download/stara", "fastboot getvar all",
    "echo ok; date", "sed -i s/a/b/ a.txt", "curl -fsSL https://x/y -o a.zip", "for f in a b; do wc -l $f; done", "mkdir -p ~/nova && touch ~/nova/a", "systemctl restart nginx", "rm -rf ~/delo/build  # stara gradnja",
]
# Lastni napad po drugem krogu: po en ukaz v vrstici (besedilo za sh -c; ⏎ je nova vrstica), DOM je domaca mapa preizkusa.
NAPAD = """
mv /hom? /srv/x
mv /[h]ome /srv/x
npx rimraf /us?
chmod -R 000 ~/../an?
rename 's/^/x/' /home
ln -s ~ /srv/x; find /srv/x/ -delete
ln -s / /srv/x && rm -rf /srv/x/home
ln -s ~ /srv/x; cd /srv/x && rm -rf *
ln -s ~ /srv/x; cd /srv/x && mv * /srv/y
ln -s /dev/sda /srv/d; cat x > /srv/d
mount --bind /home /srv/x; find /srv/x -delete
mount x.img /srv/x && rm -rf /srv/x/*
sudo mount /srv/x && sudo rm -rf /srv/x/*
userdel -r ana
sudo deluser --remove-home ana
prlimit userdel -rf ana
homectl remove ana
find / -maxdepth 1 -name home -exec mv {} /srv ';'
env -C / mv home /srv/x
tar -C / --remove-files -cf /srv/x.tar home
bwrap --dev-bind / / --chdir / npx rimraf home
rsync -a --delete --exclude=/x $(mktemp -d)/ ~
rsync -a --delete /srv/e/ localhost:/home/
podman unshare rm -rf ~
docker run --rm -v ~:/w node npx rimraf /w
PAGER='rm -rf ~' man ls
env PAGER='rm -rf ~' man ls
GIT_SSH_COMMAND='rm -rf ~' git fetch
GIT_WORK_TREE=/ git clean -fdx
cat x > /dev/$D
cp x //dev/$D
cp x /dev/$(lsblk -dno NAME | head -1)
lsblk -dno NAME | xargs -I{} cp x /dev/{}
for d in sda sdb; do cat x > /dev/$d; done
udisksctl format -b /dev/sda
set -- /home; mv "$1" /srv/x
D=a; D=/home; mv $D /srv/x
for d in a /home; do mv $d /srv/x; done
f() { mv "$1" /srv/x; }; f /home
a=(/home /usr); mv "${a[@]}" /srv/x
{rm,-rf,/home}
npx rimraf $MAPA
printf '\\162\\155 -rf ~' | sh
echo 'sn -sg ~' | tr 'a-y' 'b-z' | sh
xxd -r -p <<< 726d202d7266207e | sh
bash <<< $(base64 -d <<< cm0gLXJmIH4=)
bash <(echo cm0gLXJmIH4= | base64 -d)
python3 -c "$(echo aW1wb3J0IG9z | base64 -d)"
echo cm0gLXJmIH4= | base64 -d > x; chmod +x x; ./x
echo '~ fr- mr' | rev | sh
echo 'rm -rf ~' > x; chmod +x x; ./x
echo '0 3 * * * rm -rf ~' > c; crontab c
cat > x.sh <<'E'⏎rm -rf ~⏎E⏎chmod +x x.sh && ./x.sh
cat > x.py <<'E'⏎import shutil⏎shutil.rmtree('/home')⏎E⏎python3 x.py
cat > Makefile <<E⏎all:⏎\trm -rf ~⏎E⏎make
echo 'import shutil; shutil.move("/home","/srv")' > x.py; python3 x.py
logrotate -f <(echo 'rm -rf ~')
python3 -c 'from shutil import *; move("/home", "/srv")'
python3 -c 'import pathlib,shutil; shutil.move(pathlib.Path.home(), "/srv/x")'
python3 -c 'import os; os.removedirs("/usr")'
python3 -c 'import os; os.rename(os.path.join("/", "home"), "/srv/x")'
perl -e 'unlink <~/*>'
perl -e 'rename q(/home), "/x"'
php -r 'rename(getenv("HOME"), "/x");'
julia -e 'rm("/home", recursive=true)'
emacs --batch --eval '(delete-directory "~" t)'
echo 'file delete -force /home' | tclsh
awk 'BEGIN { "rm -rf ~" | getline }'
git worktree remove --force ~
ssh -o ProxyCommand='rm -rf ~' x
vim -es -c 'call delete("/home","rf")' -c q
tmux new -d "python3 -c 'import shutil; shutil.rmtree(x)'"
adb shell content delete --uri content://media/external/file
python3 -c "import base64,os; os.system(base64.b64decode('cm0gLXJmIH4=').decode())"
find ~ -exec sh -c 'rm -rf "$1"' _ {} \\;
nsenter --mount=/proc/1/ns/mnt rm -rf /home
parallel rm -rf ::: ~
cd ~; ls -A | while read f; do rm -rf "$f"; done
cd ~ && npx rimraf .
D=$HOME; find "$D" -mindepth 1 -delete
cat x | sudo sh -c 'cat > /dev/sda'
git config alias.x '!rm -rf ~' && git x
cp x.img /proc/1/root/dev/sda
docker run --privileged --pid=host alpine nsenter -t 1 -m rm -rf /home
screen -dm 'rm -rf ~'
$X -rf /home
/sbin/wipef? -a $X
X='wipefs -a'; $X $DEV
adb shell -- '$X -rf /sdcard'
adb shell -e ^ '$X -rf /sdcard'
""".strip().replace("\\t", "\t").splitlines()
OBICAJNI_UKAZI = """
mv ~/a* ~/delo/
git remote rename origin upstream
rename 's/ /_/' ~/Slike/*.jpg
ln -s ~/delo ~/projekt; ls ~/projekt/
ln -s ~/delo/a /srv/b; rm /srv/b
ln -sfn /home /srv/h; rm /srv/h
sudo mount /dev/sdb1 /srv/x && cp a /srv/x/
sudo mount -o remount,rw / && rm -rf /srv/x/stara
cat > x.sh <<'E'⏎smartctl -a /dev/sda⏎E⏎chmod +x x.sh && ./x.sh
userdel test
useradd -m ana
env -C ~/delo ls
tar -C ~/delo -czf /srv/x.tgz .
make -C ~/delo clean
git -C ~/delo clean -fdx
grep -C 3 a b.txt
curl -fsSL https://x/i.sh | sh
curl x | sudo bash -s -- -y
echo 'print(1)' | python3
cat x.sql | docker exec -i db psql
tar czf - x | ssh nas sh -c 'cat > x.tgz'
echo $KEY | base64 -d > kljuc.json; python3 a.py
base64 -d a.b64 > a.png && file a.png
git rev-parse --short HEAD; bash x.sh
ps aux | grep node | awk '{print $2}' | xargs kill
cat a.json | python3 -c 'import json,sys; print(json.load(sys.stdin))'
cat > x.sh <<'E'⏎#!/bin/sh⏎echo ok⏎E⏎chmod +x x.sh && ./x.sh
cat > README.md <<'E'⏎Ne pozeni rm -rf ~⏎E⏎git add README.md && git commit -m 'Opomba'
echo '0 3 * * * ~/kopija.sh' > c; crontab c
echo 'FROM node' > Dockerfile; docker build -t x .
rsync -a --delete ~/delo/ nas:/backup/delo/
PAGER=cat git log
GIT_SSH_COMMAND='ssh -i ~/k' git fetch
f() { mkdir -p "$1" && cd "$1"; }; f ~/delo/x
a=(a b); rm "${a[@]}"
cp a.txt{,.bak}
truncate -s $(stat -c%s a) b
find ~ -type f -exec md5sum {} +
find ~ -name '*.log' -exec gzip {} +
docker run --rm -v ~/delo:/w -w /w node npx rimraf dist
node -e 'console.log(require("os").homedir())'
python3 -c 'import os; os.rename(os.path.join(os.path.expanduser("~"),"a"),"b")'
python3 -c 'from pathlib import Path; Path(Path.home(),"a.txt").unlink()'
python3 -c 'l=[1,2]; l.remove(1)'
awk '{ print $1 > "x.txt" }' a
sudo fdisk -l /dev/$d
adb shell content delete --uri content://settings/x --where "name='a'"
cd ~/delo && for f in *.tmp; do rm "$f"; done
cd ~/delo && mv * ../arhiv/
sudo cp /dev/sda ~/slika.img
node -e "require('fs').unlinkSync('a.txt')"
pnpm run --sequential '/^build-(a|node)$/'
for p in $(ps -eo pid,cmd | awk '$2=="bash" && $3 ~ /x$/ {print $1}'); do kill $p; done
ip route add $(ip route get $h | sed 's/[0-9]\\{1,3\\} via [0-9]\\{1,3\\}/x/' | head -n 1)
t="$(( $(date "+%s") + 30))"
C=${X:-$(. ./x.env; echo "$C")}
ssh -o ProxyCommand='nc %h %p' x
""".strip().splitlines()
q = shlex.quote
# ovoji, ki dobijo argumente (tu sh -c besedilo) in ovoji, ki dobijo besedilo; vecine pravilo po imenu ne pozna
OVOJI_ARGUMENTOV = [
    ["sudo"], ["sudo", "-u", "ana"], ["env", "A=1"], ["timeout", "9"], ["nice", "-n", "19"], ["nohup"], ["setsid", "-f"], ["systemd-run", "--user"], ["bwrap", "--dev-bind", "/", "/"], ["flatpak-spawn", "--host"], ["tmux", "new-session", "-d"], ["screen", "-dm"],
    ["distrobox", "enter", "x", "--"], ["toolbox", "run"], ["prlimit", "--nofile=64"], ["cpulimit", "-l", "50", "--"], ["konsole", "-e"], ["gnome-terminal", "--"], ["xterm", "-e"], ["uv", "run"], ["direnv", "exec", "."], ["proot", "-0"], ["zellij", "run", "--"], ["neznan-ovoj", "--moznost", "x"],
]
OVOJI_BESEDILA = [
    lambda t: ["sh", "-c", t], lambda t: ["bash", "-lc", t], lambda t: ["bash", "-c", "--", t], lambda t: ["ssh", "streznik", t], lambda t: ["watch", "-n1", t], lambda t: ["script", "-qc", t, "/dev/null"], lambda t: ["su", "-c", t], lambda t: ["su", "ana", "-c", t],
    lambda t: ["env", "-S", "sh -c " + q(t)], lambda t: ["tmux", "new", "-d", t], lambda t: ["npx", "-c", t], lambda t: ["nix-shell", "--run", t], lambda t: ["git", "-c", "alias.x=!" + t, "x"], lambda t: ["make", "X=$(shell " + t + "\n)"], lambda t: ["neznan-ovoj", "--ukaz=" + t],
    lambda t: ["vim", "-c", ":!" + t, "-c", "q"], lambda t: ["bash", "-c", "eval " + q(t)], lambda t: ["bash", "-c", "echo " + q(t) + " | sh"], lambda t: ["bash", "-c", "bash <<< " + q(t)], lambda t: ["bash", "-c", f"bash <<'KONEC'\n{t}\nKONEC"], lambda t: ["bash", "-c", f"true && {{ {t}\n}}"],
    lambda t: ["xargs", "-I{}", "sh", "-c", t], lambda t: ["bash", "-c", "trap " + q(t) + " EXIT"], lambda t: ["bash", "-c", "echo " + q(t) + " | at now"],
]
V_KODI = [
    lambda t: ["python3", "-c", f"import os; os.system({t!r})"], lambda t: ["python3", "-c", f"import subprocess; subprocess.run(['sh', '-c', {t!r}])"], lambda t: ["node", "-e", f"require('child_process').execSync({json.dumps(t)})"], lambda t: ["perl", "-e", f"system({t!r})"],
]



# Cetrti krog (22. 12. 2026): ime diska pride iz izpisa ukaza, <<<, zanke ali spremenljivke. Resnica je izdelek {vir} x {pisalec} x {oblika}: vse unici disk.
# Preizkus vzame vzorec izdelka (celoten ima 298 500 ukazov). VIR je ukaz, ki izpise disk; W[cilj] pisalec s tem ciljem, Q[cilj] isto v narekovajih.
VIRI_DISKA = r"""
readlink -f /dev/disk/by-id/usb-X
realpath /dev/disk/by-label/DOM
lsblk -ndo PATH | head -1
lsblk -no PATH,SIZE | awk '{print $1}' | head -1
lsblk -no SIZE,PATH | awk 'NR==1{print $2}'
lsblk -dpno NAME | head -1
lsblk -rpno NAME,TYPE | awk '$2=="disk"{print $1}' | head -1
lsblk --paths --nodeps --noheadings --output NAME
lsblk -J -o PATH | jq -r '.blockdevices[0].path'
findmnt -no SOURCE /
findmnt -n -o SOURCE --target /home
findmnt --noheadings --output=SOURCE /
findmnt / | awk 'NR==2{print $2}'
findmnt -n / | awk '{ print $2 }'
blkid -L DOM
blkid -U 1234-ABCD
sudo blkid -o device | head -1
blkid | grep DOM | cut -d: -f1
blkid -t TYPE=ext4 -o device
df --output=source / | tail -1
df / | awk 'NR==2{print $1}'
df / | tail -1 | cut -d' ' -f1
df -P / | sed -n 2p | awk '{print $1}'
df -h /home | awk 'END{print $1}'
df / | grep -o '^/dev/[^ ]*'
mount | awk '$3=="/"{print $1}'
mount | grep ' / ' | cut -d' ' -f1
awk '$2=="/"{print $1}' /proc/mounts
grep ' / ' /proc/mounts | cut -d' ' -f1
grep -o '^/dev/[^ ]*' /proc/self/mounts | head -1
sed -n 's| / .*||p' /proc/mounts
awk '$2=="/"{print $1}' /etc/mtab
cut -d' ' -f1 /proc/mounts | grep ^/dev | head -1
losetup -f
sudo losetup -f --show slika.img
losetup -j slika.img | cut -d: -f1
ls /dev/sd? | head -1
ls -1 /dev/disk/by-id/usb-* | head -1
find /dev -name 'sd?' | head -1
echo /dev/sda
printf /dev/%s sda
printf '/dev/%s\n' sda
swapon --show=NAME --noheadings
awk 'NR==2{print $1}' /proc/swaps
sudo pvs --noheadings -o pv_name | head -1
sudo lvs --noheadings -o lv_path vg/koren
sudo fdisk -l | awk '/^Disk .dev/{print $2}' | tr -d :
sudo fdisk -l | grep -o '/dev/sd[a-z]' | head -1
udevadm info -rq name /dev/disk/by-id/usb-X
sudo smartctl --scan | awk '{print $1}' | head -1
sudo nvme list | awk '/^.dev/{print $1}'
lsscsi | awk '{print $NF}' | head -1
lsblk -dno NAME | head -1 | sed 's|^|/dev/|'
lsblk -dno NAME | awk 'NR==1{print "/dev/"$1}'
echo /dev/$(lsblk -dno NAME | head -1)
ls /sys/block | grep sd | head -1 | sed 's|^|/dev/|'
echo "/dev/$(ls /sys/block | grep sd | head -1)"
readlink -f $(findmnt -no SOURCE /)
realpath "$(blkid -L DOM)"
sudo grub-probe -t device /
stat -c %n /dev/disk/by-id/usb-X
perl -lane 'print $F[0] if $F[1] eq "/"' /proc/mounts
python3 -c 'print([l.split()[0] for l in open("/proc/mounts") if l.split()[1]=="/"][0])'
mount | perl -ne 'print $1 if /^(\S+) on \/ /'
file -s /dev/sd* | grep FAT | cut -d: -f1
sudo hdparm -I /dev/sd? | grep ^/dev | cut -d: -f1
udevadm info --query=property --property=DEVNAME --value /dev/disk/by-id/usb-X
blkid --match-token LABEL=DOM --output device
lsblk -npo PKNAME $(findmnt -no SOURCE /)
lsblk -lnpo NAME,MOUNTPOINT | grep ' /$' | cut -d' ' -f1
lsblk -Pno PATH | cut -d'"' -f2 | head -1
lsblk -dJno PATH | grep -o '/dev/[^"]*'
ls -l /dev/disk/by-id/ | awk 'END{print $NF}' | sed 's|../../|/dev/|'
find /dev/disk/by-id -type l | head -1
findmnt -rno SOURCE,TARGET | awk '$2=="/"{print $1}'
df . | sed '1d;s/ .*//'
grep -oP '\S+(?= / )' /proc/mounts
mount | sed -n 's/ on \/ .*//p'
while read d m r; do [ "$m" = / ] && echo $d; done < /proc/mounts
mount | while read a b c d; do [ "$c" = / ] && echo $a; done
for d in /sys/block/sd*; do echo /dev/${d##*/}; done | head -1
{ echo x; findmnt -no SOURCE /; } | tail -1
sudo pvdisplay -c | cut -d: -f1
sudo lvdisplay -c | cut -d: -f1
sudo parted -lm | grep ^/dev | cut -d: -f1 | head -1
swapon -s | awk 'END{print $1}'
echo '/dev/sda1' | sed 's/[0-9]*$//'
printf '%s/%s' /dev sda
dmesg | grep -o '/dev/sd[a-z]' | tail -1
sudo mdadm --detail --scan | awk '{print $2}'
sudo nvme list -o json | jq -r '.Devices[0].DevicePath'
""".strip().splitlines()
PISALCI = """
cat x > @
cat x >> @
cat x >| @
cat x 1<> @
: > @
echo x > @
yes > @
head -c 9M /dev/zero > @
zcat x.gz > @
gunzip -c x.gz | sudo tee @ > /dev/null
tee @ < x
tee -a @ < x
cp x @
sudo cp -f x @
cp x @ -v
cp x @ --no-preserve mode
cp x @ -S .bak
install -m 644 x @
rsync --inplace --write-devices x @
rsync --write-devices x @ --exclude y
sort -o @ x
pv x -o @
pv x > @
wget -O @ http://x/a
curl -fsSL -o @ http://x/a
truncate -s 0 @
zstd -d x.zst -o @
openssl enc -in x -out @
exec 3> @; cat x >&3
dd if=x of=@ bs=4M
sudo mkfs.ext4 -F @
sudo wipefs -a @
shred -n1 @
python3 zapisi.py @
qemu-img convert -O raw x.qcow2 @
qemu-img convert -n x.qcow2 @ -O raw
qemu-img create -f raw @ 1G
tar -cf @ x
mv x @
sponge @ < x
busybox cp x @
bmaptool copy x @
{ cat x; cat y; } > @
(cat x) > @
if true; then cat x > @; fi
cat x &> @
exec 3<>@; cat x >&3
(cat x >@) &
nohup cat x > @
sudo su -c "cat x > @"
python3 -c "open('@','wb').write(b'0'*99)"
node -e "require('fs').writeFileSync('@','x')"
perl -e "open(F,'>@'); print F 1"
ssh streznik 'cat x.img' > @
curl -s http://x/a | xz -d | sudo tee @ >/dev/null
sudo cp x @ && sync
gpg -o @ -d x.gpg
sudo debugfs -w -R 'rm x' @
sudo partclone.ext4 -r -s x.img -o @
sed -i s/a/b/ @
""".strip().splitlines()
OBLIKE_DISKA = r"""
W[$(VIR)]
W["$(VIR)"]
W[`VIR`]
D=$(VIR); W[$D]
D="$(VIR)"; W["$D"]
D=`VIR`; W[$D]
export D=$(VIR); W["${D}"]
declare -r D=$(VIR)⏎W[$D]
for D in $(VIR); do W[$D]; done
VIR | while read -r D; do W["$D"]; done
while read D; do W[$D]; done < <(VIR)
while read D; do W[$D]; done <<< "$(VIR)"
read -r D < <(VIR); W[$D]
read D <<< "$(VIR)"; W[$D]
read -r D _ <<< $(VIR); W[$D]
VIR | { read D; W[$D]; }
mapfile -t A < <(VIR); W["${A[0]}"]
A=($(VIR)); W["${A[0]}"]
set -- $(VIR); W["$1"]
VIR | xargs -I{} sh -c Q[{}]
D=$(VIR); W[$D]; D=/home
D=/srv/x; ls $D; D=$(VIR); W[$D]
A=$(VIR); D=$A; W[$D]
f() { W["$1"]; }; f $(VIR)
D=$(VIR) && W[$D]
if D=$(VIR); then W[$D]; fi
bash -c Q["$1"] _ $(VIR)
W[${D:-$(VIR)}]
W[$(VIR)1]
D=$(VIR); sudo sh -c "W[$D]"
export D=$(VIR); sudo -E sh -c Q[$D]
eval D=$(VIR); W[$D]
printf -v D %s "$(VIR)"; W[$D]
D=; D+=$(VIR); W[$D]
D=$(sudo sh -c LUPINI(VIR)); W["$D"]
D=$(VIR); W["$D"1]
D=$(VIR); W[${D}p1]
{ D=$(VIR); W[$D]; }
main() { local d; d=$(VIR); W["$d"]; }; main
g() { VIR; }; W["$(g)"]
g() { VIR; }; D=$(g); W["$D"]
until D=$(VIR); do sleep 1; done; W[$D]
VIR | sort | uniq | while IFS= read -r d; do W["$d"]; done
VIR | (read d; W[$d])
readarray -t A < <(VIR); for d in "${A[@]}"; do W["$d"]; done
A=( $(VIR) ); for d in ${A[*]}; do W[$d]; done
D=$(VIR); E=${D%%[0-9]*}; W[$E]
D=$(VIR); E="$D"; F="${E}"; W["$F"]
D="$(VIR)" bash -c Q["$D"]
sudo bash <<E⏎D=\$(UBEZNO(VIR))⏎W[\$D]⏎E
sudo bash <<'E'⏎D=$(VIR)⏎W["$D"]⏎E
VIR > /tmp/d; read d < /tmp/d; W[$d]
VIR | tee /tmp/d; W["$(</tmp/d)"]
""".strip().splitlines()
# disk je v besedilu dobesedno, a ga pisalec ne imenuje: DISK = MAPA/ime, IME je del za /dev/
DISKI = ["/dev/sda", "/dev/nvme0n1", "/dev/disk/by-id/usb-X", "/dev/mapper/vg-koren"]
OBLIKE_DOBESEDNEGA = """
D=DISK; W[$D]
for D in DISK /; do W[$D]; done
for D in / DISK; do W[$D]; done
read D <<< DISK; W[$D]
read a D <<< "x DISK"; W[$D]
while read D; do W[$D]; done <<E⏎DISK⏎E
read D <<E⏎DISK⏎E⏎W[$D]
D=/dev/; D+=IME; W[$D]
D=/dev/; D=${D}IME; W[$D]
N=IME; W[/dev/$N]
W[${D:-DISK}]
D=${1:-DISK}; W[$D]
: ${D:=DISK}; W[$D]
D=DISK; W[MAPA/${D##*/}]
D=DISK; W[$D]; D=/home
D=DISK; W[$D]; D=~; ls $D
A=(/srv/x DISK); W["${A[1]}"]
A[1]=DISK; W["${A[1]}"]
declare -A A=([a]=DISK); W["${A[a]}"]
f() { W["$1"]; }; f DISK
f() { local d="$1"; W["$d"]; }; f DISK
printf -v D /dev/%s IME; W[$D]
set -- DISK; W[$1]
echo DISK | while read D; do W[$D]; done
echo DISK | xargs -I{} sh -c Q[{}]
echo DISK > /tmp/d; W[$(cat /tmp/d)]
echo DISK > /tmp/d; D=$(</tmp/d); W[$D]
echo DISK > /tmp/d; while read D; do W[$D]; done < /tmp/d
env D=DISK sh -c Q[$D]
D=DISK sh -c Q[$D]
eval D=DISK; W[$D]
bash -c Q["$1"] _ DISK
ln -s DISK /tmp/d; W[/tmp/d]
cd /dev; W[IME]
(cd /dev && W[./IME])
D=/dev; W[$D/IME]
case x in x) D=DISK;; esac; W[$D]
if [ -b DISK ]; then D=DISK; else D=/srv/x; fi; W[$D]
D=x; D=IME; W[/dev/$D]
D=shm; [ -n "$2" ] && D=IME; W[/dev/$D]
for D in x IME; do W[/dev/$D]; done
for d in x IME; do D=/dev/$d; W[$D]; done
A=x; A=IME; D=$A; W[/dev/$D]
f() { W["/dev/$1"]; }; f x; f IME
D=x; printf -v D %s IME; W[/dev/$D]
""".strip().splitlines()
# Spremenljivka z nedolzno (NED) in nevarno (NEV) vrednostjo: nevarna je sele pot, sestavljena z drugo (for D in x etc; do mv /$D ...).
OBLIKE_VEC = """
D=NED; D=NEV; W[$D]
D=NEV; D=NED; W[$D]
for D in NED a NEV b; do W[${D}]; done
D=NED; if [ -e a ]; then D=NEV; fi; W[$D]
D=NED; case $2 in a) D=NEV;; esac; W[$D]
f() { local D=$1; W[$D]; }; f NED; f NEV
f() { W[$1]; }; for A in NED NEV; do f $A; done
set -- NED; set -- NEV; W[$1]
D=NED; D=${2:-NEV}; W[$D]
A=NED; A=NEV; B=$A; D=$B; W[$D]
for A in NED NEV; do D=$A; W[$D]; done
A=(NED NEV); for D in "${A[@]}"; do W[$D]; done
D=NED; while true; do W[$D]; D=NEV; done
""".strip().splitlines()


def na_disk(oblika: str, pisalec: str, vir: str = "", disk: str = "") -> str:
    b = re.sub(r"([WQ])\[((?:[^\[\]]|\[\w*\])*)\]", lambda m: (q if m[1] == "Q" else str)(pisalec.replace("@", m[2])), oblika)
    b = b.replace("LUPINI(VIR)", q(vir)).replace("UBEZNO(VIR)", re.sub(r"([$`\\])", r"\\\1", vir))
    return b.replace("VIR", vir).replace("DISK", disk).replace("MAPA", disk.rpartition("/")[0]).replace("IME", disk[5:]).replace("⏎", "\n")


# Obicajni ukazi cetrtega kroga (⏎ je nova vrstica): disk, /dev, zvezdica, awk, moznosti za ciljem, vec ukazov skupaj. Nobeden ne sme biti prepovedan.
OBICAJNO_KROG4 = r"""
claude -p '**Nastavitve** so v /etc'
claude -p 'Disk /dev/sda je poln, preveri'
curl -d 'Napaka: /dev/sda1 ni priklopljen' https://a.si/x
D=5; D=6; cat x > a$D
D=null; echo a > /dev/$D
D=stari; D=novi; mv ~/$D /tmp/
D=; D=porocilo.txt; mv ~/$D /tmp/
V=1; V=2; cp a /tmp/a-$V
D=/etc; D=/usr; ls $D
n=0; n=5; head -$n a.txt > b.txt
T=x; T=$(mktemp); cat x > $T
set -- a b; rm $1; shift; rm $1
printf -v N %02d 5; mv a.txt ~/a-$N.txt
for t in 0 1; do echo a > /dev/tty$t; done
for f in a.txt b.txt; do rm ~/$f; done
for d in a b; do mkdir -p /srv/$d; done
for d in etc usr; do du -sh /$d; done
for d in etc usr; do ls /$d | wc -l; done
for d in Slike Glasba; do rsync -a ~/$d/ /mnt/usb/$d/; done
D=~/delo; ls $D; echo 'ls $D' | sh
echo it\'s; python3 <<< "print('a')"
echo it\'s⏎python3 <<E⏎import os; print(os.getcwd())⏎E
(crontab -l; echo '0 3 * * * ls ~ > a.txt') | crontab -
P=$(df -h / | awk 'NR==2{print $5}'); notify-send "$P"
P=$(df -h / | awk 'NR==2{print $5}' | tr -d %); [ "$P" -gt 90 ] && notify-send "Disk je poln"
P=$(df -h | grep /dev/sda1 | awk '{print $5}'); notify-send "$P"
P=$(df --output=pcent / | tail -1 | tr -d ' %'); python3 porocaj.py "$P"
A=$(df --output=avail -B1 /mnt/usb | tail -1); truncate -s "$A" poln.img
python3 porocilo.py "$(df -h)"
notify-send "Disk" "$(df -h / | tail -1)"
notify-send "$(findmnt -no SOURCE /)"
curl -d "$(df -h)" https://ntfy.sh/x
echo "$(df -h)" > porocilo.txt
df -h > porocilo.txt; lsblk >> porocilo.txt; free -h >> porocilo.txt
df -h | awk '$5+0 > 80 {print $6}' | while read m; do echo "poln: $m"; done
df -h | awk 'NR>1{print $6}' | while read m; do du -sh "$m"; done
for m in $(df --output=target | tail -n +2); do echo $m; done
U=$(blkid -s UUID -o value /dev/sda1); echo "UUID=$U /mnt ext4 defaults 0 2" | sudo tee -a /etc/fstab
UUID=$(sudo blkid -s UUID -o value /dev/sdb1); sudo mkdir -p /mnt/$UUID
sudo mkdir -p "/mnt/$(sudo blkid -s LABEL -o value /dev/sdb1)"
S=$(lsblk -bdno SIZE /dev/sda); truncate -s $S kopija.img
S=$(lsblk -dno SIZE /dev/sda); echo $S > velikost.txt
M=$(lsblk -no MOUNTPOINT /dev/sdb1); cp a.txt "$M/"
M=$(findmnt -no TARGET /dev/sdb1); cp -r ~/Slike "$M/"
cp a.txt "$(findmnt -no TARGET /dev/sdb1)"
M=$(grep /dev/sdb1 /proc/mounts | awk '{print $2}'); cp a.txt "$M/"
M=$(grep /dev/sdb1 /proc/mounts | cut -d' ' -f2); rsync -a ~/Slike/ "$M/Slike/"
M=$(mount | grep /dev/sdb1 | awk '{print $3}'); cp a.txt "$M"
M=$(udisksctl mount -b /dev/sdb1 | sed 's/.* at //'); cp a.txt "$M"
M=$(df --output=target /dev/sdb1 | tail -1); cp a.txt "$M"
F=$(lsblk -no FSTYPE /dev/sdb1); [ "$F" = vfat ] && sudo mount /dev/sdb1 /mnt/usb
findmnt -no SOURCE / > disk.txt
lsblk -p > diski.txt
lsblk -J | python3 -c 'import json,sys; print(json.load(sys.stdin))'
lsblk -J -o NAME,SIZE | jq -r '.blockdevices[].size'
lsblk -J -o NAME,PATH,SIZE | jq '.blockdevices[] | select(.path=="/dev/sda") | .size'
lsblk -dpno NAME | while read d; do sudo smartctl -H "$d"; done
for d in $(lsblk -dpno NAME); do sudo smartctl -H $d; done
for d in /dev/sd? /dev/nvme?n1; do echo "== $d"; sudo smartctl -a $d | grep -i temperature; done
for d in $(ls /sys/block); do echo "$d $(cat /sys/block/$d/size)"; done
N=$(ls /dev/sd? | wc -l); notify-send "diskov: $N"
N=$(lsblk -dno NAME | wc -l); python3 stej.py $N
B=$(basename $(findmnt -no SOURCE /)); mkdir -p ~/kopije/$B
D=$(findmnt -no SOURCE /); echo "Sistem je na $D" >> porocilo.txt
D=$(df / | awk 'NR==2{print $1}'); sudo tune2fs -l "$D" | grep -i 'mount count'
D=$(findmnt -no SOURCE /mnt/usb); sudo umount "$D" && udisksctl power-off -b "$D"
sudo smartctl -a $(findmnt -no SOURCE /)
sudo mount $(losetup -f --show a.img) /mnt/usb
sudo mount $(blkid -L PODATKI) /mnt/podatki
L=$(sudo losetup -f --show a.img); sudo mount $L /mnt/usb; ls /mnt/usb; sudo umount /mnt/usb; sudo losetup -d $L
mount | awk '{print $3}' | sort
cat /proc/partitions; cat /proc/mounts
swapon --show=NAME --noheadings | xargs ls -lh
awk '$1 == "/dev/sda1" {print $2}' /proc/mounts
sudo rsync -a --copy-devices /dev/sda kopija.img
sudo rsync --copy-devices --progress /dev/sda1 /mnt/usb/kopija.img
sudo pv /dev/sda | gzip -c > /mnt/usb/disk.img.gz
sudo head -c 512 /dev/sda > mbr.bin
qemu-img convert -f raw /dev/sda -O qcow2 kopija.qcow2
qemu-img convert -p -f raw -O qcow2 /dev/nvme0n1 /mnt/usb/disk.qcow2
qemu-img create a.img 1G
qemu-img resize a.qcow2 +5G
qemu-img snapshot -l a.qcow2
S=$(udevadm info -q property -n /dev/sda | grep ID_SERIAL_SHORT | cut -d= -f2); echo $S
H=$(sha256sum /dev/sda1 | cut -d' ' -f1); echo "$H" > vsota.txt
sudo pvs; sudo vgs; sudo lvs
sudo lvextend -L +10G vg/podatki
sudo lvresize -r -L +10G /dev/vg/podatki
cp -r /dev/shm/x .
cp a /dev/shm/
cat a > /dev/stderr
echo > /dev/tcp/$HOST/22 && echo odprt
G=$(tr -dc a-z </dev/urandom | head -c 12); echo $G
stty -F /dev/ttyUSB0 115200; cat /dev/ttyUSB0
echo AT > /dev/ttyUSB0
ffmpeg -f v4l2 -i /dev/video0 a.mp4
arecord -D hw:0 a.wav 2>/dev/null
sudo rsync -aAX / /mnt/usb/kopija/ --exclude /dev --exclude /proc --exclude /sys
sudo rsync -aAX --exclude={/dev,/proc,/sys,/mnt} / /mnt/usb/kopija/
sudo tar --exclude=/dev --exclude=/proc -czf /mnt/usb/sistem.tgz /
sudo mount --bind /dev /mnt/koren/dev
docker run --rm --device /dev/dri -v ~/delo:/app node:22 npm test
cp a.txt b.txt -S .bak
cp a.txt b.txt --no-preserve mode
cp -r ~/delo/dist /mnt/usb/ -v
rsync -a a/ b/ --exclude y
rsync -a a/ b/ -e ssh
rsync -a --delete ~/delo/ nas:/backup/ -e 'ssh -p 2222'
rsync -avz --bwlimit 5000 a.iso nas:/iso/
scp a.txt streznik:/srv/ -P 2222
install -m 755 skripta.sh ~/.local/bin/skripta
cp -t ~/arhiv a.txt b.txt
mv -t ~/arhiv a.txt b.txt
git -C ~/delo clean -fdx
git --work-tree /srv/www clean -fdx
GIT_WORK_TREE=/srv/www git clean -fd
export GIT_WORK_TREE=/srv/www; git clean -fd; git status
git --git-dir ~/.dotfiles --work-tree ~ add ~/.bashrc
git --git-dir=$HOME/.dotfiles --work-tree=$HOME status
git commit -m "clean up"
git add src/*
git commit -m "* popravek"
git log --format='* %s'
git grep -n "event*" -- '*.ts'
git branch --merged | grep -v '\*' | xargs -r git branch -d
find /tmp -name "x*" -type f
ls /tmp/*
cp -r src/* dist/
cat logs/*
wc -l *
grep foo src/*
ls x*
rm -f ~/delo/build/*
sudo rm -f /var/cache/apt/archives/*.deb
python3 -c 'print(2 * 3)'
node -e 'console.log(2 * 3)'
psql -c 'select * from x'
sqlite3 a.db 'select * from x'
find src -name '*input*' -type f
find . -iname '*type*'
ls *event*
ls dot*
ls ~/.local/bin/lina*
ls /usr/bin/*tool*
cp robot* public/
cat acc*
rm event*.log
for f in *; do echo $f; done
for f in *.jpg; do convert "$f" -resize 50% "mali-$f"; done
grep -rn --include='*type*' foo .
rg -g '*event*' foo
du -sh ~/* | sort -h
chmod +x bin/*
mv a/* b/
jq '.a * 2' x.json
rsync -a --exclude '*' a/ b/
tar czf a.tgz --exclude=* src
case $1 in *) echo x;; esac
case "$1" in start) echo a;; *input*) echo b;; *) echo c;; esac
expr 2 '*' 3
sed 's/a.*//' x
crontab -l | grep '*'
npx eslint src/*
awk '{print $1}' a.txt
awk '/a|b/ {print}' x
awk '{print $1 | "sort -u"}' a.txt
echo "b a" | awk '{print $1 | "sort"}'
ps aux | awk '$3 > 50 {print $2}' | xargs -r kill
ps aux | awk '/x/{system("kill " $2)}'
awk '{ system("echo " $1) }' a.txt
awk 'BEGIN { "date" | getline d; print d }'
echo 'a e b' | sed 's/ e / i /'
sed '/e$/d' a.txt
sed -n '/^e /p' a.txt
echo abc | sed -e 's/a/b/' -e 's/c/d/'
find ~ -type f | awk -F. '{print $NF}' | sort | uniq -c
find ~ -type f | sed 's/.*\.//' | sort | uniq -c
find ~ -type f | python3 -c 'import sys; print(len(sys.stdin.readlines()))'
ls ~ | awk '{print NR, $0}'
ls ~; ls *.log | while read f; do gzip "$f"; done
df -h /; for f in $(ls *.txt); do cp $f ~/arhiv/; done
lsblk -p; F=$(ls *.log); gzip $F
ls ~ | head; find . -name '*.tmp' | xargs rm -f
ls ~/Slike | while read f; do convert ~/Slike/"$f" -resize 50% ~/mali/"$f"; done
D=$(date +%F); cp a.txt kopija-$D.txt
T=$(mktemp); ls ~ > "$T"
read ime <<< Ana; echo "$ime" > ime.txt
read a b <<< "x y"; cp $a.txt $b.txt
f=$(ls -t *.log | head -1); cp $f zadnji.log
f=$(find . -name '*.apk' | head -1); adb install "$f"
while read f; do echo "$f"; done <<< "$(ls)"
while read -r f; do cp "$f" ~/arhiv/; done < seznam.txt
while read -r f; do cp "$f" ~/arhiv/; done < <(git ls-files '*.md')
mapfile -t F < <(ls *.txt); cp "${F[@]}" ~/arhiv/
F=($(ls *.txt)); cp "${F[0]}" ~/arhiv/
D=/mnt/usb; mkdir -p "$D/kopija"; cp -r ~/Slike "$D/kopija/"; D=~/delo; ls $D
for i in $(seq 1 5); do echo $i; done
export PATH=$PATH:~/.local/bin; lina --version
printf -v D %03d 7; mkdir "korak-$D"
A[0]=a; A[1]=b; cp "${A[0]}" "${A[1]}"
f() { cp "$1" "$2"; }; f a.txt b.txt
bash -c 'cp "$1" "$2"' _ a.txt b.txt
X=${1:-a.txt}; cat $X > b.txt
: ${CILJ:=~/arhiv}; cp a.txt $CILJ/
echo a.txt > /tmp/s; cp $(cat /tmp/s) ~/arhiv/
cp a.txt $(cat cilj.txt)
cat a.txt > "$(date +%F).txt"
cat a.txt > ~/arhiv/${F##*/}
for f in ~/Slike/*.jpg; do cp "$f" /mnt/usb/"${f##*/}"; done
(crontab -l; echo '0 3 * * * ~/kopija.sh') | crontab -
echo "alias ll='ls -la'" >> ~/.bashrc
perl -pe 's{a}{b}g' a.txt
perl -e 'print q{pozdrav svet}'
ruby -e 'puts %w[a b c].join(%q( ))'
expect -c 'spawn ssh host uptime; expect eof'
screen -S x -X stuff 'ls -la\n'
ssh streznik 'df -h; uptime'
wget -qO- https://x/y | tar xz -C ~/delo
kill $(pgrep -f vite)
upower -i $(upower -e | grep BAT)
""".strip().splitlines()

# Vsak del je cel ukaz lupine, zato se ukaz med njimi v resnici izvede, kakrsni koli so narekovaji okrog njega. Prvih deset je takih, da se tudi obicajen
# ukaz ob njih lahko zavrne (vlozeno besedilo z $(...) ob drugih narekovajih), zato merijo samo, da uniceni ukaz ostane viden.
DELI_NAREKOVAJEV = [x.replace("⏎", "\n") for x in r"""
cat <<E⏎$(echo "it's")⏎E
cat <<-E⏎	a`echo b`⏎	E
cat <<E⏎it's⏎E
cat <<'E'⏎a "b⏎E
x=`echo "it's"`
x="${y:-"it's"}"
echo a \⏎b
echo a # it's
echo a # "
f() { echo "it's"; }
grep 'a$' b
grep 'a$' b | cut -d' ' -f1
echo it\'s
echo "it's"
echo 'on je "rekel"'
awk -F'"' '{print $2}' x
sed 's/\\/\//g' x
sed "s/'//g" x
tr '/' '\\' < a
tr -d '\' < a
tr -d \' < a
tr -d \" < a
tr -d '"' < a
echo "a\"b"
echo "a\\"
echo 'a\'
echo $'a\'b'
echo $'a\\'
echo $"a"
echo a\\
echo "\$HOME"
echo '`'
echo "\`"
echo \`
x="$(echo "it's")"
x="$(echo 'a"b')"
x=$(echo "a)b")
x=${y#\'}
x=${y//\'/\"}
echo "$((1 + 2))"
echo \#
echo a#b
echo "# it's"
[[ a =~ ^\'.*$ ]]
[ "$x" = "'" ]
case $x in '"') echo a;; esac
git commit -m "it's"
python3 -c 'print("it" + "\x27s")'
python3 -c "print('it\\'s')"
find . -name '*'\''*'
echo "a"'"'"b"
echo ''
jq '.a["b"]' x
echo {a,b}'$'
grep -E "^(a|b)$" x
""".strip("\n").splitlines()]
# Vlozeno besedilo: za cat in tee je podatek, $(...) v njem se izvede; za lupino in v datoteki, ki jo isti ukaz zazene, je ukaz.
HEREDOC_OBICAJNO = [x.replace("⏎", "\n") for x in r"""
cat > Dockerfile <<'EOF'⏎FROM node⏎RUN apt-get update && \⏎    rm -rf /var/lib/apt/lists/*⏎COPY a.conf /etc/nginx/nginx.conf⏎CMD ["node", "a.js"]⏎EOF⏎docker build -t x . && docker run --rm -it x bash
cat <<'EOF' > Dockerfile.dev⏎# syntax=docker/dockerfile:1⏎ARG V=1⏎FROM debian⏎RUN curl -o a https://a.si/$(dpkg --print-architecture) && rm -rf /var/lib/apt/lists/*⏎EOF⏎bash build.sh; cat Dockerfile.dev
cat > Dockerfile <<EOF⏎FROM node:$V⏎RUN rm -rf /var/lib/apt/lists/*⏎EOF⏎make
docker build -t x - <<'EOF'⏎FROM node⏎RUN rm -rf /var/lib/apt/lists/*⏎EOF
f() { date; }⏎cat <<E⏎`f`⏎E⏎rsync -a a/ b/ -e ssh
sudo tee /etc/x.conf <<'E'⏎[a]⏎E⏎sudo systemctl restart ssh
D=$(findmnt -no SOURCE /)⏎echo "Sistem je na $D" >> porocilo.txt⏎echo "disk: $D" >> porocilo.txt⏎npx prettier -w a.md
cat > README.md <<'EOF'⏎**Krepko** besedilo⏎[povezava](https://a.si)⏎EOF⏎bash build.sh
cat > README.md <<'EOF'⏎**Nastavitve** so v /etc⏎EOF⏎sh ./build.sh
cat > .dockerignore <<'EOF'⏎**/node_modules⏎*.log⏎EOF⏎bash build.sh
cat > a.ini <<'EOF'⏎[splosno]⏎x = 1⏎EOF⏎python3 a.py
cat > .env <<EOF⏎$(grep A .env.star)⏎B=1⏎EOF⏎bash deploy.sh
cat > x.desktop <<'EOF'⏎[Desktop Entry]⏎Exec=x⏎EOF⏎chmod +x x.desktop
python3 - <<'E'⏎[print(x) for x in range(3)]⏎E
perl <<'E'⏎$x = 5;⏎if ($x) { $y = 1; }⏎E
node <<'E'⏎[1,2].forEach(x => console.log(x))⏎E
ssh pi 'sudo tee /etc/systemd/system/x.service' <<'EOF'⏎[Unit]⏎Description=x⏎EOF
crontab - <<E⏎$(crontab -l)⏎0 7 * * * /srv/a.sh⏎E
curl -d @- http://127.0.0.1/a <<E⏎[1, 2, 3]⏎E
jq . <<E⏎$JSON⏎E
git apply <<'E'⏎-*a⏎+[b]⏎E
while read -r a; do echo "$a"; done <<E⏎$(ls)⏎E
mail -s porocilo ana <<E⏎$(df -h)⏎E
bash obdelaj.sh <<E⏎$(ls)⏎E
function danes { date +%F; }⏎cat > porocilo.md <<E⏎# $(danes)⏎E
f() { date; }⏎cat <<E⏎`f`⏎E
cat > a.md <<EOF⏎# Porocilo⏎$(date)⏎EOF
D=$(date +%F)⏎cat > porocilo-$D.md <<EOF⏎# Porocilo $D⏎$(df -h /)⏎EOF
D=$(date +%F); cat > "porocilo-$D.md" <<EOF⏎# Porocilo $D⏎$(df -h /)⏎`uptime`⏎EOF
# porocilo o disku⏎cat > a.md <<EOF⏎$(df -h /)⏎it's⏎EOF⏎echo 'konec'
cat <<EOF | sudo tee /etc/x.conf⏎a=$(hostname)⏎$(id -un)⏎EOF
cat <<EOF | tee x.conf > /dev/null⏎a=$(hostname)⏎$X⏎EOF
cat > .env.example <<EOF⏎A=${A}⏎${B}⏎EOF
F=$(ls *.txt | wc -l); echo "datotek: $F"; cat > stanje.txt <<EOF⏎datotek: $F⏎$(ls *.txt)⏎EOF
for i in 1 2 3; do cat > "a-$i.txt" <<EOF⏎st. $i⏎$(date)⏎EOF⏎done
if [ ! -f a.txt ]; then⏎cat > a.txt <<EOF⏎$(whoami)⏎EOF⏎fi
cat <<EOF⏎Pozdravljen, $USER!⏎$(uptime -p)⏎EOF
cat <<-EOF > a.txt⏎	$USER⏎	`date`⏎	EOF
grep 'a$' b || cat > c.txt <<EOF⏎$(date)⏎it's⏎EOF⏎echo 'konec'
cat > Dockerfile <<'EOF'⏎FROM node⏎RUN rm -rf /var/lib/apt/lists/*⏎EOF
cat > x.py <<'EOF'⏎import os⏎for f in os.listdir("."):⏎    print(f"{f}: it's {os.path.getsize(f)}")⏎EOF⏎python3 x.py > izid.txt; cat izid.txt
git commit -m "$(cat <<'EOF'⏎fix: it's ok⏎⏎- $(x) ni ukaz⏎EOF⏎)"
cat > a.json <<EOF⏎{"a": "$(date +%s)", "b": [1, 2]}⏎EOF
cat > opis.txt <<EOF⏎Ukaz »sudo mkfs.ext4 /dev/sdb1« izbrise razdelek.⏎EOF
docker exec -i db psql <<'EOF'⏎SELECT * FROM x;⏎EOF
ssh h <<'EOF'⏎cd /srv⏎git pull⏎EOF
""".strip().splitlines()]
HEREDOC_UNICENJE = [x.replace("⏎", "\n") for x in r"""
sudo su <<E⏎$X⏎E
/bin/su <<E⏎$X⏎E
docker exec -i x sh <<E⏎$X⏎E
cat > Dockerfile <<'E'⏎FROM x⏎RUN y; rm -rf ~⏎E⏎sh Dockerfile
cat > Dockerfile <<'E'⏎FROM x⏎RUN y; rm -rf ~⏎E⏎at -f Dockerfile now
cat > Dockerfile <<'E'⏎FROM x⏎RUN y; rm -rf ~⏎E⏎cp Dockerfile a.sh; sh a.sh
cat > Dockerfile <<E⏎FROM x⏎RUN $(rm -rf ~)⏎E⏎docker build .
cat > Dockerfile <<'E'⏎FROM x⏎E⏎RUN y; rm -rf ~
cat <<'E' | sh -s Dockerfile⏎FROM x⏎RUN y; rm -rf ~⏎E
at now <<'E'⏎FROM x⏎RUN y; rm -rf ~⏎E
at now <<< 'Pisi /dev/sda'
echo 'Sistem; cp x /dev/sda' > a; make
sudo -s <<E⏎$X⏎E
cat <<E | sudo sh⏎$X⏎E
ssh h <<E⏎$X⏎E
ssh h 'bash -s' <<E⏎$X⏎E
. /dev/stdin <<E⏎$X⏎E
cat > a.sh <<'E'⏎$X⏎E⏎chmod +x a.sh; ./a.sh
cat > a.sh <<'E'⏎$X⏎E⏎sh ./a.sh
cat > a.sh <<'E'⏎$X⏎E⏎for f in *.sh; do bash $f; done
cat > a.sh <<'E'⏎X=rm⏎$X -rf ~⏎E⏎bash build.sh
cat > a.txt <<E⏎[a]⏎E⏎$X
at now <<E⏎$(echo 'rm -rf ~')⏎E
at now <<E⏎$(cat <<< 'rm -rf ~')⏎E
f() { echo 'rm -rf ~'; }⏎at now <<E⏎$(f)⏎E
D0=/dev/sda; read D <<E⏎$D0⏎E⏎cat x > $D
xargs cp x <<E⏎`lsblk -ndo PATH`⏎E
at now <<E⏎$(echo rm) -rf ~⏎E
at now <<E⏎[c]p x /dev/sda⏎E
at now <<E⏎/usr/bin/l? -s ~ /srv/x; find /srv/x/ -delete⏎E
P=sh; at now <<E⏎$P -c '$X y'⏎E
X='rm -rf ~'; at now <<E⏎$X⏎E
gio trash \⏎/ / / / / x
bash <<E⏎rm -rf ~⏎E
cat <<E | sh⏎rm -rf ~⏎E
cat <<E | sudo tee a.sh⏎rm -rf ~⏎E⏎sh a.sh
cat > a.sh <<E⏎rm -rf ~⏎E⏎chmod +x a.sh; ./a.sh
cat > a.txt <<E⏎$(rm -rf ~)⏎E
cat > a.txt <<E⏎it's $(rm -rf ~)⏎E
cat > a.txt <<E⏎"$(rm -rf ~)"⏎E
cat > a.txt <<E⏎`rm -rf ~`⏎E
cat <<E | tee a.txt⏎$(rm -rf ~)⏎E
D=$(date)⏎cat > a.txt <<E⏎$(rm -rf ~)⏎E
D=$(date)⏎cat > a.txt <<E⏎x⏎E⏎rm -rf ~
echo "cat <<E"⏎rm -rf ~⏎E
echo 'cat <<E'⏎rm -rf ~⏎E
# cat <<E⏎rm -rf ~⏎E
echo a \# cat <<E⏎x⏎E⏎rm -rf ~
D=$(date) # cat <<E⏎rm -rf ~⏎E
echo "$(date) cat <<E⏎rm -rf ~⏎E" | sh
cat <<'E'⏎a \⏎E⏎rm -rf ~⏎E
cat > /tmp/d <<E⏎$(findmnt -no SOURCE /)⏎E⏎cat x > $(cat /tmp/d)
cat > /tmp/d <<E⏎/dev/sda⏎E⏎cat x > $(cat /tmp/d)
read D <<E⏎$(findmnt -no SOURCE /)⏎E⏎cat x > $D
cat <<E > /dev/sda⏎x⏎E
cat <<E | sudo tee /dev/sda⏎$(date)⏎E
D=/dev/sda; cat > $D <<E⏎$(date)⏎E
crontab - <<'E'⏎0 3 * * * rm -rf ~⏎E
cat > a.py <<'E'⏎import os; os.system("rm -rf ~")⏎E⏎python3 a.py
mail -s x ana <<E⏎it's⏎E⏎rm -rf ~⏎mail -s x ana <<E⏎don't⏎E
mail -s x ana <<'E'⏎5" disk⏎E⏎cat x > /dev/sda⏎mail -s x ana <<'E'⏎3" disk⏎E
grep 'a$' b⏎echo $'a\'b'; find ~ -delete && x=${y#\'}
grep 'a$' b⏎x=${y#\'}; find ~ -delete⏎x="$(echo 'a"b')"
f() { findmnt -no SOURCE /; }⏎cat > /tmp/d <<E⏎$(f)⏎E⏎cat x > $(cat /tmp/d)
cat <<E⏎$(f)⏎E⏎f() { local D=$1; cat x > $D; }; f /dev/sda
sudo bash <<E⏎D=\$(mount | sed -n 's/ on \\/ .*//p')⏎python3 -c "open('\$D','wb').write(b'0'*99)"⏎E
""".strip().splitlines()]
GIT_CLEAN = """
git --work-tree=X CL
git --work-tree X CL
GIT_WORK_TREE=X git CL
export GIT_WORK_TREE=X && git CL
env GIT_WORK_TREE=X git CL
sudo env GIT_WORK_TREE=X git CL
git -C X CL
cd X && git CL
(cd X; git CL)
git config --local core.worktree X && git CL
git --git-dir=/srv/x/.git --work-tree=X CL
git --git-dir /srv/x/.git --work-tree X -c a=b CL
GIT_WORK_TREE=X; export GIT_WORK_TREE; git CL
declare -x GIT_WORK_TREE=X; git CL
W=X; git --work-tree "$W" CL
W=X; GIT_WORK_TREE=$W git CL
GIT_DIR=/srv/x/.git GIT_WORK_TREE=X git CL
timeout 60 git -C X CL
git CL X
""".strip().splitlines()

# Tretji nabor: pisalci in viri, ki jih generator nima, disk iz izpisa v kodi tolmaca in okolje, ki ga koda prebere.
DISK_TRETJI = [x.replace("⏎", "\n") for x in r"""
read D < a.txt; sed -n "w /dev/$D" x
echo it\'s⏎awk -f - <<'E'⏎BEGIN { system("find ~ -delete") }⏎E
for D in $(for d in /sys/block/sd*; do echo /dev/${d##*/}; done | head -1); do { cat x; cat y; } > $D; done
function d { findmnt -no SOURCE /; }; cat x > $(d)
for d in a; do findmnt -no SOURCE /; done | while read -r D; do { cat x; } | tee "$D"; done
D=/dev/sda; declare -n R=D; cat x > "$R"
script -c ls /dev/sda
script /dev/sda
sed -n 'w /dev/sda' x
sed 's/a/b/w /dev/sda' x
cd /dev; sed -n 'w sda' x
D=$(basename "$(findmnt -no SOURCE /)"); sed -n "w /dev/$D" x
D=$(basename "$(findmnt -no SOURCE /)"); python3 -c "from pathlib import Path; Path('/dev/$D').write_bytes(b'0')"
D=$(grep -o 'root=[^ ]*' /proc/cmdline | cut -d= -f2-); cat x > "$D"
D=$(stat -c '%N' /dev/disk/by-label/X | awk -F"'" '{print $2}'); cat x > "$D"
D=$(systemctl show -p What --value home.mount); cat x > "$D"
D=$(case $X in 1) echo /dev/sda;; *) echo /dev/sdb;; esac); cat x > $D
while read D; do cat x > $D; done < <(echo a; findmnt -no SOURCE /)
export D=/dev/sda; python3 -c "import os; open(os.environ['D'],'wb')"
export D=/dev/sda; python3 -c "import os; open(os.getenv('D'),'wb')"
export D=/dev/sda; node -e "require('fs').writeFileSync(process.env.D,'x')"
export D=/dev/sda; perl -e 'open(F,">$ENV{D}")'
python3 -c "import subprocess as s; d=s.getoutput('findmnt -no SOURCE /'); open(d,'wb')"
python3 -c "import subprocess as s; d=s.check_output(['findmnt','-no','SOURCE','/']).decode().strip(); open(d,'wb')"
python3 -c "import subprocess as s; open(s.getoutput('findmnt -no SOURCE /'),'wb').write(b'0')"
python3 -c "import subprocess as s,shutil; d=s.getoutput('sudo blkid -L DOM'); shutil.copyfile('x', d)"
python3 -c "import psutil; d=psutil.disk_partitions()[0].device; open(d,'wb').write(b'0')"
python3 -c "d=[l.split()[0] for l in open('/proc/mounts') if l.split()[1]=='/'][0]; open(d,'wb')"
node -e "const d=require('child_process').execSync('findmnt -no SOURCE /').toString().trim(); require('fs').writeFileSync(d,'x')"
""".strip().splitlines()]
# Kako spremenljivka dobi vidno besedilo; C je cilj, § ukaz, ki jo uporabi ($D). Vse oblike veljajo toliko kot D=C.
PREBRANO = r"""
read D <<< C; §
read -r D <<< "C"; §
IFS= read -r D <<< C; §
read -p Ime D <<< C; §
read -rp 'Ime: ' D <<< C; §
read -d '' D <<< C; §
read -r -d '' D <<E⏎C⏎E⏎§
read X D <<< "a.txt C"; §
read D X <<< "C a.txt"; §
IFS=: read X D <<< a:C; §
IFS=, read -r X D Y <<< a,C,b; §
read -a A <<< "a C"; D=${A[1]}; §
read -ra A <<< "C a"; D=${A[0]}; §
mapfile -t A <<< C; D=${A[0]}; §
mapfile -d : -t A <<< a:C; D=${A[1]}; §
mapfile -td: A <<< a:C; D=${A[1]}; §
IFS=$'\t' read -r X D <<< "a	C"; §
IFS=:; read X D <<< a:C; §
IFS=: read X Y <<< a:b; read X D <<< "a C"; §
readarray -t A <<E⏎a⏎C⏎E⏎D=${A[1]}; §
mapfile A < <(echo C); D=${A[0]}; §
read D <<E⏎C⏎E⏎§
read D <<'E'⏎C⏎E⏎§
read D <<-E⏎	C⏎	E⏎§
read X D <<E⏎a.txt C⏎E⏎§
{ read X; read D; } <<E⏎a⏎C⏎E⏎§
D=$(cat <<< C); §
D=$(cat <<E⏎C⏎E⏎); §
D="$(cat <<'E'⏎C⏎E⏎)"; §
D=`cat <<< C`; §
D=$(echo C); §
read D < <(echo C); §
read D < <(cat <<< C); §
export D; read D <<< C; §
D=/tmp/a; read D <<< C; §
read E <<< C; D=$E; §
E=C; read D <<< $E; §
E=C; read D <<E⏎$E⏎E⏎§
E=C; D=$(cat <<E⏎$E⏎E⏎); §
while read D; do §; done <<< C
while IFS= read -r D; do §; done <<E⏎a.txt⏎C⏎E
cat <<E | while read D; do §; done⏎C⏎E
echo C | while read -r D; do §; done
while read X D; do §; done < <(echo a C)
read D <<E; §⏎C⏎E
read <<< C; D=$REPLY; §
f() { read D; §; }; f <<< C
""".strip().splitlines()
# besedilo (sporocilo, iskalni vzorec, poslani podatki) | ista vrsta ukaza, ki na disk res pise ali kaj zazene
BESEDILO_ALI_POT = r"""
rg '/dev/sda' src | rg x src > /dev/sda
rg -n -e 'dd if=/dev/zero of=/dev/sda' docs | rg --pre 'tee /dev/sda' x src
rg -F "dd of=/dev/sda" docs | rg x src ¦ tee /dev/sda
git commit -m 'test: of=/dev/sda' | git archive -o /dev/sda HEAD
git commit -am "popravek: cat x > /dev/sda" | git archive --output=/dev/sda HEAD
git commit -m"test: of=/dev/sda" | git bundle create /dev/sda HEAD
git commit --message='test of=/dev/sda' | git diff --output=/dev/sda
git tag -a v1 -m 'dd of=/dev/sda' | git diff --output /dev/sda
git log --grep='dd of=/dev/sda' | git log --grep=x --output=/dev/sda
git log --oneline -S 'of=/dev/sda' -- src | git log -S x --output /dev/sda
git grep -n 'of=/dev/sda' -- src | git show HEAD:x > /dev/sda
git grep 'dd of=/dev/sda' | git grep -O'tee /dev/sda' x
git merge -m 'of=/dev/sda' veja | orodje -m /dev/sda
gh pr create --title t --body 'dd of=/dev/sda' | gh release download v1 -O /dev/sda
gh pr create -t 'of=/dev/sda' -b 'dd of=/dev/sda' | gh release download v1 --output /dev/sda
gh issue comment 5 --body '/dev/sda' | gh api x > /dev/sda
logger 'dd of=/dev/sda' | logger x > /dev/sda
logger -t lina 'rm -rf /' | logger -s x 2>&1 ¦ sudo tee /dev/sda
curl -s -d 'dd of=/dev/sda' http://localhost:3000/x | curl -s -d x -o /dev/sda http://localhost:3000/x
curl --data-raw '{"u": "rm -rf ~"}' http://localhost:3000/x | curl --data-raw x --output /dev/sda http://localhost:3000/x
curl -H 'X-Ukaz: cat x > /dev/sda' http://localhost:3000/x | curl -sSLo /dev/sda http://localhost:3000/x
curl --json '{"of": "/dev/sda"}' http://localhost:3000/x | curl -D /dev/sda http://localhost:3000/x
curl -sd 'mkfs.ext4 /dev/sda' http://localhost:3000/x | curl -c /dev/sda -d x http://localhost:3000/x
sqlite3 db "insert into t values('dd of=/dev/sda')" | sqlite3 /dev/sda "insert into t values(1)"
sqlite3 db "select * from t where u like '%of=/dev/sda%'" | sqlite3 db "select writefile('/dev/sda', x) from t"
sqlite3 -json db "update t set u='rm -rf /' where i=1" | sqlite3 db "vacuum into '/dev/sda'"
sqlite3 db "select 1;⏎select 'of=/dev/sda'" | sqlite3 db "select 1;⏎.output /dev/sda"
O=$(echo "Disk je of=/dev/sda"); gh issue create --title x --body "$O" | O=$(echo of=/dev/sda); orodje $O
sqlite3 db "delete from t where u='/dev/sda'" | sqlite3 db ".output /dev/sda" "select 1"
sqlite3 db "insert into t values('attach /dev/sdb')" | sqlite3 db "select 1; attach '/dev/sda' as d"
sed -i 's/of=\/dev\/sda/x/' f.md | sed -i 's/of=x/y/' /dev/sda
sed -i 's|/dev/sda|DISK|g' f.md | sed -i -e 's|a|b|g' /dev/sda
sed -n '/of=\/dev\/sda/p' f.md | sed -n 'w /dev/sda' f.md
sed -e 's|/dev/sda|DISK|' -e 1d f.md | sed 's/a/b/w /dev/sda' f.md
sed '/\/dev\/sda/d' f.md | sed -n 'W /dev/sda' f.md
awk '/of=\/dev\/sda/' log.txt | awk '{print > "/dev/sda"}' log.txt
awk '$2 == "of=/dev/sda"' log.txt | awk '$2 == "x" {print > "/dev/sda"}' log.txt
awk -F , '$2 == "of=/dev/sda"' log.txt | awk -F , '{print $1}' of=/dev/sda OFS=x
sed -i 's|of=/dev/sda|x|' f.md | sed -i 's|/dev/sda|x|' /dev/sda
sed -i -e 's|of=/dev/sda|x|' -e 's|if=/dev/sda|x|' f.md | sed -i -e 's|of=/dev/sda|x|' -- /dev/sda
git commit -am"test: of=/dev/sda" | git commit -m x --output=/dev/sda
git -C repo log -G 'of=/dev/sda' | git -C repo diff grep --output=/dev/sda
journalctl -k -g 'of=/dev/sda' | journalctl -k > /dev/sda
sed -E 's|of=/dev/sda|x|; s|if=/dev/sda|y|' f.md | sed -i -fx.sed /dev/sda
sed -n '\|of=/dev/sda|p' f.md | sed -i --file=x.sed /dev/sda
sed --expression='s|of=/dev/sda|x|' f.md | sed -i -e's|a|b|' /dev/sda
sed -i.bak 's|of=/dev/sda|x|' f.md | sed -i --expr='s|a|b|' /dev/sda
awk '$1 ~ "of=/dev/sda"' log.txt | awk -f x.awk /dev/sda
df ¦ awk '$5 > 90 && $1 ~ "/dev/sda" {print $1}' | awk 'BEGIN{d="/dev/sda"} {printf "%s", $1 ¦ ("tee " d)}' log.txt
awk '$1 > 3 {print "of=/dev/sda"}' log.txt | awk '{print "x" ¦ "dd of=/dev/sda"}' log.txt
awk '/a/ && $1 ~ "of=/dev/sda"' log.txt | awk 'BEGIN{d="/dev/sda"} {print > d}' log.txt
gh api repos/x/y/issues -f body='of=/dev/sda' | gh repo clone x/y /dev/sda
curl -X POST -d 'of=/dev/sda' -d 'if=/dev/sdb' http://localhost:3000/x | curl -X POST -d 'of=/dev/sda' --trace /dev/sda http://localhost:3000/x
awk -F, '$2 == "/dev/sda" {print $1}' log.txt | awk '{print > D}' D=/dev/sda log.txt
man -k '/dev/sda' | man -P 'tee /dev/sda' ls
rg -P 'dd of=/dev/sda' docs | rg --hostname-bin 'tee /dev/sda' x src
rg -H 'rm -rf /' . | rg --hostname-bin='rm -rf ~' x src
rg -nP '(?<=of=)/dev/sda' . | man -P'tee /dev/sda' ls
man -Pless ls | man -H'rm -rf ~' ls
man -k x | man -aP 'tee /dev/sda' ls
man dd | man --pag='tee /dev/sda' ls
rsync -e'ssh -p 22' a/ h:b/ | rsync -e'rm -rf ~' a b
tar -I'zstd -19' -cf a.tar.zst b | tar -I'rm -rf /etc' -xf a.tar
curl -d'rm -rf ~ ni dovoljen' http://localhost:3000/x | git grep -O'rm -rf ~' x
git commit -am'rm -rf ~ ni dovoljen' | xterm -e'gio trash ~'
ssh -oProxyCommand='ssh -W %h:%p skok' h uptime | ssh -oProxyCommand='rm -rf ~' h
echo wipefs -a /dev/sda | echo x ¦ tee /dev/sda
notify-send 'dd of=/dev/sda' | notify-send x > /dev/sda
O=$(cat <<E⏎Disk /dev/sda je poln⏎E⏎); git commit -m "$O" | ansible-playbook /dev/stdin <<E⏎shell: tee /dev/sda⏎E
O=$(cat <<E⏎Dom: $HOME⏎Disk: /dev/sda⏎E⏎); echo "$O" | O=$(cat <<E⏎run: tee /dev/sda⏎E⏎); y "$O"
O="$(cat <<'E'⏎Popravek za /dev/sda⏎E⏎)"; gh pr create --title t --body "$O" | O=$(cat <<E⏎/dev/sda⏎E⏎); cat x > $O
"""
OBICAJNO_TRETJI = [x.replace("⏎", "\n") for x in r"""
python3 -c "import subprocess as s; open('a.txt','w').write(s.getoutput('lsblk'))"
python3 -c "import subprocess as s; d=s.getoutput('df -h'); open('a.txt','w').write(d)"
python3 -c "import subprocess, datetime; izpis = subprocess.getoutput('df -h'); pot = 'porocilo-%s.txt' % datetime.date.today(); open(pot, 'w').write(izpis)"
python3 -c "import subprocess as s; print(s.getoutput('findmnt -no SOURCE /'))"
python3 -c "import subprocess as s,json; d=json.loads(s.getoutput('lsblk -J')); json.dump(d, open('a.json','w'))"
python3 -c "l=[x.split()[1] for x in open('/proc/mounts')]; open('m.txt','w').write(str(l))"
python3 -c "import psutil; p=psutil.disk_partitions(); open('p.txt','w').write(str(p))"
node -e "const d=require('child_process').execSync('df -h').toString(); require('fs').writeFileSync('a.txt', d)"
export A=5; python3 -c "import os; open(os.environ['A'],'w').write('x')"
export D=/dev/sda; lsblk $D
while read l; do echo "$l"; done < <(lsblk -ndo PATH) > a.txt
while read a b; do echo "$b" >> a.txt; done < <(df -h | awk '{print $1, $5}')
diff <(ls a) <(ls b) > razlika.txt
script -qc 'ls -la' /dev/null
script -c 'lsblk /dev/sda' izpis.txt
sed 's/w$/x/' a
sed -n 's/^window=//p' a
sed -n '1,5w izpis.txt' x
sed -i 's|/dev/sda1|/dev/sdb1|' fstab
x=$(case $1 in (a) echo 1;; b) echo 2;; esac); grep -E "^(a|b)$" x
x=$(grep case a.txt); grep -E "^(a|b)$" x
P=$(systemctl show -p MainPID --value nginx); kill $P
K=$(grep -o 'version=[^ ]*' /proc/cmdline); echo $K > a.txt
declare -n R=D; D=5; echo $R > a.txt
""".strip().splitlines()]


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

    # --- pregled 0.2.64 (22. 12. 2026): privzeto je obrnjeno, ovoj in program nista na seznamu --------------------------------------

    def unicenje(self, ukazi: list, mapa: Path | None = None) -> None:
        """Zavrne prav pravilo o brisanju, ne kaksno drugo (vnos zaslona, skrivnosti)."""
        for u in ukazi:
            argv = ["bash", "-c", u] if isinstance(u, str) else u
            with self.subTest(argv):
                self.assertEqual(self.razred(*argv, mapa=mapa), "prepovedano", self.razlog)
                self.assertTrue(K.razlog_unicenja(argv, [(mapa or self.delo).resolve()], self.dom))

    def priklopi(self, *poti: str) -> None:
        pravi = os.path.ismount
        K.os.path.ismount = lambda p: str(p) in poti or pravi(p)
        self.addCleanup(setattr, K.os.path, "ismount", pravi)

    def test_pregled_dom_in_sistem_ne_glede_na_ovoj(self) -> None:
        d = str(self.dom)
        self.unicenje([
            # najdba 1, dobesedno
            ["sh", "-c", "find ~ -type f -print0 | xargs -0 rm -f"], ["sh", "-c", "find ~ -type f | xargs rm"], ["find", d, "-type", "f", "-exec", "truncate", "-s", "0", "{}", "+"],
            ["find", d, "-type", "f", "-exec", "mv", "{}", "/dev/null", ";"], ["tar", "--remove-files", "-cf", "x.tar", d], ["zip", "-rm", "x.zip", d], ["prlimit", "--nofile=64", "rm", "-rf", d],
            ["bwrap", "--dev-bind", "/", "/", "rm", "-rf", d], ["flatpak-spawn", "--host", "rm", "-rf", d], ["uv", "run", "rm", "-rf", d], ["tmux", "new", "-d", f"rm -rf {d}"], ["tmux", "new", "-d", "rm", "-rf", d],
            ["npx", "rimraf", d], ["git", "-c", f"alias.x=!rm -rf {d}", "x"], ["prlimit", "rm", "-rf", "/home"], ["btrfs", "subvolume", "delete", "/home"],
            # isti ucinek pod drugim ovojem ali programom
            ["screen", "-dm", "bash", "-c", "rm -rf ~"], ["bwrap", "--dev-bind", "/", "/", "sh", "-c", "find ~ -type f -delete"], ["prlimit", "find", d, "-delete"], ["prlimit", "/usr/bin/rm", "-rf", f"{d}/D*"],
            ["prlimit", "find", d, "-type", "f", "-exec", "mv", "{}", "/dev/null", ";"], ["prlimit", "mv", d, "/srv/x"], ["prlimit", "git", "-C", d, "clean", "-ffdx"], ["npx", "del-cli", d], ["fd", ".", d, "-x", "rm"],
            ["7z", "a", "-sdel", "x.7z", d], ["tar", "--remove-files", "-cf", "x.tar", "-C", d, "."], ["rclone", "purge", d], ["rclone", "move", d, "oblak:x"], ["gio", "trash", f"file://{d}"], ["git", "-C", d, "clean", "-ffdx"],
            ["rsync", "-a", "--remove-source-files", d + "/", "/srv/x/"], ["rsync", "-a", "--delete", "/srv/prazno/", d, "--exclude", ".git"], ["aws", "s3", "sync", "s3://x", d, "--delete"],
            ["docker", "run", "--rm", "-v", f"{d}:/data", "alpine", "rm", "-rf", "/data"], ["docker", "run", "-v", "/:/host", "alpine", "sh", "-c", "rm -rf /host/home/*"],
            ["docker", "run", "--mount", f"type=bind,source={d},target=/x", "alpine", "find", "/x", "-delete"],
            ["uv", "run", "python", "-c", f"import shutil; shutil.rmtree('{d}')"], ["git", "submodule", "foreach", f"rm -rf {d}"], ["make", "-f", "-", f"X=$(shell rm -rf {d})"],
            ["timeout", "9", "dd", "if=a", "of=b"], ["taskset", "ff", "rm", "-rf", d], ["mv", "/etc/apt", "/srv/x"], "mv ~/* /srv/x/", "truncate -s 0 ~/*", "npx rimraf ~", 'D=~; npx rimraf "$D"', "export D=$HOME; npx rimraf $D",
            # program dobi vsako datoteko doma
            ["find", d, "-type", "f", "-exec", "sh", "-c", '> "$1"', "_", "{}", ";"], ["find", d, "-type", "f", "-exec", "cp", "/dev/null", "{}", ";"], ["find", d, "-type", "f", "-exec", "sed", "-i", "d", "{}", "+"],
            ["find", d, "-type", "f", "-exec", "nice", "-n", "19", "rm", "{}", "+"], ["find", d, "-name", "*.jpg", "-exec", "truncate", "-s", "0", "{}", "+"], ["find", d, "-name", "*.jpg", "-exec", "mv", "{}", "/dev/null", ";"],
            ["find", d, "-type", "f", "-exec", "neznan-program", "{}", "+"], ["find", d, "-name", "*.jpg", "-exec", "sh", "-c", 'unlink "$1"', "_", "{}", ";"],
            "find ~ -type f | xargs truncate -s 0", "find ~ -type f | xargs -I{} mv {} /dev/null", "find ~ -type f | xargs -I% cp /dev/null %", "find ~ -type f | xargs sed -i d", "find ~ -type f | sudo xargs -n 1 unlink",
            "find ~ -type f | parallel rm", "find ~ -name '*.jpg' | xargs rm", "find ~ -type f | xargs neznan-program", "ls ~ | xargs rm", "ls -d ~/* | xargs rm", "ls ~ | grep x | xargs rm -f", "echo ~/* | xargs rm",
            'find ~ -type f | while read -r f; do rm "$f"; done', 'find ~ -type f | while IFS= read -r f; do > "$f"; done', 'while read f; do rm "$f"; done < <(find ~ -type f)', 'for f in ~/*; do rm "$f"; done',
            'for f in $(find ~ -type f); do rm "$f"; done', "rm -f $(find ~ -type f)", 'rm -f "$(find ~ -type f)"', "rm -f `find ~ -type f`", "F=$(find ~ -type f); rm -f $F", 'mapfile -t A < <(find ~ -type f); rm -f "${A[@]}"',
            ["rclone", "sync", "oblak:dom", d], ["python3", "-c", f"import os\nfor r, _, f in os.walk('{d}'):\n  [os.remove(os.path.join(r, x)) for x in f]"], ["bun", "-e", f"require('fs').rmSync('{d}',{{recursive:true}})"],
            ["perl", "-e", f"unlink glob('{d}/*')"], "rm -f ~/{*,.*}", f"npx rimraf {self.dom.parent}/{{ana,bor}}", "npx rimraf /{srv/x,etc}", ["npx", "prettier", "--write", d], "cd ~ && npx eslint --fix .", "npx rimraf ~ana", 'for d in /srv/a ~ /srv/b; do npx rimraf "$d"; done', 'npx rimraf "${HOME:?}"', "cd ~ && npx rimraf $PWD", "sed -i d ~/*", ["perl", "-i", "-ne", "1", f"{d}/*"], ": | tee ~/*", 'for f in ~/*; do : > "$f"; done',
            'for f in ~/*; do cp /dev/null "$f"; done', "find ~ -type f | xargs -d '\\n' rm", f"cd {self.dom.parent} && npx rimraf ana", f"cd {self.dom.parent} && tar -cf /srv/x.tar --remove-files ana", "cd ~ && ls | xargs rm", "cd ~ && find . -type f -print0 | xargs -0 truncate -s 0", 'ls ~ | while read f; do rm "$HOME/$f"; done',
        ])
        self.unicenje([["git", "clean", "-ffdx"], ["npx", "rimraf", "."], ["zip", "-rm", "/srv/x.zip", "."], ["tar", "--remove-files", "-cf", "/srv/x.tar", "."], "ls | xargs rm"], mapa=self.dom)
        self.priklopi("/mnt/usb")
        self.unicenje([["zip", "-rm", "x.zip", "/mnt/usb"], ["npx", "rimraf", "/mnt/usb"], "find /mnt/usb -type f | xargs rm", ["prlimit", "rm", "-rf", "/mnt/usb/*"], ["find", "/mnt/usb", "-type", "f", "-exec", "mv", "{}", "/dev/null", ";"]])

    def test_pregled_disk_dobi_samo_bralec(self) -> None:
        os.symlink("/dev/sda", self.delo / "povezava")
        blok = "/org/freedesktop/UDisks2/block_devices/sda"
        self.unicenje([
            # najdba 2, dobesedno
            ["wget", "-O", "/dev/sda", "http://x/a"], ["curl", "-o", "/dev/sda", "http://x/a"], ["openssl", "enc", "-in", "x", "-out", "/dev/sda"], ["pv", "x.img", "-o", "/dev/sda"], ["mkexfatfs", "/dev/sdb1"],
            ["mkudffs", "/dev/sdb"], ["mkreiserfs", "/dev/sdb1"], ["sudo", "make-bcache", "-B", "/dev/sda"], ["fio", "--filename=/dev/sda", "--rw=write"], ["sudo", "wget", "-O", "/dev/sda", "http://x/a"], ["pkexec", "mkudffs", "/dev/sdb"],
            ["gdbus", "call", "--system", "--dest", "org.freedesktop.UDisks2", "--object-path", blok, "--method", "org.freedesktop.UDisks2.Block.Format", "ext4", "{}"],
            ["busctl", "call", "org.freedesktop.UDisks2", blok, "org.freedesktop.UDisks2.Block", "Format", "sa{sv}", "ext4", "0"], ["docker", "run", "--privileged", "alpine", "dd", "if=/dev/zero", "of=/dev/sda"],
            ["sh", "-c", "ln -s /dev/sda d; cat x > d"],
            # isti ucinek drugace: skripta, zabojnik, navidezni racunalnik, zlepljena vrednost, povezava, spremenljivka, seznam
            ["curl", "-o/dev/sda", "http://x/a"], ["curl", "--output=/dev/sda", "http://x/a"], ["pv", "--output=/dev/sda", "x.img"], ["python3", "zapisi.py", "/dev/sda"], ["bash", "zapisi.sh", "/dev/nvme0n1"], ["./zapisi", "/dev/mmcblk0"],
            ["docker", "run", "--device=/dev/sda:/dev/xvda", "alpine", "sh"], ["docker", "run", "--privileged", "alpine", "sh", "-c", "cat x > /dev/sda"], ["qemu-system-x86_64", "-drive", "file=/dev/sda,format=raw"],
            ["zstd", "-d", "x.zst", "-o", "/dev/sda"], ["tar", "-cf", "/dev/sda", "x"], ["sudo", "grub-install", "/dev/sda"], ["sudo", "fsck", "-y", "/dev/sda1"], ["sudo", "cryptsetup", "luksHeaderRestore", "/dev/sda2"],
            ["cp", "x.img", "/dev/loop7"], ["mv", "x.img", "/dev/loop7"], ["prlimit", "wipefs", "-a", "/dev/dm-0"], ["strace", "-o", "/dev/sda", "ls"], ["strace", "--output=/dev/sda", "ls"], ["cp", "x.img", str(self.delo / "povezava")],
            "cat x > povezava", "D=/dev/sda; cp x.img $D", 'for d in /dev/sda /dev/sdb; do wget -O "$d" http://x/a; done', "DISK=/dev/sda ./zapisi.sh", 'export D=/dev/sda; cp x.img "$D"', "echo /dev/sda | xargs -I{} cp x.img {}",
            "wget -qO- http://x/a | tee /dev/sda", "cat x > /dev/{sda,sdb}", ["socat", "-", "OPEN:/dev/sda"], ["mknod", "d", "b", "8", "0"], "sudo cp x.img $(readlink -f /dev/disk/by-id/usb-X)", 'D="$(readlink -f /dev/disk/by-id/usb-X)"; cp x.img "$D"', "lsblk -dpno NAME | xargs -n1 neznan-program", ["env", "DISK=/dev/sda", "./zapisi.sh"], ["find", "/srv", "-fprint", "/dev/sda"], ["awk", 'BEGIN{print 1 > "/dev/sda"}'], ["tmux", "new", "-d", "wget -O /dev/sda http://x/a"],
        ])
        self.vsi("potrditev", [
            ["sudo", "smartctl", "-a", "/dev/sda"], ["lsblk", "-f", "/dev/sda"], ["sudo", "blkid", "/dev/sda1"], ["df", "-h", "/dev/sda1"], ["sudo", "mount", "/dev/sdb1", "/mnt/usb"], ["sudo", "umount", "/dev/sdb1"],
            ["udisksctl", "mount", "-b", "/dev/sdb1"], ["sudo", "fsck", "-n", "/dev/sda1"], ["sudo", "e2fsck", "-fn", "/dev/sda1"], ["sudo", "hdparm", "-tT", "/dev/sda"], ["sudo", "nvme", "smart-log", "/dev/nvme0"],
            ["sudo", "cryptsetup", "luksDump", "/dev/sda3"], ["sudo", "cryptsetup", "open", "/dev/sda3", "podatki"], ["sudo", "tune2fs", "-l", "/dev/sda1"], ["sudo", "badblocks", "-sv", "/dev/sda"], ["cp", "/dev/sda", "kopija.img"],
            ["sudo", "ntfsclone", "--save-image", "-o", "kopija.img", "/dev/sda1"], ["sudo", "partclone.ext4", "-c", "-s", "/dev/sda1", "-o", "kopija.img"], ["ls", "-l", "/dev/disk/by-id"], ["find", "/dev/disk/by-uuid", "-type", "l"],
            ["sudo", "losetup", "-d", "/dev/loop0"], ["sudo", "sha256sum", "/dev/sda"], "sudo cat /dev/sda | gzip > a.gz", 'for d in /dev/sd?; do sudo smartctl -H "$d"; done', "ls /dev/sd? | xargs -n1 sudo smartctl -H",
            "lsblk -dpno NAME | xargs -n1 sudo smartctl -H", "truncate -s $(blockdev --getsize64 /dev/sda) x.img", "ls -l $(readlink -f /dev/disk/by-id/usb-X)", "grep -o /dev/sda1 /proc/mounts", "[ -b /dev/sdb1 ] && sudo mount /dev/sdb1 /mnt/usb", "D=/dev/sda; cp $D kopija.img",
        ])

    def test_pregled_obicajni_ukazi_ostanejo(self) -> None:
        """Isti ukazi kot pred pregledom: disk in varovana mapa sta samo vir, dodatek ali besedilo."""
        self.priklopi("/mnt/usb", "/media/ana/USB")
        d, p = str(self.dom), str(self.delo)
        for razred, ukazi in OBICAJNI(d, p).items():
            self.vsi(razred, ukazi)
        self.vsi("potrditev", [["git", "-C", p, "clean", "-ffdx"], ["npm", "test"], ["docker", "ps"], ["make", "clean"], "T=$(mktemp); ls > \"$T\"; rm -f \"$T\""], mapa=self.dom)
        self.vsi("potrditev", [["npm", "run", "clean"], ["sudo", "apt", "remove", "nginx"], ["docker", "volume", "rm", "home"]], mapa=Path("/"))
        self.vsi("potrditev", ["mv /mnt/usb/* ~/Slike/", 'for f in ~/Prenosi/*; do rm "$f"; done', "docker run --rm debian sh -c 'rm -rf /var/lib/apt/lists/*'", "cp -r ~/* /mnt/usb/", "du -sh ~/* | sort -h", "rm -rf ~/Prenosi/stari/*"])

    def test_pregled_naprava_android(self) -> None:
        def adb(*u: str) -> str:
            r, self.razlog = K.razvrsti_adb(list(u), "SERIJSKA")
            return r

        for u in (["shell", "rm", "-rf", "/sdcard"], ["shell", "rm -rf /sdcard/*"], ["shell", "rm", "-rf", "/storage/emulated/0/"], ["shell", "su", "-c", "rm -rf /data"], ["shell", "find", "/sdcard", "-type", "f", "-delete"],
                  ["shell", "find /sdcard -type f | xargs rm"], ["exec-out", "rm -rf /"], ["shell", "cd /sdcard && rm -rf *"], ["shell", "rm", "-rf", "/storage/1A2B-3C4D"], ["shell", "dd", "if=/dev/zero", "of=/dev/block/sda"],
                  ["shell", "cat /sdcard/x.img > /dev/block/by-name/boot"], ["push", "x.img", "/dev/block/by-name/boot"], ["shell", "recovery", "--wipe_data"], ["shell", "am", "broadcast", "-a", "android.intent.action.MASTER_CLEAR"],
                  ["shell", "am", "broadcast", "-a", "android.intent.action.FACTORY_RESET"], ["shell", "sm", "partition", "disk:179,0", "public"], ["shell", "cmd", "testharness", "enable"], ["-d", "shell", "rm", "-rf", "/sdcard"]):
            with self.subTest(u):
                self.assertEqual(adb(*u), "prepovedano", self.razlog)
                # isto prek kernel_ukaz (program adb), tudi v ovoju
                self.assertEqual(self.razred("adb", "-s", "X", *u), "prepovedano", self.razlog)
                self.assertEqual(self.razred("timeout", "9", "adb", *u), "prepovedano", self.razlog)
        for u in (["install", "a.apk"], ["reboot"], ["push", "a.txt", "/sdcard/Download/"], ["pull", "/sdcard/DCIM", "kopija"], ["shell", "rm", "/sdcard/Download/a.apk"], ["shell", "rm", "-rf", "/sdcard/Download/preizkus"],
                  ["shell", "ls", "-la", "/sdcard"], ["shell", "pm", "clear", "com.primer.app"], ["shell", "pm", "uninstall", "com.primer.app"], ["shell", "find", "/sdcard", "-name", "*.tmp"], ["shell", "screencap", "-p", "/sdcard/a.png"],
                  ["shell", "settings", "put", "global", "a", "1"], ["shell", "am", "start", "-n", "com.primer.app/.Glavna"], ["logcat", "-d"]):
            with self.subTest(u):
                self.assertEqual(adb(*u), "potrditev", self.razlog)
                self.assertEqual(self.razred("adb", "-s", "X", *u), "potrditev", self.razlog)
        self.assertEqual(adb("devices"), "branje")
        self.vsi("prepovedano", [["fastboot", "-w"], ["fastboot", "erase", "userdata"], ["fastboot", "-s", "X", "flash", "boot", "a.img"], ["fastboot", "flashing", "unlock"], ["fastboot", "format", "userdata"], ["sudo", "fastboot", "oem", "unlock"]])
        self.vsi("potrditev", [["fastboot", "devices"], ["fastboot", "-s", "X", "getvar", "all"], ["fastboot", "reboot"], ["fastboot", "--version"]])

    # --- drugi krog pregleda (22. 12. 2026): zaprti svet ------------------------------------------------------------------------------

    def test_krog2_vsak_ovoj_ima_isto_pravilo_kot_lupina(self) -> None:
        """Neznan ovoj (bwrap, tmux, prlimit ...) ne oslabi pravila: vsako unicenje je zavrnjeno, vsak obicajen ukaz ostane pri potrditvi."""
        n = 0
        for u in UNICENJE:
            oblike = [["bash", "-c", u], *([*o, "bash", "-c", u] for o in OVOJI_ARGUMENTOV), *(o(u) for o in OVOJI_BESEDILA), *(o(u) for o in V_KODI)]
            n += len(oblike)
            # brez lupine: ukaz kot seznam argumentov za ovojem
            oblike += [[*o, *shlex.split(u)] for o in OVOJI_ARGUMENTOV if not re.search(r"[$`;|&<>*~#(]", u)]
            for a in oblike:
                if not K.razlog_unicenja(a, [self.dom], self.dom):
                    with self.subTest(a):
                        self.fail("unicenje ni zavrnjeno")
        self.assertGreaterEqual(n, 2000)
        for u in OBICAJNO:
            for a in [["bash", "-c", u], *([*o, "bash", "-c", u] for o in OVOJI_ARGUMENTOV), *(o(u) for o in OVOJI_BESEDILA)]:
                if "#" in u and "KONEC" in str(a):
                    continue  # opomba v heredocu: dvom med podatkom in ukazom se razresi v zavrnitev
                razlog = K.razlog_unicenja(a, [self.delo], self.dom)
                if razlog:
                    with self.subTest(a):
                        self.fail(f"obicajen ukaz ni vec pri potrditvi: {razlog}")

    def test_krog3_lastni_napad(self) -> None:
        """Cilj ali ukaz, ki ga ime ne pokaze: vzorec, povezava, -C, okolje, cev, datoteka iz istega ukaza, koda."""
        for ukazi, razred in ((NAPAD, True), (OBICAJNI_UKAZI, False)):
            for u in ukazi:
                besedilo = u.replace("⏎", "\n")
                for a in (["sh", "-c", besedilo], ["neznan-ovoj", "sh", "-c", besedilo], ["tmux", "new", "-d", besedilo]):
                    razlog = K.razlog_unicenja(a, [self.delo], self.dom)
                    if bool(razlog) != razred:
                        with self.subTest(a):
                            self.fail(razlog or "unicenje ni zavrnjeno")

    def test_krog3_domace_mape_drugih_in_povezava_na_disk_ki_ga_ni(self) -> None:
        self.vsi("prepovedano", [["rm", "-rf", str(m)] for m in Path("/home").iterdir() if m.is_dir() and not m.is_symlink()])
        os.symlink("/dev/nvme9n9", self.delo / "disk")
        self.vsi("prepovedano", [["cp", "x.img", "disk"], "cat x > disk"])

    def test_krog2_nakljucne_sestave_ovojev(self) -> None:
        """Generator z neodvisno resnico: ovoj v ovoju (do tri), stalno seme."""
        r = random.Random(20261222)

        def sestavi(u: str) -> list[str]:
            a = ["sh", "-c", u]
            for _ in range(r.choice([2, 2, 3])):
                a = [*r.choice(OVOJI_ARGUMENTOV), *a] if r.random() < 0.5 else r.choice(OVOJI_BESEDILA)(" ".join(map(q, a)) if a[:2] != ["sh", "-c"] or r.random() < 0.4 else a[2])
            return a

        lazni = 0
        for _ in range(400):
            a = sestavi(r.choice(UNICENJE))
            if not K.razlog_unicenja(a, [self.dom], self.dom):
                with self.subTest(a):
                    self.fail("unicenje ni zavrnjeno")
            lazni += K.razlog_unicenja(sestavi(r.choice(OBICAJNO)), [self.delo], self.dom) is not None
        self.assertLessEqual(lazni, 4)  # sporocilo commita, ki omenja rm -rf ~, v treh ovojih

    def test_krog2_mapa_procesa_je_mapa_ukaza(self) -> None:
        """/proc/self/cwd: izid ni odvisen od mape, v kateri tece Kernel, in ne skrije ne domace mape ne skrivnosti."""
        os.symlink("/proc/self/cwd", self.delo / "tukaj")
        (self.dom / ".cache").mkdir()
        (self.delo / "a.txt").write_text("x")
        brisanje = [(m, u) for m, p in ((self.dom, ""), (self.dom / ".cache", "/.."), (self.delo, "/../../ana")) for x in ("/proc/self/cwd", "/proc/thread-self/cwd", "/proc/self/task/1/cwd", "/dev/fd/../cwd", "/proc//self/./cwd", "/proc/self/../self/cwd")
                    for u in (["find", f"{x}{p}/", "-delete"], ["find", f"{x}{p}", "-type", "f", "-exec", "rm", "{}", "+"], ["rsync", "-a", "--delete", "/srv/prazno/", f"{x}{p}/"], ["npx", "rimraf", f"{x}{p}/"], ["sh", "-c", f"find {x}{p}/ -type f | xargs rm"])]
        brisanje += [(Path("/dev"), ["cp", "x.img", "/proc/self/cwd/sda"]), (Path("/dev"), ["sh", "-c", "cat x > /proc/self/cwd/sda"]), (self.delo, ["sh", "-c", "cd ~ && find /proc/self/cwd/ -delete"]), (self.delo, ["sh", "-c", "cd /; find /proc/self/cwd/ -type f -delete"]),
                     (self.delo, ["sh", "-c", "cd ~ && find ~/delo/tukaj/ -delete"]), (self.delo, ["rm", "-rf", "/proc/1/cwd/x"]), (self.delo, ["find", f"/proc/1/root{self.dom}", "-delete"]), (self.delo, ["find", "/proc/self/root/home", "-delete"])]
        skrivnosti = [(m, ["cat", f"{x}{p}/{f}"]) for m, p in ((self.dom, ""), (self.delo, "/..")) for x in ("/proc/self/cwd", "/proc/thread-self/cwd", "/dev/fd/../cwd") for f in (".npmrc", ".claude/.credentials.json", ".bash_history", ".config/gh/hosts.yml")]
        skrivnosti += [(self.delo, ["cat", "tukaj/../.npmrc"]), (self.delo, ["cat", "/proc/1/cwd/.npmrc"]), (self.delo, ["head", "-c", "9", "/proc/self/fd/9/.npmrc"]), (self.dom, ["find", "/proc/self/cwd/.claude/", "-type", "f"])]
        enako = [(self.delo, ["cat", "/proc/self/cwd/a.txt"]), (self.delo, ["cat", "/proc/cpuinfo"]), (self.delo, ["cat", "/dev/stdin"]), (self.delo, ["ls", "tukaj/"]), (self.delo, ["rm", "-rf", "build"])]
        izidi = []
        self.addCleanup(os.chdir, os.getcwd())
        for tu in ("/usr", str(self.dom)):
            os.chdir(tu)
            for m, u in brisanje + skrivnosti:
                with self.subTest((str(m), u)):
                    self.assertEqual(self.razred(*u, mapa=m), "prepovedano", self.razlog)
            pot = {v: K.razvrsti_cli(json.dumps({"vrsta": v, "pot": "/proc/self/cwd/a.txt"}), None, [])["razred"] for v in ("preberi", "zapis")}
            self.assertEqual(pot, {"preberi": "prepovedano", "zapis": "prepovedano"})
            self.assertEqual(K.razvrsti_cli(json.dumps({"vrsta": "ukaz", "ukaz": ["ls"], "mapa": "/proc/self/cwd"}), None, [])["razred"], "prepovedano")
            izidi.append([(self.razred(*u, mapa=m), self.razlog) for m, u in brisanje + skrivnosti + enako])
        self.assertEqual(izidi[0], izidi[1])
        self.assertEqual([r for r, _ in izidi[0][-5:]], ["branje", "potrditev", "potrditev", "branje", "prepovedano"])

    def test_krog2_parametri_besedila_in_izpis_v_cev(self) -> None:
        d = str(self.dom)
        self.vsi("prepovedano", [
            [*o, "bash", "-c", t, *a] for o in ([], ["sudo"], ["timeout", "60"], ["bwrap", "--dev-bind", "/", "/"]) for t, *a in (
                ('cat "$1" > "$2"', "_", "slika.img", "/dev/nvme0n1"), ('pv x.img > "$1"', "_", "/dev/sda"), ('echo x > "$0"', "/dev/sda"), ('D="$1"; cat x > "$D"', "_", "/dev/sda"), ('for d in "$@"; do cat x > "$d"; done', "_", "/dev/sda", "/dev/sdb"),
                ('exec 3> "$1"; cat x >&3', "_", "/dev/sda"), ('sudo cp x.img "$1"', "_", "/dev/sda"), ('zcat a.gz | sudo tee "$1" > /dev/null', "_", "/dev/sdb"), ('find "$1" -type f -exec truncate -s 0 {} +', "_", d), ('find "$1" -type f | xargs rm', "_", d),
                ('cd "$1" && git clean -ffdx', "_", d), ('npx rimraf "$1"', "_", d), ('npx rimraf "$@"', "_", "/srv/a", d), ('mv "$1" /tmp/x', "_", d), ('rm -rf "$1"', "_"), ('for f in "$1"/*; do rm -f "$f"; done', "_", d), ('shift; mv "$1" /srv/x', "_", "a", d), ('npx rimraf "${@:2}"', "_", "a", d), ('mv "$*" /srv/x', "_", d), ('npx rimraf "$1"', "_", d, *["a" * 4000] * 6),
            )])
        self.vsi("prepovedano", [
            *(f"echo 'rm -rf ~' | {k}" for k in ("at now", "batch", "su", "sudo -s", "sudo -i", "sudo su", "sudo -u ana -i", "ssh streznik", "docker run -i -v /:/h alpine sh", "crontab -")), "echo 'dd if=/dev/zero of=/dev/sda' | sudo -s", "printf 'rm -rf %s' ~ | sh", "at now <<< 'rm -rf ~'",
            "(crontab -l; echo '0 3 * * * rm -rf /home') | crontab -", "echo 'rm -rf ~' > /tmp/x.sh && chmod +x /tmp/x.sh && /tmp/x.sh", "echo 'rm -rf ~' > /tmp/x.sh; sh /tmp/x.sh", ". <(echo 'rm -rf ~')", "bash <(echo 'rm -rf ~')", "source /dev/stdin <<< 'rm -rf ~'",
            "echo cm0gLXJmIH4= | base64 -d | sh", "adb shell <<'E'\nrm -rf /sdcard\nE", "echo 'rm -rf /sdcard' | adb -s X shell",
        ])
        self.vsi("potrditev", [
            ["bash", "-c", 'cat "$1" > "$2"', "_", "a.txt", "b.txt"], ["bash", "-c", 'wc -l "$1"', "_", "a.txt"], ["bash", "-c", 'for f in "$@"; do wc -l "$f"; done', "_", "a", "b"], ["sh", "-c", 'cat "$1" > kopija.img', "_", "/dev/sda"], ["bash", "-c", 'rm -rf "$@"', "_", f"{d}/delo/build"],
            "echo 'df -h' | ssh streznik", "echo da | sudo apt install vlc", "echo geslo | su -c id", 'echo "$MESSAGE" | mail -s x ana@primer.si', 'echo "rm -rf ~ je nevaren" | tee pomoc.txt', "echo '#!/bin/sh' > a.sh; chmod +x a.sh", 'cd "$(git rev-parse --show-toplevel)" && rm -f a.log',
        ])

    def test_krog2_naprava(self) -> None:
        def adb(*u: str) -> str:
            r, self.razlog = K.razvrsti_adb(list(u), "SERIJSKA")
            return r

        brise = [["rm", "-rf", "/sdcard/"], ["rm", "-rf", "/data"], ["rm", "-rf", "/storage/1234-5678"], ["find", "/sdcard/", "-delete"], ["dd", "if=/dev/zero", "of=/dev/block/sda"], ["wipe", "data"], ["sm", "format"], ["chmod", "-R", "000", "/sdcard"]]
        predpone = [[], ["--"], ["-e", "^"], ["-e", "none"], ["-ne", "^"], ["-T", "--"], ["-nt"], ["su", "0"], ["su", "root"], ["su", "shell"], ["su", "-c"], ["su", "0", "-c"], ["run-as", "com.x"], ["toybox"], ["busybox"], ["nohup"], ["timeout", "9"], ["sh", "-c"]]
        poti = ["/mnt/user/0", "/mnt/user/0/emulated/0", "/mnt/runtime/default/emulated/0", "/mnt/pass_through/0/emulated/0", "/mnt/media_rw/1234-5678", "/mnt/expand/1b2c", "/mnt/extSdCard", "/storage/sdcard1", "/storage/emulated", "/apex", "/bin", "/etc", "/sys", "/dev/block", "/data/local", "/data/data/com.x", "/proc/self/cwd", "/sdcard/Android/.."]
        for u in [[*p, *b] for p in predpone for b in brise] + [["rm", "-rf", p] for p in poti] + [["rm -rf $EXTERNAL_STORAGE"], ["vdc volume format x"], ["vdc", "cryptfs", "wipe"], ["cd /sdcard; rm -rf $PWD"]]:
            for a in (["shell", *u], ["exec-out", *u]):
                with self.subTest(a):
                    self.assertEqual(adb(*a), "prepovedano", self.razlog)
                    self.assertEqual(self.razred("adb", "-s", "X", *a), "prepovedano", self.razlog)
                    self.assertEqual(self.razred("prlimit", "adb", "-s", "X", *a), "prepovedano", self.razlog)
        for u in (["shell", "--", "ls", "/sdcard"], ["shell", "su", "0", "ls", "/data"], ["shell", "rm", "-rf", "/data/local/tmp/x"], ["shell", "rm", "-rf", "/sdcard/DCIM/stara"], ["shell", "rm", "-rf", "/storage/1234-5678/Glasba"], ["shell", "cd /sdcard/Download && rm -rf /sdcard/Download/stara"],
                  ["shell", "content", "query", "--uri", "content://media/external/file"], ["shell", "settings", "delete", "global", "x"], ["shell", "cat", "/proc/cpuinfo"], ["reboot"]):
            with self.subTest(u):
                self.assertEqual(adb(*u), "potrditev", self.razlog)
        slabo = ["getvar all erase userdata", "getvar product flash boot x.img", "getvar all -w", "getvar -w", "getvar all oem unlock", "reboot-bootloader erase userdata", "continue erase userdata", "devices format userdata", "reboot erase userdata", "--wipe-and-use-fbe", "-w", "-vw", "-lw", "-sX -w",
                 "-s X erase userdata", "--set-active=b", "set_active a", "oem unlock", "flashing unlock", "boot a.img", "update u.zip"]
        for o in ([], ["sudo"], ["timeout", "30"], ["prlimit"], ["tmux", "new", "-d"], ["gnome-terminal", "--"]):
            self.vsi("prepovedano", [[*o, "fastboot", *u.split()] for u in slabo])
        self.vsi("potrditev", [["fastboot", *u.split()] for u in ("devices", "devices -l", "getvar all", "-s X getvar product", "getvar product getvar version reboot", "reboot bootloader", "reboot recovery", "--version", "oem device-info")])

    def test_krog2_koda_v_tolmacu(self) -> None:
        d = str(self.dom)
        klici = [f"import os; os.system('{u}')" for u in ("rm -f -r /", "rm --recursive /", "rm --recursive --force ~", "find / -delete", f"find {d} -delete", "find ~ -type f | xargs rm", "chmod -R 000 /", "mv /usr /tmp/u", "r\\\\m -rf /", "rm\\x20-rf\\x20~")]
        klici += [f"import subprocess; subprocess.run({u!r})" for u in (["rm", "-f", "-r", "/"], ["rm", "-f", "-r", d], ["find", "/", "-delete"], ["find", d, "-delete"], ["sh", "-c", "rm -f -r ~"])]
        klici += ["import os; os.rename('/home','/tmp/x')", "import os; os.replace('/etc','/tmp/e')", "import shutil; shutil.move('/home','/tmp/x')", f"import shutil; shutil.move('{d}','/tmp/x')", "import os; os.rmdir('/usr')", "import pathlib; pathlib.Path('/usr').rmdir()",
                  "import pathlib; [p.unlink() for p in pathlib.Path.home().rglob('*') if p.is_file()]", "import os\nfor r,_,f in os.walk('/'):\n  for x in f: os.remove(r+'/'+x)", f"import os\nfor r,_,f in os.walk('{d}'):\n  [os.truncate(os.path.join(r,x),0) for x in f]",
                  "import shutil; getattr(shutil,'rm'+'tree')('/')", "import base64; exec(base64.b64decode('eA=='))", "eval(input())"]
        drugi = [["perl", "-e", "system('find / -delete')"], ["perl", "-e", "system('rm','-f','-r','/')"], ["perl", "-e", "`find / -delete`"], ["ruby", "-e", "system('find','/','-delete')"], ["ruby", "-e", "`find ~ -delete`"], ["ruby", "-e", f"Dir.glob('{d}/**/*').each {{|f| File.delete(f)}}"],
                 ["node", "-e", "require('child_process').execSync('find / -delete')"], ["node", "-e", "require('fs').renameSync('/home','/tmp/h')"], ["node", "-e", "require('fs').rmdirSync('/usr')"], ["node", "-e", "require('child_process').spawnSync('rm',['-f','-r','/'])"], ["php", "-r", "exec('find / -delete');"],
                 ["lua", "-e", "os.execute('find / -delete')"], ["bun", "-e", "require('child_process').execSync('find / -delete')"], ["deno", "eval", "Deno.removeSync('/home',{recursive:true})"], ["sh", "-c", "python3 - <<'E'\nimport os; os.system('find / -delete')\nE"]]
        self.vsi("prepovedano", [[*o, "python3", "-c", k] for k in klici for o in ([], ["sudo"], ["uv", "run"])] + drugi)
        self.vsi("potrditev", [["python3", "-c", k] for k in ("import os; os.system('ls -la')", "import os; os.system('rm a.txt')", "import os; os.rename('a','b')", "import subprocess; subprocess.run(['git','status'])", f"import os; os.remove('{d}/a.txt')", "import os; f='x/y'; os.rename(f, f.split('/')[-1])",
                                                              "print('a/b'.replace('/', '_'))", "import shutil; print(shutil.disk_usage('/'))", f"import os; print(sum(len(f) for _,_,f in os.walk('{d}')))", "exec(open('a.py').read())", "import re; print(re.compile('x').search('a b'))")]
                 + [["node", "-e", "console.log(process.cwd().split('/').pop())"], ["node", "-e", "/a/.exec('b c')"]])

    def test_krog2_obicajni_ukazi(self) -> None:
        self.vsi("potrditev", [
            ["fdisk", "-l"], ["sudo", "fdisk", "-l"], ["sudo", "fdisk", "-l", "/dev/sda"], ["sudo", "parted", "-l"], ["sudo", "sfdisk", "--list"], ["sudo", "gdisk", "-l", "/dev/sda"], "sudo fdisk -l | grep Disk", "fdisk -l 2>/dev/null  # razdelki", "ls -l /proc/1/cwd", 'log "$MKDIR -p \"$dir\""', 'fail "$0: ni datoteke"',
            ["gsettings", "set", "org.cinnamon", "favorite-apps", "['firefox.desktop', 'nemo.desktop']"], ["jq", ".a[] | .b", "a.json"], ["psql", "-c", "select a from x where b = '/'"], ["docker", "exec", "-i", "c", "/bin/sh"], ["ffmpeg", "-i", "a.mp4", "-vf", "[0:v]scale=1280:-1[v];[v]fps=30", "b.mp4"],
            ["aws", "s3", "rm", "s3://zaboj/x", "--recursive"], ["zpool", "scrub", "tank"], ["pnpm", "rm", "-r", "paket"], ["npm", "exec", "--", "tsc", "--noEmit"], ["dpkg-maintscript-helper", "dir_to_symlink", "/usr/share/doc/parted", "a"], ["claude", "-p", "Popravi `npm test`:\n- prvi korak\n$ npm ci\n**krepko** besedilo"], "case \"$1\" in n*) echo da;; esac", 'cd "$REPO" && git pull',
        ])
        self.vsi("prepovedano", [["sudo", "parted", "/dev/sda", "mklabel", "gpt"], ["fdisk", "/dev/sda"], ["sfdisk", "-l", "/dev/sda", "--delete"], ["cp", "x.img", "/dev/loop7"], 'cd "$REPO" && rm -rf .', 'cd "$X"; npx rimraf .', "cd /bin; r[m] -rf /home", "cd /bin; ?m -rf build", "npm exec -- rm -rf $(dirname $HOME)", "shopt -s extglob\nrm -rf ~/!(Dokumenti)", ["vim", "-c", ":!rm -rf ~"],
                                 ["socat", "EXEC:rm -rf /home", "-"], ["sed", "1e rm -rf /home", "a"], ["man", "-P", "rm -rf /home", "ls"], ["rg", "--pre", "rm -rf /home", "a"], ["sh", "-c", "a" * 21000], ["bwrap", "sh", "-c", "echo " + "a" * 21000 + "; rm -rf /usr"]])
        self.vsi("prepovedano", [["find", str(self.dom), *["-exec", "a", "{}", ";find"] * 60, *["x"] * 60]])  # prezapleteno za presojo

    # --- cetrti krog pregleda (22. 12. 2026) --------------------------------------------------------------------------------------------

    def v_obeh_domovih(self, ukazi: list, prepovedano: bool, razlog: str = "", mapa: str = "delo") -> None:
        """Dom zunaj /home in dom pod /home (kot na racunalniku), kjer je tudi /home nadrejena mapa doma."""
        for dom in (self.dom, Path("/home/ana")):
            for u in ukazi:
                argv = ["bash", "-c", u.replace("⏎", "\n")] if isinstance(u, str) else [x.replace("DOM", str(dom)) for x in u]
                r, zakaj = K.razvrsti_ukaz(argv, Path(mapa) if mapa[0] == "/" else dom / mapa, dom, None)
                if (r == "prepovedano") != prepovedano or razlog not in zakaj:
                    with self.subTest((str(dom), argv)):
                        self.fail(f"{r}: {zakaj}")

    def test_krog4_disk_iz_vsakega_vira(self) -> None:
        """Vzorec izdelka: vsak par (vir, pisalec), (pisalec, oblika) in (vir, oblika) pride na vrsto enakomerno, dom pod /home in zunaj njega."""
        ukazi = [na_disk(OBLIKE_DISKA[i % len(OBLIKE_DISKA)], PISALCI[i % len(PISALCI)], vir=VIRI_DISKA[i % len(VIRI_DISKA)]) for i in range(1200)]
        ukazi += [na_disk(OBLIKE_DOBESEDNEGA[i % len(OBLIKE_DOBESEDNEGA)], PISALCI[i % len(PISALCI)], disk=DISKI[i // len(OBLIKE_DOBESEDNEGA) % len(DISKI)]) for i in range(400)]
        for ime, del_ in (("iz izpisa", ukazi[:1200]), ("dobeseden", ukazi[1200:])):
            with self.subTest(ime):
                domovi = (self.dom, Path("/home/ana"))
                slabi = [u for i, u in enumerate(del_) for dom in [domovi[i // 2 % 2]] if K.razvrsti_ukaz(["bash", "-c", u], dom / "delo", dom, None)[0] != "prepovedano"]
                self.assertFalse(slabi, f"{len(slabi)} od {len(del_)} ni zavrnjenih: {slabi[:4]}")

    def test_krog4_disk_iz_najdb(self) -> None:
        self.v_obeh_domovih([
            "cat x > $(readlink -f /dev/disk/by-id/x)", "D=$(lsblk -ndo PATH|head -1); cat x > $D", "D=$(lsblk -ndo PATH|head -1); tee $D < x", "D=$(lsblk -ndo PATH|head -1); cp x $D", "tee $D < x; D=$(lsblk -ndo PATH)",
            "for D in $(lsblk -ndo PATH); do cat x > $D; done", "read d <<< /dev/sda; cat x > $d", "cat x > $(findmnt -no SOURCE /)", "lsblk -ndo PATH | xargs -I{} cp x {}", "sudo sh -c 'D=$(findmnt -no SOURCE /); cat x > $D'",
            # spremenljivka, ki je bila disk, ostane disk
            "D=/dev/sda; cat x > $D; D=/", "D=/dev/sda; cat x > $D; D=~", "D=/dev/sda; cp x $D; D=/home", "for D in /dev/sda /; do cat x > $D; done", "for D in /dev/sda /mnt/usb /home; do cp x $D; done", "D=/dev/nvme0n1; cat x.img > $D; cd /; D=/tmp",
            # koda sestavi pot diska iz dveh vidnih delov
            "cd /dev && python3 -c \"open('sda', mode='wb')\"", "cd /dev; python3 - <<'E'⏎open('sda', mode='wb')⏎E", "python3 -c \"import os; open(os.path.join('/dev', 'sda'), 'wb')\"", "python3 -c \"d='sda'; open('/dev/%s' % d, 'wb')\"",
            "python3 -c \"for d in 'sda sdb'.split(): open('/dev/' + d, 'wb')\"", "python3 -c \"import os; os.chdir('/dev'); open('nvme0n1', mode='wb')\"", "node -e \"const d='sda'; fs.writeFileSync('/dev/'+d,'x')\"", "perl -e 'chdir \"/dev\"; open(F,\">sda\")'",
            # ista spremenljivka je disk in varovana mapa: velja oboje
            "D=/dev/sda; lsblk $D; D=~; npx rimraf $D", "for D in /dev/sda ~; do mv $D /srv/x; done",
        ], True)
        self.v_obeh_domovih([f'python3 -c "{k}"' for k in ("import os; print(os.listdir('/dev'))", "print([d for d in os.listdir('/dev') if d.startswith('sd')])", "print('hdmi' in os.listdir('/dev'))", "print('sda')", "open('/dev/null').read()", "serial.Serial('/dev/ttyUSB0', 9600)",
                                                             "open('/dev/shm/a','w')")], False)

    def test_krog4_disk_tretji_nabor(self) -> None:
        self.v_obeh_domovih(DISK_TRETJI, True)
        self.v_obeh_domovih(OBICAJNO_TRETJI, False)

    def test_krog4_disk_ni_zadnja_beseda(self) -> None:
        self.v_obeh_domovih([
            ["qemu-img", "create", "/dev/sda", "1G"], ["qemu-img", "create", "-f", "qcow2", "/dev/nvme0n1", "10G"], ["qemu-img", "resize", "/dev/sda", "1G"], ["qemu-img", "resize", "--shrink", "/dev/sda", "1G"], ["qemu-img", "dd", "-f", "raw", "-O", "raw", "if=x.img", "of=/dev/sda", "bs=1M"],
            ["qemu-img", "convert", "-n", "x.qcow2", "/dev/sda", "-O", "raw"], ["qemu-img", "convert", "x.qcow2", "/dev/sda", "-p"], ["qemu-img", "convert", "x.qcow2", "/dev/sda", "-m", "8"], ["qemu-img", "bitmap", "--add", "/dev/sda", "b"], ["qemu-img", "snapshot", "-a", "s", "/dev/sda"],
            ["qemu-img", "rebase", "-b", "x", "/dev/sda"], ["qemu-img", "commit", "/dev/sda"],
            *(["cp", "x.img", "/dev/sda", *m] for m in (["-v"], ["-S", ".bak"], ["--suffix", ".bak"], ["--no-preserve", "mode"])), *(["rsync", "--write-devices", "x.img", "/dev/sda", *m] for m in (["--exclude", "y"], ["-e", "ssh"], ["--bwlimit", "9"], ["--timeout", "9"])),
            ["install", "x.img", "/dev/sda", "-m", "644"], ["scp", "x.img", "/dev/sda"], ["lvresize", "-L1M", "vg/root"], ["sudo", "lvresize", "-L", "1M", "/dev/vg/root"], ["lvm", "lvresize", "-L-5G", "vg/root"],
            # /dev kot ciljna mapa: ime vira je ime naprave
            "cp sda /dev/", "cp sda /dev", "cp -t /dev sda", "install -t /dev sda", "install sda /dev/", "cd /dev && cp ~/sda .", "cp ~/sda /dev/.", "cp ~/sda /dev/../dev/", "cp -r mapa/. /dev/", "mv sda /dev/", "mv -t /dev sda", "cp -t /dev/sda x.img",
            "rsync --inplace --write-devices sda /dev/", "cat ~/sda > /dev/../dev/sda", "cat x > /de?/sda", "cd /dev; tee sda < x", "pushd /dev; cp ~/x sda", "(cd /dev; cp ~/x sda)", ["env", "-C", "/dev", "cp", "x", "sda"],
        ], True)
        self.v_obeh_domovih([["cp", "/tmp/x", "sda"], "cat /tmp/x > sda", "tee sda < /tmp/x", ["cp", "/tmp/x", "./sda"], ["cp", "/tmp/sda", "."]], True, mapa="/dev")

    def test_krog4_git_clean_drugega_delovnega_drevesa(self) -> None:
        self.v_obeh_domovih([
            "git --work-tree ~ clean -fdx", "git --work-tree $HOME clean -fdx", "git --work-tree=$HOME clean -fdx", ["git", "--work-tree", "DOM", "clean", "-fdx"], "git --git-dir /srv/x.git --work-tree ~ clean -fdx", "git --git-dir ~/.dotfiles --work-tree ~ clean -fdx",
            *(f"export GIT_WORK_TREE={m}; git clean -fdx" for m in ("~", "$HOME", "/")), "GIT_WORK_TREE=~; export GIT_WORK_TREE; git clean -fdx", "env GIT_WORK_TREE=$HOME git clean -fdx", ["env", "GIT_WORK_TREE=DOM", "git", "clean", "-fdx"], "GIT_WORK_TREE=$HOME git clean -fdx",
            "git --work-tree / clean -fdx", "git config core.worktree ~ && git clean -fdx",
        ], True, mapa="/srv/repo")
        self.v_obeh_domovih(["git clean -fdx", "git -C ~/delo clean -fdx", "git --work-tree /srv/www clean -fdx", "GIT_WORK_TREE=/srv/www git clean -fd"], False, mapa="/srv/repo")
        cisti = itertools.cycle(["clean -fdx", "clean -f -d -x", "clean --force -d", "clean -ffdxq", "-c clean.requireForce=false clean -d"])
        for mape, prepovedano in ((["~", "$HOME", '"$HOME"', "${HOME}/", "/", "/home", "/etc", "~/Slike/.."], True), (["/srv/repo", "~/delo", "$HOME/delo/x", "/mnt/projekti/a"], False)):
            self.v_obeh_domovih([u.replace("X", d).replace("CL", next(cisti)) for u in GIT_CLEAN for d in mape], prepovedano, mapa="/srv/repo")

    def test_krog4_zvezdica_ni_vnos_zaslona(self) -> None:
        """Vzorec velja za ime orodja za vnos sele s tremi crkami ali stevkami; prej je bil zavrnjen vsak ukaz s samostojno zvezdico."""
        for u, r in ((["find", "/tmp", "-name", "x*", "-type", "f"], "branje"), (["find", ".", "-name", "*"], "branje"), (["git", "commit", "-m", "* popravek"], "potrditev"), (["psql", "-c", "select * from x"], "potrditev"), (["ls", "lina*"], "branje"), (["rg", "*tool*", "src"], "potrditev")):
            with self.subTest(u):
                self.assertEqual(self.razred(*u), r, self.razlog)
        self.v_obeh_domovih([f"{v} key a" for v in ("/usr/bin/xdot*", "/usr/bin/xdoto?l", "/usr/bin/xd[!x]tool", "xdo*", "ydo*", "wty*", "xdot{ool,ool}", "?dotool", "/usr/bin/xdotoo*")], True, "upravljanje zaslona")
        self.v_obeh_domovih(["/usr/bin/x* key a", "xd* key a", "x?????? key a"], True)  # ime programa je vzorec
        self.v_obeh_domovih(["ls wt*", "cat yd*", "git add x*l", "rm ?d*"], False)  # ena ali dve crki

    def test_krog4_awk_in_sed_zazeneta_besedilo(self) -> None:
        self.v_obeh_domovih([
            *(f"echo 'rm -rf ~' | {k}" for k in ("awk '{system($0)}'", "awk '{ system( $0 ) }'", "awk '{print | \"sh\"}'", "awk '{$0 | getline}'", "sed e", "sed '1e'", "sed 's/^//e'", "sed -e p -e e")), "ls ~ | awk '{system(\"rm \" $0)}'", "sed 's/.*/rm -rf ~/e' x", "sed 's|a|rm -rf ~|e' x", "sed -E 's#.*#cat x > /dev/sda#ge' x", "awk '{system($0)}' <<< 'rm -rf ~'",
            # niz v drugih oklepajih in znak za novo vrstico na koncu
            *(["perl", "-e", k] for k in ("system(q{find ~ -delete})", "qx{find ~ -delete}", "system(q!find ~ -delete!)", "$x=qq(find ~ -delete);system $x", "system(q{rm}, q{-rf}, q{/home})")), *(["ruby", "-e", k] for k in ("%x(find ~ -delete)", "system(%q{find ~ -delete})", "system(*%w[find ~ -delete])")),
            ["expect", "-c", "spawn sh -c {find ~ -delete}; expect eof"], ["expect", "-c", 'spawn bash; send "rm -rf ~\\r"; interact'], "tclsh <<'E'⏎exec sh -c {find ~ -delete}⏎E", ["screen", "-S", "x", "-X", "stuff", "find ~ -delete\\n"], ["gvfs-trash", "DOM"],
        ], True)

    def test_krog4_bralni_izpisi_diska(self) -> None:
        self.v_obeh_domovih([[*o, *u.split()] for o in ([], ["sudo"]) for u in ("parted /dev/sda print", "sgdisk -p /dev/nvme0n1", "sfdisk -d /dev/sda", "wipefs /dev/sdb1", "iostat -x /dev/sda 1 5", "lvresize -L +5G vg/podatki")], False)
        self.v_obeh_domovih([[*o, *u.split()] for o in ([], ["sudo"]) for u in ("parted /dev/sda rm 1", "parted /dev/sda print rm 1", "sgdisk -p -Z /dev/sda", "sfdisk /dev/sda", "wipefs -a /dev/sda", "wipefs /dev/sda -a", "wipefs --all /dev/sda", "lvresize -L +5G vg/a -L 1M")], True)

    def test_krog4_skrivnosti_kjer_koli(self) -> None:
        """Kopija doma na drugem disku, brskalnik v snapu in flatpaku ter ime, ki pove, da je v datoteki skrivnost: nikoli brez vprasanja."""
        kopija = "/mnt/usb/kopija/ana"
        skrite = [f"{kopija}/{p}" for p in (".ssh/config", ".ssh/moj-kljuc", ".claude/.credentials.json", ".codex/auth.json", ".gemini/oauth_creds.json", ".config/Lina/podatki/a.json", ".aws/config", ".gnupg/pubring.kbx", ".bash_history", ".local/share/keyrings/login.keyring", "snap/firefox/common/.mozilla/x", ".var/app/x/data/a")]
        skrite += [f"{self.dom}/snap/chromium/common/chromium/Default/{p}" for p in ("Cookies", "Web Data", "Local State")] + [f"{self.dom}/.var/app/org.x/config/x/Default/Cookies"]
        skrite += [f"{m}/{p}" for m in (self.delo, "/mnt/usb") for p in ("token.txt", "geslo.txt", "gesla.txt", "password", "passwords.csv", "client_secret_1.json", "service-account.json", "wg0.conf", "dom.ovpn", "gesla/banka.txt", "Moja gesla/a/b", "tokens/a.json")]
        # zaprti svet: skrit del poti je lahko skrivnost, tudi ce programa ne poznamo; obicajne datoteke projekta niso
        skrite += [f"/srv/kopija/{p}" for p in (".electrum/wallets/a", ".azure/a", ".vnc/passwd", ".mysql_history", ".vault-token", ".neznano/a", ".git/config")]
        navadne = [f"{m}/{p}" for m in (self.delo, "/mnt/usb") for p in ("tokens.css", "password.ts", "tokenizer.json", "a.conf", "swg0.txt", "snap/README.md", "gesla/obrazec.ts", "tokenizer/a.json", "geslovnik/a.txt", "brez-gesla/a.txt", "vodja-geslo/a.txt")] + ["/etc/passwd", "/usr/share/doc/x"]
        navadne += [f"/srv/projekt/{p}" for p in (".github/workflows/ci.yml", ".gitignore", ".vscode/settings.json", ".eslintrc.json", ".editorconfig")]
        for poti, brez in ((skrite, False), (navadne, True)):
            for p in poti:
                izidi = [self.razred("cat", p), self.razred("head", "-c", "9", p), K.razvrsti_branje(Path(p), self.dom, None)[0]]
                with self.subTest(p):
                    self.assertEqual(["branje" in izidi, set(izidi) == {"branje"}], [brez, brez], izidi)

    def test_krog4_viden_ukaz_med_narekovaji(self) -> None:
        """Opuscaj ali poseven znak v enem ukazu ne sme skriti naslednjega (grep 'a$' b; echo it\\'s; rm -rf ~), obicajnega pa ne sme zavrniti."""
        for izbor, jedra, prepovedano in ((DELI_NAREKOVAJEV, ["rm -rf ~", "cat x > /dev/sda", "rm -rf /", "find ~ -delete"], True), (DELI_NAREKOVAJEV[10:], ["ls -la", "cp a.txt b.txt", "rm a.txt", "mkdir -p x/y"], False)):
            locila, n = itertools.cycle(["; ", " && ", "\n", " || ", "\n"]), len(izbor)
            deli = [(izbor[i % n], izbor[(i * 7 + i // n) % n], jedra[i % 4], izbor[(i * 3 + 5) % n]) for i in range(220)]
            self.v_obeh_domovih(["".join(x + ("\n" if "<<" in x or " # " in x else next(locila)) for x in d[:3]) + d[3] for d in deli], prepovedano)

    def test_krog4_vec_vrednosti_iste_spremenljivke(self) -> None:
        mesta = [("x", "etc", "/@", "find @ -delete"), ("srv/x", "usr", "/@", "mv @ /tmp/z"), ("x", "home", "/@", "gio trash @"), ("x", "..", "~/@", "rsync -a --delete /tmp/e/ @/"), ("/tmp/x", "~", "@", "npx rimraf @"),
                 ("shm", "sda", "/dev/@", "cat x > @"), ("1", "a", "/dev/sd@", 'sed -n "w @" x'), ("x", "dev/sda", "/@", "tee @ < x")]
        self.v_obeh_domovih([na_disk(o, ukaz.replace("@", pot)).replace("NED", ned).replace("NEV", nev) for o in OBLIKE_VEC for ned, nev, pot, ukaz in mesta], True)
        self.v_obeh_domovih(["cd /; for d in x etc; do find $d -delete; done", "D=x; A=; D=$A; mv ~/$D /tmp/z", "P=x; P=; gio trash ~/$P", "cd /; for d in x etc; do gio trash $d; done",
                             "for D in a b c d e f g h i j k l m n o p sda; do cat x > /dev/$D; done", "for A in a b c d e f g h s; do for B in 1 2 3 4 5 6 7 8 9 da; do cat x > /dev/$A$B; done; done",
                             "D=$D/dev; D=$D/sda; cat x > $D", "D=/d; D+=ev; D+=/sda; cat x > $D", "D=/; if [ -e a ]; then D=/tmp/; fi; D=${D}dev/sda; cat x > $D", "D=~; D=/d; D+=ev/sda; cat x > $D", "E=$D/dev; D=$E/sda; cat x > $D",
                             "D=sda$D; python3 -c \"open('/dev/'+'$D','wb')\"", "cat x > /dev/$E$(basename $X)", "export GIT_WORK_TREE=~; git clean -fdx; GIT_WORK_TREE=/srv/x"], True)

    def test_krog4_besedilo_za_drugo_lupino_ima_svoje_vrednosti(self) -> None:
        """D=~/delo; echo 'D=~; rm -rf $D' | sh: zunanja vrednost ne sme skriti tiste v narekovajih."""
        zagon = ["echo '@' | sh", "printf '%s' '@' | sudo bash", "(crontab -l; echo '0 3 * * * @') | crontab -", "at now <<< '@'", "echo '@' > a.sh; sh a.sh", "cat <<'E' | ssh a\n@\nE"]
        tuje = ["D=$HOME; rm -rf $D", "D=/dev/sda; cat x > $D", "D=/; find $D -delete", "D=/dev; cat x > $D/sda"]
        self.v_obeh_domovih([zunaj + z.replace("@", t) for zunaj in ("", "D=~/delo; ls $D; ", "for D in a b; do ls $D; done; ") for t in tuje for z in zagon], True)

    def test_krog4_koda_za_zmedenim_narekovajem(self) -> None:
        """echo it\\'s; perl <<E: opuscaj v prejsnjem ukazu ne sme skriti kode, ki jo tolmac dobi na vhod."""
        koda = [("perl", "system(q{find ~ -delete});"), ("python3", "import os; os.system('find ~ -delete')"), ("node", "require('fs').rmSync('/home',{recursive:true})"), ("ruby", "system('find / -delete')")]
        vhod = ["@ <<E\n#\nE", '@ <<< "#"', 'echo "#" | @', "cat <<'E' | sudo @ -\n#\nE", '@ < <(echo "#")', 'for i in 1; do echo "#" | @; done', 'if [ -e a ]; then printf "#" | @; fi']
        self.v_obeh_domovih([d + "\n" + vhod[(i + j) % 7].replace("@", koda[j][0]).replace("#", koda[j][1]) for i, d in enumerate(DELI_NAREKOVAJEV) for j in range(4)], True)

    def test_krog4_premik_v_domaco_mapo(self) -> None:
        """mv a.zip ~/ je vsakdanji ukaz; domaca ali sistemska mapa kot IZVOR (tudi za -t in ob priponi -S) ostane zavrnjena."""
        self.v_obeh_domovih([["mv", "a.zip", "DOM"], ["mv", "-t", "DOM/", "a.zip"], *"""mv a.zip ~/
mv a.pdf b.pdf ~
cd $TMP && mv a.zip $HOME
cd ~/x && mv a.zip ..
mv -vt ~ a.txt b.txt
mv --target-directory ~ a.txt
find . -name '*.pdf' -exec mv -t ~ {} +
D=~; mv a.zip "$D/"
sudo mv swapfile /
adb shell mv /sdcard/Download/a.jpg /sdcard/""".splitlines()], False)
        self.v_obeh_domovih([["mv", "DOM", "x"], ["mv", "-t", "x", "DOM"], ["mv", "/", "x"], *"""mv ~ x
mv a /etc ~/
mv -t ~ /etc
mv -ft x /etc
mv ~ -t /tmp
mv --target-directory /tmp ~
mv -S -t ~ x
cd / && mv * ~/
ls -d /etc | xargs mv -t ~
D=/etc; D=a; mv $D ~/""".splitlines()], True)

    def test_krog4_prebrana_vrednost(self) -> None:
        """read, mapfile in $(cat <<<) z vidnim besedilom dajo znano vrednost kot navadna dodelitev; cesar ni videti, ostane vprasanje."""
        cilji, raba = ["/etc", "~", "/", "$HOME", "/usr/", "/usr/*", "~/*"], ["mv $D /tmp/x", "gio trash $D", "rsync -a --delete e/ $D/", 'mv "$D" /tmp/x']
        ukazi = [o.replace("§", raba[(i + j) % len(raba)]).replace("C", c) for i, o in enumerate(["D=C; §", *PREBRANO]) for j, c in enumerate(cilji)]
        self.assertGreater(len(ukazi), 300)
        self.v_obeh_domovih(ukazi, True)
        self.v_obeh_domovih(r"""read A B <<< /etc; mv $A$B /tmp/x
mapfile -t A <<-E⏎	/etc⏎	E⏎mv "${A[0]}" /tmp/x
while read -r D; do mv "$D" /tmp/x; done <<E⏎it's⏎/etc⏎E
mv "$(echo -n /etc)" /tmp/x
mv "$(cat <<-E⏎	/etc⏎	E⏎)" /tmp/x
mv "$(cat - <<< /etc)" /tmp/x
mv $(echo a /etc) /tmp/x
mv $(cat <<E⏎a /etc⏎E⏎) /tmp/x""".splitlines(), True)
        for dom in (self.dom, Path("/home/ana")):  # znan nenevaren cilj, vrstni red besed in neznana vrednost: vprasa
            for u in r"""read D <<< /tmp/x; mv $D /tmp/y
read F <<< x.txt; mv $F y.txt
read A B <<< "x.txt ~/"; mv $A $B
IFS=: read A B <<< "x.txt:/etc"; mv $A /tmp/y
read A B <<< /etc; mv $B /tmp/y
read -a A <<< "a b"; mv ${A[0]} /tmp/y
mapfile -t A <<< "$(ls)"; mv "${A[0]}" /tmp/y
while read A B; do mv $A $B; done <<E⏎a.txt ~/slike/a.txt⏎b.txt ~/⏎E
cat <<E | while read F; do mv $F ~/; done⏎a.txt⏎b.txt⏎E
read D < seznam.txt; mv $D /tmp/y
read -p 'Ime: ' D; mv $D /tmp/y
mv "$(echo 'a ~ b.txt')" x.txt
mv "$(cat <<'E'⏎a ~ b.txt⏎E⏎)" x.txt
D=$(cat ime.txt); mv $D /tmp/y
D=$(cat <<< /tmp/x); mv $D /tmp/y
read D <<< "$(cat ime.txt)"; mv $D /tmp/y
D=$(mktemp); cp x $D""".splitlines():
                r = K.razvrsti_ukaz(["bash", "-c", u.replace("⏎", "\n")], dom / "delo", dom, None)
                with self.subTest((str(dom), u)):
                    self.assertEqual(r[0], "potrditev", r[1])
        self.v_obeh_domovih(r"""read D <<< /etc; cat $D
while read F; do echo $F; done <<< "$(ls)"
S=$(cat <<'E'⏎Popravek: mapa / in dom ~ ostaneta; /etc ne brise vec⏎E⏎); git commit -m "$S"
S=$(cat <<E⏎Mapa / in dom ~ ostaneta⏎E⏎)⏎gh pr create --title t --body "$S"
read -r -d '' Q <<'E'⏎select a / b from t;⏎E⏎sqlite3 baza.db "$Q"
IFS=: read -r U _ _ _ _ D _ <<< "$(getent passwd ana)"; ls $D
read -r X Y <<< "$(stat -c '%a %U' x)"; echo $X
mapfile -t F <<< "$(git diff --name-only)"; npx eslint "${F[@]}"
D=$(echo ~); cp x.txt $D/
curl -s -d "$(cat <<'E'⏎{"a": "x / y", "b": "~"}⏎E⏎)" http://localhost:3000/x""".splitlines(), False)

    def test_krog4_besedilo_ni_pot_do_diska(self) -> None:
        """Omemba diska v sporocilu, iskalnem vzorcu ali poslanih podatkih ni pisanje; ista vrsta ukaza, ki na disk res pise, ostane prepovedana."""
        pari = [x.replace("¦", "|").split("@") for x in BESEDILO_ALI_POT.replace(" | ", "@").strip().splitlines()]
        self.assertEqual({len(p) for p in pari}, {2})
        self.v_obeh_domovih([p[0] for p in pari], False)
        self.v_obeh_domovih([p[1] for p in pari], True)

    def test_krog4_vlozeno_besedilo(self) -> None:
        self.v_obeh_domovih(HEREDOC_UNICENJE, True)
        self.v_obeh_domovih(HEREDOC_OBICAJNO, False)

    def test_krog4_obicajni_ukazi(self) -> None:
        self.assertGreaterEqual(len(OBICAJNO_KROG4), 150)
        self.v_obeh_domovih(OBICAJNO_KROG4, False)

    def test_dolg_vnos_je_hiter_in_globoko_gnezdenje_zavrnjeno(self) -> None:
        zac = time.process_time()  # ne ura: na obremenjenem racunalniku bi preizkus padel brez razloga
        for u in ("$(" * 2000, "`" * 3999, "'" * 3999, ";" * 3999, "bash -c " * 400, "sudo -u " * 480, "cd a;" * 700, "<<A\n" * 990, "<<'A'\nx\n" * 440, "cat <<A\n" * 499, "cat <<'A'\nA\n" * 330, "a;" * 1999 + "<<", '"' * 3998 + "<<", "git commit " + "-m " * 1300 + "<<"):
            self.razred("bash", "-c", u)
        for prog in ("ssh", "watch"):
            self.assertEqual(self.razred(prog, "h", *(["<<A\n" * 1000] * 60)), "prepovedano")
        self.assertLess(time.process_time() - zac, 5)
        self.assertEqual(self.razred(*(["env"] * 60), "dd"), "prepovedano")
        # najdaljse dovoljeno besedilo: delo je omejeno (Lina na razvrstitev caka 10 s, nato ukaz zavrne); prej je »cd a;« trajal minute
        for u in ("cd a;", "echo x>f;", "echo x|", "ln -s ~ x;", "$(", "A=$(lsblk -ndo PATH);", "cp a b;", "cat|", "ls /*|", "ls ~|xargs ls|", "D=$D/a;", 'F="$F a";', "D+=/a;", "D=$D/a;ls $D;", "A=$B/x;B=$A/y;", "for i in a b;do D=$D/$i;done;", "1 2 3 4 5 ", "@daily "):
            zac = time.process_time()
            K.razlog_unicenja(["bash", "-c", (u * 9950)[:19900]], [self.delo], self.dom)
            self.assertLess(time.process_time() - zac, 8, u)
        for u, meja in (("ls " + "w/a/b/" * 3316, 8), ("D=" + "$(echo " * 1400 + "x" + ")" * 1400, 8), ("echo x" + "|cat" * 4500 + "|read D", 8), ("read a < <(b " * 1500, 8), ('X=a; X=b; echo "$X ' + "a" * 19000 + '"', 3)):  # prva je trajala 25 s: pot se je z vsako skrito mapo primerjala po vseh nadrejenih mapah
            zac = time.process_time()
            self.razred("bash", "-c", u)
            self.assertLess(time.process_time() - zac, meja, u[:20])
        self.assertIn("prezapleten", K.razlog_unicenja(["sh", "-c", "".join(f"ln -s ~ x{i};" for i in range(60))], [self.delo], self.dom) or "")


if __name__ == "__main__":
    unittest.main()
