/** Pregled 11. 12. 2026 (skupina E): preizkusi popravkov hitrosti, videza in nizke prioritete. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "./besedila.ts";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { razdeliDiff, ukazTestnegaPc } from "./razvojni-tok.ts";
import { SipSluzba } from "./sip/sluzba-sip.server.ts";
import { preberiStran, type SpletOdgovor, type SpletZahteva } from "./splet.ts";

const beri = (pot: string) => readFileSync(new URL(`../../../${pot}`, import.meta.url), "utf8");

function odgovor(telo: string): SpletOdgovor {
  return { status: 200, glave: { "content-type": "text/html" }, telo: (async function* () { yield new TextEncoder().encode(telo); })(), prekini: () => undefined };
}

describe("pregled 11. 12.: V-22 globina JSON-LD", () => {
  it("zelo globoko vgnezden JSON-LD ne sesuje branja strani", async () => {
    const n = 300_000;
    const ld = "[".repeat(n) + "]".repeat(n);
    const html = `<html><head><title>Les</title><script type="application/ld+json">${ld}</script></head><body><p>Izdelujemo mize iz hrasta za dom v Sloveniji.</p></body></html>`;
    const b = await preberiStran("https://primer.si/", {
      razresi: async () => ["93.184.216.34"],
      povezava: async (z: SpletZahteva) => (z.pot === "/" ? odgovor(html) : { ...odgovor(""), status: 404 }),
    });
    assert.ok(b.predlog);
  });
});

describe("pregled 11. 12.: V-21 razdeliDiff in ukazTestnegaPc", () => {
  it("majhna meja ne povzroci neskoncne zanke", { timeout: 5000 }, () => {
    const diff = "diff --git a/x b/x\n" + "a".repeat(200) + "\n";
    const kosi = razdeliDiff(diff, 100);
    assert.ok(kosi.length > 1);
  });
  it("mapa z metaznaki je zavrnjena", () => {
    const n = { cilj: "u@h", nodeBin: "/n", npm: "/n/npm", nodeModules: "/m", meja: "3G" };
    assert.throws(() => ukazTestnegaPc(n, "/tmp/x; rm -rf ~"));
    assert.throws(() => ukazTestnegaPc(n, "/tmp/../etc"));
    assert.match(ukazTestnegaPc(n, "/tmp/lina-preveri-ab12"), /^cd \/tmp\/lina-preveri-ab12 /);
  });
});

describe("pregled 11. 12.: K-7 izjema po sprejemu klica", () => {
  it("izjema v odvisnostiMosta sprosti zasedenost in zavrne klic s 500", async () => {
    const o = new EventEmitter() as EventEmitter & { zazeni(): Promise<void>; ustavi(): Promise<void> };
    o.zazeni = async () => undefined;
    o.ustavi = async () => undefined;
    const sprosceni: string[] = [];
    const sluzba = new SipSluzba({
      konfiguracija: async () => ({}) as never,
      odjemalec: () => o as never,
      sprejem: async () => ({ ok: true }),
      odvisnostiMosta: () => { throw new Error("test"); },
      sprosti: (sid) => void sprosceni.push(sid),
    });
    await sluzba.uskladi();
    const zavrnitve: number[] = [];
    o.emit("klic", { stanje: "zvoni", zavrni: (koda: number) => void zavrnitve.push(koda) });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sprosceni.length, 1);
    assert.deepEqual(zavrnitve, [500]);
    await sluzba.ustavi();
  });
});

describe("pregled 11. 12.: V-24 lupina", () => {
  it("otrok, ki ga je ubil signal, ni ziv; zunanja povezava ima catch", () => {
    const m = beri("lupina/main.js");
    assert.match(m, /function jeZiv\(s\) \{[^}]*signalCode === null/);
    assert.doesNotMatch(m, /exitCode !== null\) (return|throw)/);
    assert.match(m, /shell\.openExternal\(url\)\.catch\(/);
  });
});

describe("pregled 11. 12.: K-11 sporocila Twilio v besedilih z sumniki", () => {
  it("kljuci obstajajo v obeh jezikih in strezniki nimajo trdih nizov", () => {
    assert.equal(t("twPocakajMinuto", "sl"), "Počakajte minuto med testnimi klici.");
    assert.equal(t("twPocakajMinuto", "en"), "Wait a minute between test calls.");
    assert.doesNotMatch(beri("src/lib/lina/twilio-preizkus.server.ts"), /new Error\("(Pocakajte|Stevilka mora|Najvec 5|Twilio ni)/);
    assert.doesNotMatch(beri("src/lib/lina/twilio-racun.server.ts"), /se zacne z AC|se zacne s SK/);
  });
});

describe("pregled 11. 12.: videz in dostopnost (G-13, U-13, U-14, U-15, U-12, U-17, U-18)", () => {
  const racunalnik = beri("src/components/lina2/racunalnik.tsx");
  const okvir = beri("src/components/lina2/okvir.tsx");
  const klici = beri("src/components/lina2/prevzeti-klici.tsx");
  const pogovor = beri("src/components/lina2/pogovor.tsx");
  it("G-13: hitra analiza kode je prevedena in ima kljuce v sl in en", () => {
    assert.doesNotMatch(racunalnik, /Hitra analiza kode<|aria-label="Programski jezik"|placeholder="Prilepi odsek|"Zaganjam\.\.\."|>Poskusi znova</);
    for (const k of ["analizaKodeNaslov", "analizaKodeJezik", "analizaKodeGumb", "analizaAkcijaDebug", "poskusiZnova", "preskociNaVsebino", "moriId", "orkProjektZip"] as const) {
      assert.ok(sl2[k] && en2[k], k);
    }
  });
  it("U-14: glavna vsebina je <main> s ciljem za preskok", () => {
    assert.match(okvir, /<main id="glavna-vsebina"/);
    assert.match(okvir, /href="#glavna-vsebina"/);
    assert.doesNotMatch(beri("src/components/lina-desk.tsx"), /<main /);
  });
  it("U-15: utripanje se ob zmanjsanem gibanju ustavi", () => {
    assert.doesNotMatch(klici.replace(/animate-pulse motion-reduce:animate-none/g, ""), /animate-pulse/);
    assert.doesNotMatch(pogovor.replace(/animate-(pulse|ping) motion-reduce:animate-none/g, ""), /animate-(pulse|ping)/);
    assert.doesNotMatch(pogovor, / scroll-smooth/);
    assert.match(pogovor, /prefers-reduced-motion: reduce/);
  });
  it("U-12: gumb Nujni uporablja zetone, ne temno rdece na temnem", () => {
    assert.doesNotMatch(klici, /text-rose-800 border border-rose-200 hover:bg-rose-50/);
    assert.match(klici, /type="search"\s+aria-label=/);
  });
  it("U-13: brez znaka $ in izmisljene poti Linux", () => {
    assert.doesNotMatch(klici, /~\/\.config|text-\[var\(--color-brass\)\]">\$</);
    assert.doesNotMatch(beri("src/components/lina2/moji-racunalniki.tsx"), /placeholder="(e\.g\.|Safeer)/);
  });
  it("U-17: id naslovov je enolicen", () => {
    assert.doesNotMatch(beri("src/components/povezi-telefon.tsx") + beri("src/components/pot-naslova.tsx"), /"pt-naslov"/);
  });
  it("U-18: potrditveni dialog ima opis, Escape in fokus; gumba za vrstni red ne postaneta disabled", () => {
    const n = beri("src/components/narocila-nastavitve.tsx");
    assert.match(n, /aria-describedby="narocila-pot"/);
    assert.match(n, /e\.key === "Escape"/);
    assert.match(n, /autoFocus/);
    assert.doesNotMatch(beri("src/components/lina2/izbira-mozganov.tsx"), /\sdisabled=\{i === 0/);
  });
});
