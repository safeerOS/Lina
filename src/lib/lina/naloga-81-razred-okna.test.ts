/**
 * Naloga 81 (iz POROCILA-68 §6): xdotool 3.20160805 (Mint 22) nima ukaza getwindowclassname, zato je posnetek racunalnika zasebno okno
 * prepoznal samo po naslovu. Razred okna se bere z xprop WM_CLASS (kot upravljanje-zaslona.server.ts); brez razreda ni posnetka.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zajemRacunalnika, type IzvajalecZaslona } from "./zaslon-naprave.server.ts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("lazna-slika")]);
const mape: string[] = [];
after(async () => {
  for (const m of mape) await rm(m, { recursive: true, force: true });
});

/** xdotool kot na Mint 22 (neznan ukaz getwindowclassname pade), xprop vrne WM_CLASS; naslov okna je nedolzen. */
function lazno(razred: string | null, o: { xprop?: boolean } = {}) {
  const klici: string[][] = [];
  const roki: (number | undefined)[] = [];
  const izvedi: IzvajalecZaslona = async (program, args, opc) => {
    klici.push([program, ...args]);
    const out = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    if (program === "/lazno/xdotool") {
      if (args[0] === "getactivewindow") return out("4242\n");
      if (args[0] === "getwindowname") return out("Dobrodošli\n");
      throw new Error(`xdotool: Unknown command: ${args[0]}`);
    }
    if (program === "/lazno/xprop") {
      assert.deepEqual(args, ["-id", "4242", "WM_CLASS"]);
      roki.push(opc?.timeout);
      return out(razred === null ? "WM_CLASS:  not found.\n" : `WM_CLASS(STRING) = "${razred.toLowerCase()}", "${razred}"\n`);
    }
    if (program === "/lazno/import") {
      await writeFile(args[args.length - 1]!, PNG);
      return out("");
    }
    throw new Error(`neznan program ${program}`);
  };
  const najdi = (ime: string) => (ime === "xdotool" || ime === "import" || (ime === "xprop" && o.xprop !== false) ? `/lazno/${ime}` : null);
  return { klici, roki, odv: { izvedi, najdi, okolje: { DISPLAY: ":0", PATH: "/lazno" }, windows: false, opisi: async () => "Okno urejevalnika.", zdaj: () => 1_700_000_000_000 } };
}

async function mapa() {
  const m = await mkdtemp(path.join(tmpdir(), "lina-n81-okno-"));
  mape.push(m);
  return m;
}

describe("naloga 81: razred okna v ospredju prek xprop (xdotool brez getwindowclassname)", () => {
  it("zasebno okno po razredu (Signal) z nedolznim naslovom se NE posname", async () => {
    const m = await mapa();
    const l = lazno("Signal");
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("napaka" in izid, JSON.stringify(izid));
    assert.match(izid.napaka, /zavrnjen/);
    assert.equal(l.klici.filter((k) => k[0] === "/lazno/import").length, 0, "posnetka ne sme biti");
    // slepi pregled 81 #9: xprop z lastnim rokom (kot upravljanje-zaslona.server.ts)
    assert.ok(l.roki.length > 0 && l.roki.every((r) => r === 5000), JSON.stringify(l.roki));
  });

  it("kontrola: nezasebno okno (Gedit) se posname, razred pride v ime okna", async () => {
    const m = await mapa();
    const l = lazno("Gedit");
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("okno" in izid, JSON.stringify(izid));
    assert.match(izid.okno, /^gedit - Dobrodošli$|^Gedit - Dobrodošli$/);
    assert.equal(l.klici.filter((k) => k[0] === "/lazno/import").length, 1);
  });

  it("razreda ni mogoce prebrati (ni xprop, xdotool ga ne zna): ni posnetka", async () => {
    const m = await mapa();
    const l = lazno("Gedit", { xprop: false });
    const izid = await zajemRacunalnika(m, l.odv)(path.join(m, "zaslon"), new AbortController().signal);
    assert.ok("napaka" in izid, JSON.stringify(izid));
    // slepi pregled 81 #9: sporocilo pove pravi vzrok (xprop), ne Waylanda
    assert.match(izid.napaka, /xprop/);
    assert.equal(l.klici.filter((k) => k[0] === "/lazno/import").length, 0, "brez razreda ni posnetka");
  });
});
