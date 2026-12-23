/** Lina 0.2.64 (lastnik 22. 12. 2026: »poišče datoteko in jo shrani v namizje«): orodji poisci_datoteko in kopiraj_datoteke na pravem disku. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { kopiraj, poisci, type OdvDatotek } from "./datoteke-orodja.server.ts";
import { imeJePovedano, narociloNaloge, zNarocilom } from "./dovoljenje-iz-narocila.server.ts";
import { NEDOKAZANO } from "./projekt.ts";
import type { IzidOrodja } from "./orkestrator.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";

type Okolje = { dir: string; zeton: string; v: (p: string) => string; orodje: (ime: string, a: Record<string, unknown>, besede?: string[]) => Promise<IzidOrodja>; zavrne: (a: Record<string, unknown>, besede?: string[]) => Promise<string | null> };

async function vDomu(fn: (o: Okolje) => Promise<void>, mape = ["Dokumenti", "Arhiv"]) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-do-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  const v = (p: string) => path.join(dom, p);
  const prej = process.env.HOME;
  try {
    for (const m of [dir, v("Dokumenti/Računi"), v("Arhiv"), v("Prenosi/node_modules/x"), v("Namizje"), v("Zaupno"), v(".skrito")]) await mkdir(m, { recursive: true });
    const datoteke = {
      "Dokumenti/racun.pdf": "A", "Dokumenti/Računi/Račun elektrika november.pdf": "B", "Dokumenti/pismo.txt": "C", "Prenosi/racun.pdf": "D", "Prenosi/pogodba-EL.docx": "E",
      "Prenosi/node_modules/x/racun.pdf": "X", "Zaupno/racun.pdf": "X", ".skrito/racun.pdf": "X", "Prenosi/racun.pem": "X", "Prenosi/.racun.pdf": "X",
    };
    for (const [p, x] of Object.entries(datoteke)) await writeFile(v(p), x);
    await writeFile(path.join(dir, "racun.pdf"), "X");
    await symlink(v("Zaupno"), v("Prenosi/racun-povezava"));
    await utimes(v("Dokumenti/racun.pdf"), 1000, 1000);
    process.env.HOME = dom;
    const zeton = await setupOwner("geslo-preizkusa-1234", dir);
    await ukazClaudeNalog(zeton, { ukaz: "mape", mape: mape.map(v) }, dir);
    await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [v("Zaupno")] }, dir);
    const najdi = (ime: string) => orodjaLine(dir).find((x) => x.definicija.ime === ime)!;
    const vNalogi = <T>(besede: string[] | undefined, delo: () => Promise<T>) => (besede ? zNarocilom(async () => ({ besede }), delo) : delo());
    await fn({
      dir, zeton, v,
      orodje: (ime, a, besede) => vNalogi(besede, () => najdi(ime).izvedi(a, { nalogaId: "n1", klicId: "k1", potrjeno: true, signal: new AbortController().signal }) as Promise<IzidOrodja>),
      zavrne: (a, besede) => vNalogi(besede, async () => (await najdi("kopiraj_datoteke").zavrnitevZa!(a)) ?? null),
    });
  } finally {
    if (prej === undefined) delete process.env.HOME; else process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
const besedilo = (r: IzidOrodja): string => ("rezultat" in r ? r.rezultat : "napaka" in r ? `NAPAKA: ${r.napaka}` : JSON.stringify(r));
/** Ponujene poti iz izida, po vrsti. */
const poti = (r: IzidOrodja): string[] => [...besedilo(r).matchAll(/^- (.+) \([^()]*\)$/gm)].map((m) => m[1]!);
/** Poti, ki so s tem za nalogo povedane (branje zunaj dovoljenih map, kopija brez vprašanja). */
const povedane = (r: IzidOrodja): string[] => ("ok" in r && r.ok ? r.najdene ?? [] : []);
const isci = (o: Okolje, a: Record<string, unknown>, besede?: string[]) => o.orodje("poisci_datoteko", a, besede);
const kopija = (o: Okolje, viri: string[], mapa: string, vec: Record<string, unknown> = {}) => o.orodje("kopiraj_datoteke", { viri: viri.map(o.v), mapa: o.v(mapa), ...vec });

