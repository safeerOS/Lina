/**
 * Naloga 97d/6 (zunanji pregled): poti, ki na Windows niso preverjene (samodejni zagon, Lina-Kernel, Grok v ozadju), vmesnik na
 * Windows oznaci. Vzorec: polje s streznika (kot naVoljo) + besedilo v vseh jezikih datoteke. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nastaviSamodejniZagon, stanjeSamodejnegaZagona } from "./samodejni-zagon.server.ts";
import { besedila } from "./besedila.ts";
import { jeWindows } from "./platforma.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-97d-win-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const koren = path.resolve(import.meta.dirname, "..", "..", "..");
const beri = (p: string) => readFileSync(path.join(koren, p), "utf8");
/** 97e #7: primerjava izvorne kode brez presledkov in novih vrstic (preoblikovanje kode ne podre preizkusa). */
const brez = (x: string) => x.replace(/\s+/g, "");
const vsebuje = (p: string, odlomek: string, sporocilo: string) => assert.ok(brez(beri(p)).includes(brez(odlomek)), `${p}: ${sporocilo}`);

async function nova() {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  const dom = path.join(dir, "dom");
  mkdirSync(dom);
  const token = await setupOwner("geslo-test-1234", dir);
  return { dir, token, env: { HOME: dom, ELECTRON_RUN_AS_NODE: "1" } as NodeJS.ProcessEnv };
}

describe("naloga 97d/6: Windows v vmesniku", () => {
  it("samodejni zagon: na Windows stanje nosi windows=true (vmesnik pove »ni preverjeno« namesto besedila za Linux); na Linuxu ne", async () => {
    const { dir, token, env } = await nova();
    const o = { env, izvedljiva: "/opt/Lina/lina-lupina" };
    const win = await stanjeSamodejnegaZagona(token, dir, { ...o, platforma: "win32" });
    assert.equal(win.windows, true);
    assert.equal(win.naVoljo, false);
    assert.equal((await nastaviSamodejniZagon(false, token, dir, { ...o, platforma: "win32" })).windows, true, "tudi odgovor na preklop");
    const lin = await stanjeSamodejnegaZagona(token, dir, { ...o, platforma: "linux" });
    assert.equal(lin.windows, false);
    assert.equal(lin.naVoljo, true);
    // vmesnik izbere besedilo po polju windows
    assert.match(beri("src/components/lina2/mediji.tsx"), /t2\(stanje\.windows \? "zagonWindowsNepreverjeno" : "zagonNiNaVoljo"\)/);
    const b2 = beri("src/components/lina2/besedila.ts");
    assert.equal(b2.match(/^\s*zagonWindowsNepreverjeno: "[^"]*ni preverjeno[^"]*",$/gm)?.length, 1, "sl");
    assert.equal(b2.match(/^\s*zagonWindowsNepreverjeno: "[^"]*not verified[^"]*",$/gm)?.length, 1, "en");
  });

  it("Lina-Kernel: stanje agentov nosi kernelNepreverjeno iz platforma.server (ne process.platform), vmesnik ga pokaze", () => {
    // vrednost s streznika: jeWindows po platformi (Windows da, Linux ne)
    assert.equal(jeWindows("win32"), true);
    assert.equal(jeWindows("linux"), false);
    vsebuje("src/lib/lina/functions.ts", `kernelNepreverjeno: (await import("./platforma.server.ts")).jeWindows(),`, "polje s streznika iz platforma.server");
    // vmesnik: vrednost s streznika v stanje, opozorilo samo, ce je true
    // izbirna koncna vejica: oblikovalnik jo doda, ko klic razdeli v vec vrstic
    assert.match(brez(beri("src/components/nacrt-stikalo.tsx")), /setKernelNepreverjeno\(s\.kernelNepreverjeno,?\)/, "stanje iz odgovora streznika");
    assert.match(brez(beri("src/components/nacrt-stikalo.tsx")), /\{kernelNepreverjeno\?<p[^>]*>\{t\("kernelWindowsNepreverjeno"\)\}<\/p>:null\}/);
    for (const jezik of Object.keys(besedila) as (keyof typeof besedila)[]) {
      assert.ok((besedila[jezik] as Record<string, string>).kernelWindowsNepreverjeno, `besedilo v jeziku ${jezik}`);
    }
  });

  it("Grok v ozadju: na Windows stanje brez-peskovnika, besedilo to pove z besedo Windows (sl in en)", () => {
    const racunalnik = beri("src/components/lina2/racunalnik.tsx");
    assert.match(racunalnik, /if \(a\.stanje === "brez-peskovnika"\) return t\("agBrezPeskovnika"\);/);
    for (const jezik of Object.keys(besedila) as (keyof typeof besedila)[]) {
      assert.match((besedila[jezik] as Record<string, string>).agBrezPeskovnika ?? "", /Windows/, jezik);
    }
  });
});
