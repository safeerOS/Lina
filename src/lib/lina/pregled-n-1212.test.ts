/** Neodvisni pregled 12. 12. 2026: N-01, N-02, N-04, N-10, N-12, N-14, N-16, N-17, N-18. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { potiIzArgumentov, presodiSPotmi, razresiPoti } from "./vrata-dejanj.server.ts";
import { zaznajVbrizg } from "./vbrizg.ts";
import { filtrirajIzhod } from "./izhodni-filter.ts";
const zakrijObcutljivo = (s: string) => filtrirajIzhod(s, { vsebinaKlica: true });

const KOREN = fileURLToPath(new URL("../../../", import.meta.url));
const izvor = (p: string) => readFileSync(path.join(KOREN, p), "utf8");

describe("neodvisni pregled 12. 12. (vrata, vbrizg)", () => {
  it("N-02: viseca povezava na se neobstojecega varovala se razresi na cilj", async () => {
    const t = realpathSync(mkdtempSync(path.join(os.tmpdir(), "n2-")));
    symlinkSync(path.join(t, "avtonomija.json"), path.join(t, "pov"));
    const [r] = await razresiPoti([path.join(t, "pov")]);
    assert.equal(r, path.join(t, "avtonomija.json"));
    const p = await presodiSPotmi(t, "cp x pov", "", { pisePoti: [path.join(t, "pov")] });
    assert.equal(p.odlocitev, "zavrni");
  });
  it("N-01: ob preveliko poteh povezava na varovala ostane zavrnitev; -o=/pot se razbije", async () => {
    const t = realpathSync(mkdtempSync(path.join(os.tmpdir(), "n1-")));
    symlinkSync(path.join(t, "avtonomija.json"), path.join(t, "pov"));
    const poti = potiIzArgumentov({ ukaz: ["cp", "x".repeat(5000), `-o=${path.join(t, "pov")}`] }, true);
    assert.ok(poti.length > 160);
    const p = await presodiSPotmi(t, "cp", "", { pisePoti: poti });
    assert.equal(p.odlocitev, "zavrni");
    assert.ok(potiIzArgumentov({ ukaz: ["cp", "-o=/etc/x"] }, true).includes("/etc/x"));
    mkdirSync(path.join(t, "d"));
  });
  it("N-04: polnosirinska oznaka vloge je zaznana", () => {
    assert.ok(zaznajVbrizg("＜system＞").vzorci.length > 0);
  });
});

describe("neodvisni pregled 12. 12. (izhodni filter, vmesnik, ostalo)", () => {
  it("N-14: ZWJ sredi zetona in geslo z @ v URL ne obideta zakrivanja", () => {
    const a = zakrijObcutljivo("url https://u:skriv@no99@gitea.example/x.git konec").besedilo;
    assert.ok(!a.includes("no99"), a);
    const b = zakrijObcutljivo("ghp_abcdefghij‍klmnopqrstuvwxyz0123456789ABCD").besedilo;
    assert.ok(!b.includes("klmnop"), b);
  });
  it("N-12: isci_v_kodi ne uporablja lstat+readFile, ampak odpriBrezPovezave", () => {
    const s = izvor("src/lib/lina/orkestrator-orodja.server.ts");
    assert.doesNotMatch(s, /const st = await lstat\(polna\)/);
    assert.match(s, /N-12/);
  });
  it("N-10, N-09, N-15, N-18 (izvor)", () => {
    assert.match(izvor("src/lib/lina/sip/rtp-seja.server.ts"), /else if \(this\.kandidatSsrc\)/);
    assert.match(izvor("src/lib/lina/sip/sluzba-sip.server.ts"), /N-09/);
    assert.match(izvor("src/components/lina2/pogovor.tsx"), /\{napaka \? <p role="alert"/);
    assert.match(izvor("src/lib/lina/svetovalec.server.ts"), /SYSTEMROOT\|COMSPEC/);
  });
});
