/**
 * F6 doctor (okolje-racunalnika.server.ts): pregled okolja za upravljanje racunalnika z laznimi iskalniki, 60 s predpomnilnik,
 * vir »okolje« v kartici »Kaj potrebuje vas« s stikalom in besedila sl/en. Brez prave naprave in brez namestitve.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { en2, NAPIS_OKOLJA, sl2 } from "../../components/lina2/besedila.ts";
import { setupOwner } from "./auth.server.ts";
import { RED_OKOLJA, RED_VIROV, STRAN_VIRA, vrsticePotreb } from "./kaj-potrebuje-tebe.ts";
import { jeOkoljeVklopljeno, kajPotrebujeTebe, nastaviKajPotrebuje, nastaviOkoljeKajPotrebuje, PRIVZETI_BRALCI } from "./kaj-potrebuje-tebe.server.ts";
import { NAMESTI } from "./navidezni-zaslon.server.ts";
import { ponastaviOkolje, porociloOkolja, preveriOkolje, VELJAVNOST_OKOLJA_MS, type OdvisnostiOkolja } from "./okolje-racunalnika.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-okolje-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

/** Vse namesceno v seji X11. */
const vse = (spremembe: Partial<OdvisnostiOkolja> = {}): OdvisnostiOkolja => ({
  okolje: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
  windows: false,
  najdiZaslon: (ime) => `/usr/bin/${ime}`,
  najdi: (ime) => `/usr/bin/${ime}`,
  obstaja: () => true,
  izvedi: async () => undefined, // bwrap dela
  rsdo: async () => true,
  lokalni: async () => true,
  ...spremembe,
});

const preveri = (odv: OdvisnostiOkolja, dir = "d", zdaj = 0) => {
  ponastaviOkolje();
  return preveriOkolje(dir, odv, zdaj);
};

describe("F6 doctor: pregled okolja", () => {
  it("vse namesceno v X11: nic ne manjka", async () => {
    assert.deepEqual(await preveri(vse()), []);
  });

  it("vsak manjkajoci del je javljen posebej", async () => {
    assert.deepEqual(await preveri(vse({ okolje: { WAYLAND_DISPLAY: "wayland-0" } })), ["wayland"]);
    assert.deepEqual(await preveri(vse({ okolje: { XDG_SESSION_TYPE: "wayland" } })), ["wayland"]);
    assert.deepEqual(await preveri(vse({ najdiZaslon: (i) => (i === "Xvfb" ? null : "/x") })), ["xvfb"]);
    assert.deepEqual(await preveri(vse({ najdiZaslon: (i) => (i === "Xephyr" ? null : "/x") })), ["xephyr"]);
    assert.deepEqual(await preveri(vse({ najdiZaslon: (i) => (/^(metacity|marco)$/.test(i) ? null : "/x") })), ["upravljalnik"]);
    assert.deepEqual(await preveri(vse({ najdiZaslon: (i) => (i === "metacity" ? null : "/x") })), [], "marco zadosca");
    assert.deepEqual(await preveri(vse({ najdi: (i) => (i === "xdotool" ? null : "/x") })), ["xdotool"]);
    assert.deepEqual(await preveri(vse({ obstaja: (p) => !p.includes("at-spi-bus-launcher") })), ["atspi"]);
    assert.deepEqual(await preveri(vse({ obstaja: (p) => !p.endsWith("Atspi-2.0.typelib") })), ["atspi"]);
    assert.deepEqual(await preveri(vse({ rsdo: async () => false })), ["rsdo"]);
    assert.deepEqual(await preveri(vse({ lokalni: async () => false })), ["lokalni"]);
    // safeerctl: najprej sistemska pot, nato PATH (kot naprave-link.server.ts)
    assert.deepEqual(await preveri(vse({ obstaja: (p) => p !== "/usr/bin/safeerctl", najdi: (i) => (i === "safeerctl" ? null : "/x") })), ["safeerctl"]);
    assert.deepEqual(await preveri(vse({ obstaja: (p) => p !== "/usr/bin/safeerctl" })), []);
  });

  it("nic namesceno: vsi deli v stalnem vrstnem redu; napaka bralca = manjka (ne vrze)", async () => {
    const nic: OdvisnostiOkolja = { okolje: { WAYLAND_DISPLAY: "w" }, windows: false, najdiZaslon: () => null, najdi: () => null, obstaja: () => false, rsdo: async () => { throw new Error("x"); }, lokalni: async () => false };
    assert.deepEqual(await preveri(nic), [...RED_OKOLJA]);
  });

  it("Windows: ni pregleda (null)", async () => {
    assert.equal(await preveri(vse({ windows: true })), null);
  });

  it("izid velja 60 s za isto mapo; potem in za drugo mapo znova", async () => {
    ponastaviOkolje();
    let klici = 0;
    const odv = vse({ rsdo: async () => (klici++, true) });
    await preveriOkolje("a", odv, 1000);
    await preveriOkolje("a", odv, 1000 + VELJAVNOST_OKOLJA_MS - 1);
    assert.equal(klici, 1);
    await preveriOkolje("a", odv, 1000 + VELJAVNOST_OKOLJA_MS);
    assert.equal(klici, 2);
    await preveriOkolje("b", odv, 1000 + VELJAVNOST_OKOLJA_MS);
    assert.equal(klici, 3);
    assert.equal(VELJAVNOST_OKOLJA_MS, 60_000);
  });

  it("samo branje: modul ne zaganja programov in ne namesca", () => {
    const src = readFileSync(new URL("./okolje-racunalnika.server.ts", import.meta.url), "utf8");
    assert.doesNotMatch(src, /child_process|execFile|spawn|apt(-get)? install|vklopiZaslon|writeFile|rmSync/);
  });
});

