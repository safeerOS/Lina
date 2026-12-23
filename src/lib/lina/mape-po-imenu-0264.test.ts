/**
 * Lastnik 22. 12. 2026: »poišči datoteko in jo shrani na namizje«. Namizje, prenosi in dokumenti imajo na vsakem računalniku drugo ime (Desktop, Prejemi,
 * Documents); pravo pove ~/.config/user-dirs.dirs ali disk. Resnica je zapisana ob vsakem stavku.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { izberiDelovnoMapo, povedaneMape, zNarekovaji } from "./delovna-mapa.server.ts";

const koren = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-imena-map-")));
after(() => rmSync(koren, { recursive: true, force: true }));
const dom = (ime: string, mape: readonly string[], xdg?: string): string => {
  const d = path.join(koren, ime);
  for (const m of mape) mkdirSync(path.join(d, m), { recursive: true });
  if (xdg !== undefined) {
    mkdirSync(path.join(d, ".config"), { recursive: true });
    writeFileSync(path.join(d, ".config/user-dirs.dirs"), xdg);
  }
  return d;
};
const SL = dom("sl", ["Namizje", "Prejemi", "Dokumenti", "Slike", "Glasba", "Video", "Delo"], '# opomba\nXDG_DESKTOP_DIR="$HOME/Namizje"\nXDG_DOWNLOAD_DIR="$HOME/Prejemi"\nXDG_DOCUMENTS_DIR="$HOME/Dokumenti"\nXDG_VIDEOS_DIR="$HOME/Video"\n');
const EN = dom("en", ["Desktop", "Downloads", "Documents", "Pictures", "Music", "Videos"]);
/** Prenosi so prestavljeni, namizje je izklopljeno (kaže na dom), dokumenti pa zunaj doma. */
const PO_SVOJE = dom("svoje", ["Mape/Dol", "Downloads"], 'XDG_DESKTOP_DIR="$HOME/"\nXDG_DOWNLOAD_DIR="$HOME/Mape/Dol"\nXDG_DOCUMENTS_DIR="/etc"\n');

/** Izklopljena mapa (kaže na dom), zapisana mapa, ki je ni več, in dve enakovredni imeni. */
const NA_DOM = dom("na-dom", ["Prenosi"], 'XDG_DOWNLOAD_DIR="$HOME/."\n'), NI_VEC = dom("ni-vec", ["Prenosi"], 'XDG_DOWNLOAD_DIR="$HOME/Stara"\n'), DVE = dom("dve", ["Prenosi", "Downloads"]);

/** Povedana mapa: pot od doma, »!« = izvzeta, »?ime« = Lina vpraša, prazno = nobena. */
const beri = (d: string, stavek: string): string =>
  povedaneMape(stavek, [], d, []).map((k) => (k.izvzeta ? "!" : "") + (k.pot ? path.relative(d, k.pot) : path.isAbsolute(k.ime) ? path.relative(d, k.ime) : `?${k.ime}`)).join(" ");

const TABELA: Array<[dom: string, stavek: string, mapa: string]> = [
  [SL, "poišči račun in ga shrani na namizje", "Namizje"],
  [SL, "shrani na moje namizje", "Namizje"],
  [SL, "daj mi na namizje datoteko racun.pdf", "Namizje"],
  [SL, "shrani na namizje racun.pdf", "Namizje"],
  [SL, "poišči račun in ga shrani na desktop", "Namizje"],
  [SL, "find the invoice and save it to my desktop", "Namizje"],
  [SL, "find the invoice and save it to the desktop", "Namizje"],
  [SL, "put the invoice on my desktop", "Namizje"],
  [SL, "copy it onto the Desktop", "Namizje"],
  [SL, "v prenosih poišči račun", "Prejemi"],
  [SL, "poišči račun v mojih prenosih", "Prejemi"],
  [SL, "poišči račun v Prejetem", "Prejemi"],
  [SL, "find the invoice in my downloads", "Prejemi"],
  [SL, "move the invoice from Downloads", "Prejemi"],
  [SL, "copy the invoice to my desktop", "Namizje"],
  [SL, "kopiraj račun na moje namizje", "Namizje"],
  [SL, "poišči pogodbo v mojih dokumentih", "Dokumenti"],
  [SL, "find the contract in my documents", "Dokumenti"],
  [SL, "poišči posnetek v videih", "Video"],
  [EN, "poišči račun in ga shrani na namizje", "Desktop"],
  [EN, "poišči račun v prenosih", "Downloads"],
  [EN, "poišči pogodbo v dokumentih", "Documents"],
  [EN, "preštej slike v mapi Slike", "Pictures"],
  [PO_SVOJE, "poišči račun v prenosih", "Mape/Dol"],
  [PO_SVOJE, "find it in Downloads", "Downloads"],
  [PO_SVOJE, "shrani na namizje", "?Namizje"],
  [PO_SVOJE, "poišči pogodbo v dokumentih", "?Dokumenti"],
  [NA_DOM, "find the invoice in my downloads", "Prenosi"],
  [NI_VEC, "find the invoice in my downloads", "Prenosi"],
  [DVE, "poišči račun v Prejetem", "?Prejeto"],
  // vir kopije zunaj seznama ni vprašanje (KOPIJA): datoteko poišče orodje
  [SL, "copy the invoice from Downloads", ""],
  // ni kraj
  [SL, "naredi desktop aplikacijo za račune", ""],
  [SL, "make a small desktop app", ""],
  [SL, "write a script that works on the desktop version", ""],
  [SL, "preizkusi stran na desktop računalniku", ""],
  [SL, "napiši dokument o prenosih podatkov", ""],
  [SL, "Lina prenosi podatke vsak dan", ""],
  // »ne« pred veznikom in novim ukazom ne izvzame mape za njim, naštevanje za »razen« pa ostane izvzeto
  [SL, "gumb ne dela in popravi ~/Delo/a.js", "Delo/a.js"],
  [SL, "stran se ne odpre, zato popravi ~/Delo/a.js", "Delo/a.js"],
  [SL, "preglej vse razen v Slikah in Dokumentih", "!Slike !Dokumenti"],
  [SL, "ne popravi ~/Delo/a.js", "!Delo/a.js"],
  [SL, "ne odpiraj in ne popravi ~/Delo/a.js", "!Delo/a.js"],
  [SL, "ne briši in ne spreminjaj ~/Delo/a.js", "!Delo/a.js"],
  // beseda izjeme za potjo ni konec njenega imena
  [SL, "fix everything in ~/Delo except ~/Delo/a.js", "Delo !Delo/a.js"],
  [SL, "fix the files in ~/Delo but not ~/Delo/a.js", "Delo !Delo/a.js"],
];