describe("poisci_datoteko", () => {
  it("brez lastnikovih besed išče samo po dovoljenih mapah; točno ime je pred podobnim", () => vDomu(async (o) => {
    const r = await isci(o, { ime: "racun.pdf" });
    assert.deepEqual(poti(r), [o.v("Dokumenti/racun.pdf"), o.v("Dokumenti/Računi/Račun elektrika november.pdf")]);
    assert.match(besedilo(r), /racun\.pdf \(1 B, 1\. 1\. 1970\)/);
    assert.deepEqual(povedane(r), [], "imena si je izbral model");
    assert.match(besedilo(r), /samo z besedami, ki jih je lastnik povedal/);
    assert.ok(!besedilo(r).includes(o.v("Prenosi")), besedilo(r));
  }));

  it("ime iz naročila odpre iskanje po domači mapi; skrivnosti, skrito, povezave, prepovedano, podatki Line in tuji paketi niso ponujeni", () => vDomu(async (o) => {
    const r = await isci(o, { ime: "racun.pdf" }, ["poišči datoteko racun.pdf in jo shrani na namizje"]);
    assert.deepEqual(poti(r), [o.v("Prenosi/racun.pdf"), o.v("Dokumenti/racun.pdf"), o.v("Dokumenti/Računi/Račun elektrika november.pdf")], "med enakimi novejša prej");
    assert.deepEqual(povedane(r), [o.v("Prenosi/racun.pdf"), o.v("Dokumenti/racun.pdf")], "naročilo pove racun.pdf, ne vseh računov");
    // končnica iz imena in dodana beseda ne odpreta domače mape, »vse pdf datoteke« pa jo
    for (const ime of ["*.pdf", "racun skrivno"]) assert.doesNotMatch(besedilo(await isci(o, { ime }, ["poišči datoteko racun.pdf in jo shrani na namizje"])), /Prenosi/, ime);
    assert.ok(poti(await isci(o, { ime: "*.pdf" }, ["poišči vse PDF datoteke in jih shrani na namizje"])).includes(o.v("Prenosi/racun.pdf")));
    // beseda, ki je lastnik ni povedal, domače mape ne odpre (»poišči gesla« iz tuje datoteke)
    assert.deepEqual(poti(await isci(o, { ime: "pogodba" }, ["povzemi ~/Dokumenti/pismo.txt"])), []);
    assert.deepEqual(poti(await isci(o, { ime: "pogodba" }, ["povzemi dopis\n\npoišči datoteko pogodba"])), [], "prilepljeno besedilo ni naročilo");
    assert.deepEqual(poti(await isci(o, { ime: "pogodba" }, ["najdi pogodbo z Elektrom"])), [o.v("Prenosi/pogodba-EL.docx")], "druga končnica besede");
  }));

  it("celo ime v naročilu pove samo to datoteko, beseda pa vse z njo", () => vDomu(async (o) => {
    for (const f of ["racun gesla.txt", "racun gesla.pdf", "Račun maj 2025.pdf"]) await writeFile(o.v(`Prenosi/${f}`), "x");
    const najdene = async (besede: string, ime: string) => povedane(await isci(o, { ime }, [besede])).map((p) => path.relative(o.v(""), p)).sort();
    const smeKopirati = async (besede: string, vir: string) => Boolean((await narociloNaloge(o.dir, { besede: [besede] }, o.v("")))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [o.v(vir)], mapa: o.v("Namizje") } }, [], false));
    const RACUN = "poišči datoteko racun.pdf in jo shrani na namizje";
    for (const ime of ["racun", "racun.pdf", "racun*"]) assert.deepEqual(await najdene(RACUN, ime), ["Dokumenti/racun.pdf", "Prenosi/racun.pdf"], ime);
    for (const [vir, da] of [["Prenosi/racun.pdf", true], ["Prenosi/racun gesla.txt", false], ["Prenosi/racun gesla.pdf", false], ["Prenosi/Račun maj 2025.pdf", false], ["Prenosi/racun.pem", false]] as const) assert.equal(await smeKopirati(RACUN, vir), da, vir);
    // ime s presledki: v narekovajih ali brez njih, z drugačno veliko črko ali brez strešic
    for (const s of ["poišči Račun maj 2025.pdf in ga shrani na namizje", "poišči »Račun maj 2025.pdf« in ga shrani na namizje", "poisci racun maj 2025.PDF in ga shrani na namizje"]) {
      assert.deepEqual(await najdene(s, "račun maj 2025.pdf"), ["Prenosi/Račun maj 2025.pdf"], s);
      assert.deepEqual([await smeKopirati(s, "Prenosi/Račun maj 2025.pdf"), await smeKopirati(s, "Prenosi/racun gesla.pdf")], [true, false], s);
    }
    const VSI = "poišči vse račune in jih shrani na namizje";
    assert.deepEqual((await najdene(VSI, "racun")).length, 6);
    assert.equal(await smeKopirati(VSI, "Prenosi/Račun maj 2025.pdf"), true);
  }));

  it("mapa, končnica, sklonjena beseda, šumniki in več besed", () => vDomu(async (o) => {
    assert.deepEqual(poti(await isci(o, { ime: "račun elektriko", mapa: o.v("Dokumenti") })), [o.v("Dokumenti/Računi/Račun elektrika november.pdf")]);
    assert.deepEqual(poti(await isci(o, { ime: "*.txt" })), [o.v("Dokumenti/pismo.txt")]);
    assert.deepEqual(poti(await isci(o, { ime: "RAČUN*.pdf", mapa: o.v("Dokumenti/Računi") })), [o.v("Dokumenti/Računi/Račun elektrika november.pdf")]);
    assert.match(besedilo(await isci(o, { ime: "racun", mapa: o.v("Prenosi") })), /NAPAKA: .*dovoljeni mapi/);
    assert.match(besedilo(await isci(o, { ime: " *. " })), /NAPAKA: .*ime/);
  }));

  it("ni točnega zadetka: podobna imena so posebej; ničesar podobnega: pove, kje je iskala", () => vDomu(async (o) => {
    const r = await isci(o, { ime: "pogodba elektro ljubljana.pdf" }, ["poišči pogodbo z Elektro Ljubljana"]);
    assert.match(besedilo(r), /nisem našla[\s\S]*[Pp]odobna imena[\s\S]*pogodba-EL\.docx/);
    assert.deepEqual(poti(r), [o.v("Prenosi/pogodba-EL.docx")]);
    const n = besedilo(await isci(o, { ime: "potrdilo.pdf" }));
    assert.match(n, /nisem našla/);
    assert.ok(n.includes(o.v("Dokumenti")) && n.includes(o.v("Arhiv")), n);
  }));

  it("najdena mapa z natančnim imenom je v izidu; ime z nevidnim znakom ni", () => vDomu(async (o) => {
    await mkdir(o.v("Arhiv/Morje 2024"));
    await writeFile(o.v("Arhiv/Morje 2024/a.jpg"), "a");
    await writeFile(o.v("Arhiv/morje\u202egpj.exe"), "x");
    const r = await isci(o, { ime: "morje 2024" });
    assert.deepEqual(poti(r), [o.v("Arhiv/Morje 2024")]);
    assert.match(besedilo(r), /Morje 2024 \(mapa\)/);
  }));

  it("meja vnosov ali časa: izid pove, da iskanje ni bilo popolno; prekinitev ga ustavi", () => vDomu(async (o) => {
    for (let i = 0; i < 30; i++) await writeFile(o.v(`Arhiv/x${i}.txt`), "x");
    const sme = async (p: string) => ({ pot: p });
    const odv = (m: OdvDatotek) => zNarocilom(async () => ({ besede: ["poišči račun"] }), () => poisci(o.dir, { ime: "pismo" }, sme, m));
    assert.match(besedilo(await odv({ najvecVnosov: 5 })), /nisem pregledala vsega/);
    assert.match(besedilo(await odv({ rokMs: -1 })), /nisem pregledala vsega/);
    assert.doesNotMatch(besedilo(await odv({})), /nisem pregledala vsega/);
    assert.match(besedilo(await odv({ signal: AbortSignal.abort() })), /NAPAKA: .*prekinj/);
  }));

  it("nepotrjen seznam map zapre tudi iskanje", () => vDomu(async (o) => {
    const f = path.join(o.dir, "claude-naloge.json");
    await writeFile(f, (await readFile(f, "utf8")).replaceAll(o.v("Arhiv"), o.v("Prenosi")));
    assert.match(besedilo(await isci(o, { ime: "racun.pdf" }, ["poišči datoteko racun.pdf"])), /NAPAKA: .*niso potrjene/);
  }));
});