describe("F6 doctor: vir »okolje« v kartici »Kaj potrebuje vas«", () => {
  it("vrstica s stevilom in id-ji (brez besedila), stran Racunalnik, pred klici", async () => {
    const dir = mkdtempSync(path.join(KOREN, "d-"));
    ponastaviOkolje();
    await preveriOkolje(dir, vse({ samoObvezno: true, najdi: () => null, obstaja: (p) => !p.endsWith(".typelib") }), Date.now()); // predpomnilnik = lazno okolje
    const v = await PRIVZETI_BRALCI.okolje(dir, null, new Date());
    assert.deepEqual(v, { stevilo: 2, najstarejse: null, manjka: ["xdotool", "atspi"] });
    assert.equal(STRAN_VIRA.okolje, "racunalnik");
    assert.equal(RED_VIROV.indexOf("okolje"), RED_VIROV.indexOf("klici") - 1);
    assert.deepEqual(vrsticePotreb([{ vir: "okolje", stevilo: 0, najstarejse: null, manjka: [] }]), [], "nic ne manjka = brez vrstice");
  });

  it("neobvezni deli (Xephyr, RSDO, lokalni model, Safeer Link) niso na Domovu in se zanj ne preverjajo", async () => {
    const dir = mkdtempSync(path.join(KOREN, "d-"));
    ponastaviOkolje();
    let klici = 0;
    const ni = async () => (klici++, false);
    const brezNeobveznih = { najdiZaslon: (i: string) => (i === "Xephyr" ? null : "/x"), najdi: (i: string) => (i === "safeerctl" ? null : "/x"), obstaja: (p: string) => p !== "/usr/bin/safeerctl", rsdo: ni, lokalni: ni };
    await preveriOkolje(dir, vse({ ...brezNeobveznih, samoObvezno: true }), Date.now());
    assert.deepEqual(await PRIVZETI_BRALCI.okolje(dir, null, new Date()), { stevilo: 0, najstarejse: null, manjka: [] });
    assert.equal(klici, 0);
    // polni pregled (ukazna vrstica) jih se vedno najde, predpomnilnika se ne mesata
    assert.deepEqual(await preveriOkolje(dir, vse(brezNeobveznih), Date.now()), ["xephyr", "rsdo", "lokalni", "safeerctl"]);
  });

  it("privzeto vklopljeno; stikalo izklopi samo to vrstico in ohrani glavno stikalo", async () => {
    const dir = mkdtempSync(path.join(KOREN, "d-"));
    const token = await setupOwner("geslo-test-1234", dir);
    ponastaviOkolje();
    await preveriOkolje(dir, vse({ samoObvezno: true, najdiZaslon: (i) => (i === "Xvfb" ? null : "/x") }), Date.now());
    assert.equal(await jeOkoljeVklopljeno(dir), true);
    const k = await kajPotrebujeTebe(token, dir);
    assert.deepEqual(k.viri.find((v) => v.vir === "okolje"), { vir: "okolje", stevilo: 1, najstarejse: null, manjka: ["xvfb"] });
    await assert.rejects(nastaviOkoljeKajPotrebuje(false, "tuj", dir));
    assert.deepEqual(await nastaviOkoljeKajPotrebuje(false, token, dir), { okolje: false });
    assert.equal(await PRIVZETI_BRALCI.okolje(dir, token, new Date()), null);
    assert.equal((await kajPotrebujeTebe(token, dir)).viri.some((v) => v.vir === "okolje"), false);
    // glavno stikalo ne povozi stikala okolja
    await nastaviKajPotrebuje(true, token, dir);
    assert.equal(await jeOkoljeVklopljeno(dir), false);
  });
});

describe("F6 doctor: porocilo v ukazni vrstici", () => {
  it("neobvezni deli so oznaceni in ne dajo izhoda 1; obvezni ga dajo", () => {
    const n = porociloOkolja(["xephyr", "rsdo", "lokalni", "safeerctl"]);
    assert.equal(n.izhod, 0);
    assert.deepEqual(n.vrstice, [sl2.okoObveznoVse, ...(["okoXephyr", "okoRsdo", "okoLokalni", "okoSafeerctl"] as const).map((k) => `- (neobvezno) ${sl2[k]}`)]);
    for (const id of ["wayland", "xvfb", "xdotool", "atspi"] as const) {
      const o = porociloOkolja([id, "lokalni"], true);
      assert.equal(o.izhod, 1, id);
      assert.deepEqual(o.vrstice, [`${en2.okoNaslov}:`, `- ${en2[NAPIS_OKOLJA[id]]}`, `- (optional) ${en2.okoLokalni}`]);
    }
    assert.deepEqual(porociloOkolja([]), { vrstice: [sl2.okoVse], izhod: 0 });
    assert.deepEqual(porociloOkolja(null), { vrstice: [sl2.okoWindows], izhod: 0 });
  });
});

describe("F6 doctor: besedila sl in en", () => {
  it("vsak del ima vrstico v obeh jezikih; Xvfb in Xephyr z istim navodilom kot vklop zaslona (NAMESTI)", () => {
    for (const id of RED_OKOLJA) {
      const k = NAPIS_OKOLJA[id];
      assert.ok(sl2[k] && en2[k] && sl2[k] !== en2[k], id);
    }
    assert.ok(sl2.okoXvfb.startsWith(NAMESTI.ozadje.replace(/\.$/, "")));
    assert.ok(sl2.okoXephyr.startsWith(NAMESTI.ogled.replace(/\.$/, "")));
    for (const k of ["okoNaslov", "okoVse", "okoWindows", "okoStikalo", "okoStikaloOpis"] as const) assert.ok(sl2[k] && en2[k] && sl2[k] !== en2[k], k);
  });
});