describe("mape, ki jih ima vsak računalnik, po katerem koli imenu", () => {
  for (const [d, stavek, mapa] of TABELA) it(`${path.basename(d)}: ${stavek}`, () => assert.equal(beri(d, stavek).split(" ").sort().join(" "), mapa.split(" ").sort().join(" ")));

  it("beseda za datoteko na disku ni del njenega imena, tudi če je datoteka sama med dovoljenimi; daljše ime na disku in mapa pa sta vprašanje", () => {
    const d = dom("datoteka", ["Dokumenti/Naloge"]), v = (p: string) => path.join(d, p);
    for (const f of ["cenik.csv", "pismo.txt", "pismo.txt staro"]) writeFileSync(v(`Dokumenti/${f}`), "x");
    for (const s of ["iz ~/Dokumenti/cenik.csv izračuna vsoto", "napiši program, ki iz ~/Dokumenti/cenik.csv izračuna vsoto", "v ~/Dokumenti/cenik.csv cena kruha ni prava, popravi jo"])
      assert.deepEqual(povedaneMape(s, [v("Dokumenti"), v("Dokumenti/cenik.csv")], d, []), [{ mapa: v("Dokumenti/cenik.csv"), ime: v("Dokumenti/cenik.csv") }], s);
    assert.equal(povedaneMape("iz ~/Dokumenti/pismo.txt staro izračuna", [v("Dokumenti"), v("Dokumenti/pismo.txt")], d, [])[0]!.vprasaj, "dvoumna");
    assert.equal(povedaneMape("iz ~/Dokumenti/Naloge izračuna vsoto", [v("Dokumenti"), v("Dokumenti/Naloge")], d, [])[0]!.vprasaj, "dvoumna");
  });

  it("druga omemba iste mape v drugem sklonu ni tipkarska napaka; »v Prejto« je", () => {
    const vse = ["Dokumenti", "Slike"].map((m) => path.join(SL, m));
    for (const s of ["premakni račun iz Dokumentov v Slike, v Dokumentih ga ne potrebujem več", "življenjepis iz mape Dokumenti prestavi v Slike. V Dokumentih ga ne potrebujem."])
      assert.deepEqual(povedaneMape(s, vse, SL).filter((p) => p.vprasaj), [], s);
    assert.equal(povedaneMape("poišči račun v Dokumetnih", vse, SL)[0]?.vprasaj, "dvoumna");
  });

  it("nejasna mapa, ki je na disku ena sama, dobi narekovaje; številka, lastno ime, dve mapi in nov program ostanejo vprašanje", () => {
    const d = dom("narekovaji", ["Dokumenti", "Slike", "Slike stare"]), v = (p: string) => path.join(d, p), vse = [v("Dokumenti"), v("Slike"), v("Slike stare")];
    const zN = (s: string, m = vse) => zNarekovaji(s, m, d);
    for (const [s, nov, mape] of [
      ["copy pismo.txt from ~/Dokumenti to ~/Slike asap", `copy pismo.txt from ~/Dokumenti to "${v("Slike")}" asap`, ["Slike"]],
      ["pismo v ~/Dokumenti šele pišem", `pismo v "${v("Dokumenti")}" šele pišem`, ["Dokumenti"]],
      ["ali bi iz mape Dokumenti v Slike prekopirala pismo", `ali bi iz mape "${v("Dokumenti")}" v "${v("Slike")}" prekopirala pismo`, ["Slike"]],
      ["everything in Dokumenti needs copying over to Slike, please", `everything in "${v("Dokumenti")}" needs copying over to "${v("Slike")}", please`, ["Dokumenti"]],
    ] as const) assert.deepEqual(zN(s), { cilj: nov, mape: mape.map(v) }, s);
    for (const s of ["kopiraj pismo v ~/Slike 2020", "kopiraj pismo v ~/Slike Ane", "kopiraj pismo v ~/Slike stare datoteke", "kopiraj pismo v ~/Slike", "kako si"]) assert.equal(zN(s), null, s);
    // kar Lina naredi z narekovaji, je natanko to, kar bi lastnik odgovoril na vprašanje
    assert.deepEqual(povedaneMape(zN("copy pismo.txt to ~/Slike asap")!.cilj, vse, d), [{ mapa: v("Slike"), ime: v("Slike") }]);
  });

  it("povedana mapa s seznama je delovna mapa tudi pod drugim imenom", () => {
    assert.equal(izberiDelovnoMapo("poišči račun v prenosih", [path.join(SL, "Prejemi"), path.join(SL, "Dokumenti")], SL), path.join(SL, "Prejemi"));
    assert.equal(izberiDelovnoMapo("find it in my documents", [path.join(SL, "Prejemi"), path.join(SL, "Dokumenti")], SL), path.join(SL, "Dokumenti"));
  });
});