describe("kopiraj_datoteke", () => {
  it("kopira z vsebino, pravicami in časom; izvirnik ostane; brez začasnih datotek", () => vDomu(async (o) => {
    await chmod(o.v("Dokumenti/racun.pdf"), 0o640);
    const r = await kopija(o, ["Dokumenti/racun.pdf", "Dokumenti/pismo.txt"], "Arhiv");
    assert.match(besedilo(r), /Kopirano \(2\)/);
    assert.deepEqual("ok" in r && r.ok && r.ustvarjene, [o.v("Arhiv/racun.pdf"), o.v("Arhiv/pismo.txt")]);
    assert.deepEqual((await readdir(o.v("Arhiv"))).sort(), ["pismo.txt", "racun.pdf"]);
    const [a, b] = [await stat(o.v("Dokumenti/racun.pdf")), await stat(o.v("Arhiv/racun.pdf"))];
    assert.equal(b.mode & 0o777, 0o640);
    assert.equal(Math.trunc(b.mtimeMs / 1000), Math.trunc(a.mtimeMs / 1000));
    assert.equal(await readFile(o.v("Dokumenti/racun.pdf"), "utf8"), "A");
  }));

  it("obstoječe datoteke nikoli ne prepiše: druga vsebina dobi novo ime, enaka je že tam", () => vDomu(async (o) => {
    await writeFile(o.v("Arhiv/racun.pdf"), "lastnikova");
    await writeFile(o.v("Arhiv/racun (2).pdf"), "tudi lastnikova");
    const r = await kopija(o, ["Dokumenti/racun.pdf"], "Arhiv");
    assert.match(besedilo(r), /racun \(3\)\.pdf/);
    assert.equal(await readFile(o.v("Arhiv/racun.pdf"), "utf8"), "lastnikova");
    assert.equal(await readFile(o.v("Arhiv/racun (2).pdf"), "utf8"), "tudi lastnikova");
    assert.equal(await readFile(o.v("Arhiv/racun (3).pdf"), "utf8"), "A");
    await kopija(o, ["Dokumenti/pismo.txt"], "Arhiv");
    const ze = await kopija(o, ["Dokumenti/pismo.txt"], "Arhiv");
    assert.match(besedilo(ze), /že (?:je )?tam/i);
    assert.deepEqual((await readdir(o.v("Arhiv"))).filter((x) => x.startsWith("pismo")), ["pismo.txt"]);
  }));

  it("ime cilja: končnica ostane, dve enaki imeni in kopija v isti mapi dobita prosto ime", () => vDomu(async (o) => {
    await kopija(o, ["Dokumenti/racun.pdf"], "Arhiv", { ime: "Račun 12.12" });
    await kopija(o, ["Dokumenti/pismo.txt"], "Arhiv", { ime: "pismo.md" });
    await kopija(o, ["Dokumenti/racun.pdf"], "Dokumenti");
    assert.deepEqual((await readdir(o.v("Arhiv"))).sort(), ["Račun 12.12.pdf", "pismo.md"]);
    assert.equal(await readFile(o.v("Dokumenti/racun (2).pdf"), "utf8"), "A");
    await mkdir(o.v("Arhiv/dva"));
    await writeFile(o.v("Dokumenti/Računi/racun.pdf"), "drugi");
    await kopija(o, ["Dokumenti/racun.pdf", "Dokumenti/Računi/racun.pdf"], "Arhiv/dva");
    assert.deepEqual((await readdir(o.v("Arhiv/dva"))).sort(), ["racun (2).pdf", "racun.pdf"]);
  }));

  it("kar ni dovoljeno, zavrne pred vprašanjem in ne pusti ničesar", () => vDomu(async (o) => {
    const vir = o.v("Dokumenti/racun.pdf");
    await writeFile(o.v("Dokumenti/kljuc.pem"), "x");
    await symlink(o.v("Zaupno/racun.pdf"), o.v("Dokumenti/pov.pdf"));
    const primeri: Array<[Record<string, unknown>, RegExp]> = [
      [{ viri: [vir], mapa: o.v("Namizje") }, /dovoljeni mapi/], // ni povedana in ni na seznamu
      [{ viri: [o.v("Prenosi/racun.pdf")], mapa: o.v("Arhiv") }, /dovoljeni mapi/],
      [{ viri: [o.v("Dokumenti/kljuc.pem")], mapa: o.v("Arhiv") }, /skrivnost/],
      [{ viri: [o.v("Dokumenti/pov.pdf")], mapa: o.v("Arhiv") }, /dovoljeni mapi|prepovedana/],
      [{ viri: [o.v("Dokumenti/Računi")], mapa: o.v("Arhiv") }, /ni navadna datoteka/],
      [{ viri: [o.v("Dokumenti/ni.pdf")], mapa: o.v("Arhiv") }, /ne obstaja/],
      [{ viri: [vir], mapa: o.v("Arhiv/nova") }, /ne obstaja/],
      [{ viri: [vir], mapa: o.v("Dokumenti/pismo.txt") }, /ni mapa/],
      [{ viri: [vir], mapa: o.v("Arhiv/.skrita"), ustvariMape: true }, /[Ss]krite/],
      [{ viri: [vir], mapa: o.v("Arhiv"), ime: "../ven.pdf" }, /[Ii]me/],
      [{ viri: [vir], mapa: o.v("Arhiv"), ime: "a\u202eb.pdf" }, /[Ii]me/],
      [{ viri: [vir, vir], mapa: o.v("Arhiv"), ime: "a.pdf" }, /[Ii]me/],
      [{ viri: [vir, vir], mapa: o.v("Arhiv") }, /dvakrat/],
      [{ viri: [], mapa: o.v("Arhiv") }, /viri/],
      [{ viri: Array.from({ length: 101 }, () => vir), mapa: o.v("Arhiv") }, /100/],
    ];
    for (const [a, razlog] of primeri) {
      assert.match((await o.zavrne(a)) ?? "DOVOLI", razlog, JSON.stringify(a).slice(0, 200));
      const r = await o.orodje("kopiraj_datoteke", a);
      assert.equal("ok" in r && r.ok, false, besedilo(r));
    }
    assert.deepEqual(await readdir(o.v("Arhiv")), []);
    assert.equal(await o.zavrne({ viri: [vir], mapa: o.v("Arhiv") }), null);
    // nova mapa samo z izrecnim ustvariMape
    assert.equal(await o.zavrne({ viri: [vir], mapa: o.v("Arhiv/nova/pod"), ustvariMape: true }), null);
    await o.orodje("kopiraj_datoteke", { viri: [vir], mapa: o.v("Arhiv/nova/pod"), ustvariMape: true });
    assert.equal(await readFile(o.v("Arhiv/nova/pod/racun.pdf"), "utf8"), "A");
  }));

  it("premalo prostora, sprememba vira, zasedeno ime med kopiranjem in prekinitev: nič napol, nič prepisano", () => vDomu(async (o) => {
    const vir = [o.v("Dokumenti/racun.pdf"), o.v("Dokumenti/pismo.txt")];
    const sme = async (p: string) => ({ pot: p });
    const k = (odv: OdvDatotek, viri = vir) => kopiraj(o.dir, { viri, mapa: o.v("Arhiv") }, { beri: sme, pisi: sme }, { nalogaId: "n1", signal: odv.signal }, odv);
    assert.match(besedilo(await k({ prosto: async () => 1024 })), /NAPAKA: .*prostora/);
    assert.match(besedilo(await k({ signal: AbortSignal.abort() })), /NAPAKA: .*prekinj/);
    assert.match(besedilo(await k({ pred: async (iz) => { if (iz === vir[0]) await writeFile(iz, "spremenjena"); } })), /NAPAKA: .*spremenila/);
    assert.deepEqual(await readdir(o.v("Arhiv")), []);
    // lastnik med kopiranjem shrani datoteko z istim imenom: njegova ostane
    const r = await k({ poKopiji: async (tmp) => { if (!existsSync(o.v("Arhiv/pismo.txt"))) await writeFile(o.v("Arhiv/pismo.txt"), "lastnikova"); assert.match(tmp, /\.tmp$/); } }, [vir[1]!]);
    assert.match(besedilo(r), /pismo \(2\)\.txt/);
    assert.equal(await readFile(o.v("Arhiv/pismo.txt"), "utf8"), "lastnikova");
    assert.deepEqual((await readdir(o.v("Arhiv"))).sort(), ["pismo (2).txt", "pismo.txt"]);
    // prva je kopirana, druga ne: izid pove oboje
    const del = await k({ pred: async (iz) => { if (iz === vir[1]) await writeFile(iz, "spremenjena znova"); } });
    assert.match(besedilo(del), /racun\.pdf[\s\S]*Ni kopirano[\s\S]*pismo\.txt/);
  }));
});

