/**
 * Lina, odprta MED namestitvijo (lastnik 18. 12. 2026, 0.2.44 -> 0.2.48): dpkg je tekel 06:48:15-06:48:45, Lina je bila
 * z namizja odprta 06:48:33 in je tekla iz izbrisane stare datoteke (/proc/<pid>/exe ... (deleted)); ponovni zagon
 * skripte je ni zamenjal, oblacek je ostal »Posodobitev zagnana«. Skripta mora po dpkg in pred ponovnim zagonom zapreti
 * vsako Lino, ki tece. Preizkus zazene funkcijo iz skripte v bashu z laznimi pgrep/kill/sleep (nobena prava Lina se ne
 * dotakne); prava namestitev s pkexec tu NI preverjena.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const SKRIPTA = readFileSync(path.resolve("scripts/lina-posodobi.sh"), "utf8");

function funkcija(ime: string): string {
  const m = SKRIPTA.match(new RegExp(`^${ime}\\(\\) \\{\\n[\\s\\S]*?^\\}$`, "m"));
  assert.ok(m, `v skripti ni funkcije ${ime}`);
  return m[0];
}

describe("posodobitev: Lina, odprta med namestitvijo", () => {
  it("ce se stara Lina ni zaprla, skripta ne trdi »namescena in zagnana«", () => {
    assert.match(SKRIPTA, /ZAPRTA=1\nzapri_zagnane \|\| \{ ZAPRTA=0; sporoci /);
    assert.match(SKRIPTA, /if \[ \$ZAPRTA = 1 \]; then sporoci "Lina \$NOVA je namescena in zagnana\."; else /);
    assert.equal((SKRIPTA.match(/namescena in zagnana/g) ?? []).length, 1);
  });

  it("zapri_zagnane poslje TERM samo glavnemu procesu vsake tekoce Line in pocaka", () => {
    // 11 = glavni proces Line, odprte med dpkg; 12 = streznik; 13 = otrok Chromiuma. Po TERM glavnega procesa ni vec.
    const bash = `
      set -u
      IZPIS=$(mktemp)
      ZIVI="11 12 13"
      pgrep() { [ -n "$ZIVI" ] && echo $ZIVI | tr ' ' '\\n'; [ -n "$ZIVI" ]; }
      kill() { echo "kill $*" >> "$IZPIS"; ZIVI=""; }
      sleep() { :; }
      ukaz_procesa() { case $1 in 11) echo "/opt/Lina/lina-lupina ";; 12) echo "/opt/Lina/lina-lupina /opt/Lina/resources/lina/.output/server/index.mjs ";; 13) echo "/opt/Lina/lina-lupina --type=renderer ";; esac; }
      ${funkcija("zapri_zagnane")}
      zapri_zagnane
      cat "$IZPIS"; rm -f "$IZPIS"`;
    const r = spawnSync("bash", ["-c", bash], { env: { PATH: "/usr/bin:/bin" }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n"), ["kill -TERM 11"]);
  });

  it("zapri_zagnane vrne neuspeh, ce Lina po TERM in cakanju se tece", () => {
    const bash = `
      set -u
      pgrep() { echo 11; }
      kill() { :; }
      sleep() { :; }
      ukaz_procesa() { echo "/opt/Lina/lina-lupina "; }
      ${funkcija("zapri_zagnane")}
      if zapri_zagnane; then echo zaprta; else echo tece; fi`;
    const r = spawnSync("bash", ["-c", bash], { env: { PATH: "/usr/bin:/bin" }, encoding: "utf8" });
    assert.equal(r.stdout.trim(), "tece", r.stderr);
  });

  it("po dpkg neuspelo zapiranje zapise in sporoci (ne tiho)", () => {
    assert.match(SKRIPTA, /^zapri_zagnane \|\| \{ ZAPRTA=0; sporoci "Stara Lina se ni zaprla\. Zapri Lino in jo odpri znova\."; \}$/m);
  });

  it("po dpkg in pred ponovnim zagonom skripta zapre Lino, ki se je odprla med namestitvijo", () => {
    const dpkg = SKRIPTA.lastIndexOf('/usr/bin/pkexec /usr/bin/dpkg -i "$DEB" >> "$DNEVNIK" 2>&1\n');
    const zagon = SKRIPTA.indexOf("setsid /opt/Lina/lina-lupina");
    const zapri = SKRIPTA.indexOf("zapri_zagnane", dpkg);
    assert.ok(dpkg > 0 && zapri > dpkg && zapri < zagon, `${dpkg} ${zapri} ${zagon}`);
  });

  it("tudi pred dpkg zapre Lino po isti poti (ena koda, ne dve kopiji)", () => {
    const dpkg = SKRIPTA.lastIndexOf('/usr/bin/pkexec /usr/bin/dpkg -i "$DEB" >> "$DNEVNIK" 2>&1\n');
    const koncaj = SKRIPTA.indexOf("/opt/Lina/lina-lupina --koncaj");
    const pred = SKRIPTA.indexOf("zapri_zagnane", koncaj);
    assert.ok(koncaj > 0 && pred > koncaj && pred < dpkg, `${koncaj} ${pred} ${dpkg}`);
    assert.equal((SKRIPTA.match(/kill -TERM/g) ?? []).length, 1);
  });

  it("isce samo Lino tega uporabnika (Lina drugega uporabnika ne podaljsa cakanja)", () => {
    const vsi = SKRIPTA.match(/pgrep[^\n;|]*lina-lupina/g) ?? [];
    assert.ok(vsi.length >= 3, String(vsi.length));
    for (const k of vsi) assert.match(k, /pgrep -u "\$\(id -u\)" -x lina-lupina/, k);
  });
});