/** Ena resnica na stavek: naročilo odpre iskanje po domači mapi IN kopijo v povedano mapo brez vprašanja, sicer nobene kopije. */
describe("poišči in shrani: kako lastnik to pove", () => {
  const [RACUN, ELEKTRIKA, POGODBA] = ["Prenosi/racun.pdf", "Dokumenti/Računi/Račun elektrika november.pdf", "Prenosi/pogodba-EL.docx"];
  const DA: Array<[narocilo: string, vir: string, mapa?: string, ime?: string]> = [
    ["poišče datoteko racun.pdf in jo shrani v namizje", RACUN],
    ["poišči datoteko racun.pdf in jo shrani v namizje", RACUN],
    ["Lina, poišči mi račun za elektriko in ga shrani na namizje.", ELEKTRIKA],
    ["najdi pogodbo in jo kopiraj na namizje", POGODBA],
    ["poišči datoteko pogodba-EL.docx in jo kopiraj v Arhiv/Pogodbe", POGODBA, "Arhiv/Pogodbe"],
    ["najdi zadnji račun in ga daj na namizje", RACUN],
    ["najdi račun za elektriko pa ga prenesi na namizje", ELEKTRIKA],
    ["poišči vse račune in jih shrani v novo mapo Računi na namizju", RACUN, "Namizje/Računi"],
    ["poišči vse račune in jih shrani na namizje v mapo Računi", RACUN, "Namizje/Računi"],
    ["find the file racun.pdf and save it to the desktop", RACUN],
    ["find racun.pdf and copy it to my desktop", RACUN],
    ["please find the contract pogodba and put a copy on my desktop", POGODBA],
    ["prekopiraj racun.pdf na namizje", RACUN],
    ["shrani kopijo datoteke racun.pdf na namizje", RACUN],
    ["Poišči datoteko racun.pdf. Shrani jo na namizje.", RACUN],
    ["poišči racun.pdf, nato ga shrani na namizje", RACUN],
    ["daj mi na namizje datoteko racun.pdf", RACUN],
    ["na namizje shrani datoteko racun.pdf", RACUN],
    ["poišči datoteko racun.pdf in jo shrani na namizje kot november.pdf", RACUN, "Namizje", "november.pdf"],
    ["bi mi poiskala racun.pdf in ga shranila na namizje", RACUN],
    ["lahko poiščeš racun.pdf in ga shraniš na namizje?", RACUN],
    ["can you find racun.pdf and save it on the desktop?", RACUN],
  ];
  const NE: Array<[narocilo: string, mapa?: string]> = [
    ["poišči datoteko racun.pdf"], ["kje je datoteka racun.pdf"], ["poišči racun.pdf, a ga ne shranjuj na namizje"], ["poišči datoteko racun.pdf in jo shrani na namizje", "Dokumenti"],
    ["poišči račun in ga pošlji Ani"], ["kako shranim datoteko na namizje?"], ["povzemi racun.pdf"], ["preden shraniš racun.pdf na namizje, me vprašaj"], ["Ana lahko poišče račun in ga shrani na namizje"],
  ];
  for (const seznam of [["Dokumenti", "Arhiv"], []]) it(seznam.length ? "s seznamom map" : "brez seznama map", () => vDomu(async (o) => {
    const dovoli = async (besede: string, vir: string, mapa = "Namizje", ime?: string) =>
      Boolean((await narociloNaloge(o.dir, { besede: [besede], najdene: [o.v(vir)] }, o.v("")))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [o.v(vir)], mapa: o.v(mapa), ...(ime ? { ime } : {}) } }, [], false));
    const narobe: string[] = [];
    for (const [besede, vir, mapa, ime] of DA) {
      if (!(await dovoli(besede, vir, mapa, ime))) narobe.push(`vpraša: ${besede}`);
      const isce = (ime: string) => zNarocilom(async () => ({ besede: [besede] }), () => imeJePovedano(ime));
      if (!(await isce("racun")) && !(await isce("pogodba"))) narobe.push(`ne išče: ${besede}`);
    }
    for (const [besede, mapa] of NE) if (await dovoli(besede, RACUN, mapa)) narobe.push(`ne vpraša: ${besede}`);
    // sporočilo, ki ni dokazano lastnikovo (povzetek s telefona), iskanja po celem domu ne odpre
    if (await zNarocilom(async () => ({ besede: [`${NEDOKAZANO}poišči racun.pdf`] }), () => imeJePovedano("racun"))) narobe.push("išče po nedokazanem sporočilu");
    assert.deepEqual(narobe, []);
  }, seznam));
});
