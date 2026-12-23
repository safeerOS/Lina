/**
 * Iskanje datoteke po imenu in kopiranje (lastnik 22. 12. 2026: »poišče datoteko in jo shrani v namizje … da ti naredi«).
 * - Iskanje gre po dovoljenih in povedanih mapah; po celi domači mapi samo za ime, ki ga je lastnik v celoti povedal. Skrivnosti, skrite in
 *   prepovedane poti ter podatki Line niso nikoli ponujeni: vsak zadetek presodi ista preverba poti kot branje.
 * - Kopija nikoli ne prepiše: zasedeno ime dobi številko, izvirnik ostane. Zapis je isti kot pri premiku med diski (premiki.server.ts): začasno
 *   ime, preverjena zgostitev, končno ime šele na koncu.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream, type BigIntStats } from "node:fs";
import { lstat, mkdir, opendir, statfs } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { kanonicno } from "./delovna-mapa.server.ts";
import { ciljKopije, enakaBeseda, imeJePovedano, mejeNaloge, najdenePoNarocilu, razrezi, stevilka, zNajdenimi } from "./dovoljenje-iz-narocila.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import type { IzidOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { NAJVEC_PAROV, kopiraj as kopirajDatoteko } from "./premiki.server.ts";
import { presodiSPotmi, vrataDejanja } from "./vrata-dejanj.server.ts";
import { besediloPresoje } from "./zaveza.ts";

type Preverba = { pot: string } | { napaka: string };
/** Preverba poti orodij (orkestrator-orodja.server.ts): branje in zapis imata vsak svojo. */
export type SmeDatotek = { beri: (pot: string) => Promise<Preverba>; pisi: (pot: string, ustvariMape: boolean) => Promise<Preverba> };
export type OdvDatotek = {
  signal?: AbortSignal;
  /** Preizkus: meje iskanja, prost prostor, poseg pred kopijo in tik pred končnim imenom. */
  najvecVnosov?: number;
  rokMs?: number;
  prosto?: (mapa: string) => Promise<number>;
  pred?: (iz: string) => Promise<void>;
  poKopiji?: (zacasna: string) => Promise<void>;
};

const NAJVEC_ZADETKOV = 50;
const NAJVEC_PODOBNIH = 10;
const NAJVEC_VNOSOV = 200_000;
const ROK_ISKANJA_MS = 20_000;
const NAJVEC_GLOBINA = 12;
const REZERVA_DISKA = 100 * 1024 * 1024;
/** Mape programov, ne lastnikovih dokumentov. */
const TUJE_MAPE = new Set(["node_modules", "__pycache__", "site-packages", "snap"]);
/** Znaki, ki jih lastnik v imenu ne vidi (isti kot pri premiku). */
const NEVIDNO = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]|(?! )\p{Zs}/u;
const napaka = (n: string): { ok: false; napaka: string } => ({ ok: false, napaka: n });
const velikost = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
const datum = (ms: number): string => { const d = new Date(ms); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; };

/** »racun*.pdf« → besede imena in končnica. */
function iskanoIme(ime: string): { besede: string[]; koncnica: string | null } | null {
  const k = /\.([a-z][a-z0-9]{0,7}|7z|3gp)$/i.exec(ime.trim());
  const besede = razrezi(k ? ime.trim().slice(0, k.index) : ime);
  return k || besede.join("").length > 1 ? { besede, koncnica: k?.[1]!.toLowerCase() ?? null } : null;
}

type Zadetek = { pot: string; mapa: boolean; ocena: number; st: { size: number; mtimeMs: number } };

export async function poisci(root: string, a: Record<string, unknown>, beri: SmeDatotek["beri"], odv: OdvDatotek = {}): Promise<IzidOrodja> {
  const iskano = iskanoIme(String(a.ime ?? ""));
  if (!iskano) return napaka("Podaj ime ali vsaj del imena datoteke (npr. racun, racun.pdf, *.docx).");
  const m = await mejeNaloge(root, "mape");
  if (m.razlog) return napaka(m.razlog);
  const dom = kanonicno(homedir());
  let koreni = [...m.dovoljene];
  // zunaj dovoljenih map samo ime, ki ga je lastnik povedal; končnica ali dodana beseda ne pokažeta drugih imen
  const lastnikovo = await imeJePovedano(String(a.ime));
  const poDomaci = a.mapa === undefined && lastnikovo;
  if (a.mapa !== undefined) {
    const p = await beri(String(a.mapa));
    if ("napaka" in p) return napaka(p.napaka);
    koreni = [p.pot];
  } else if (poDomaci) koreni.push(dom);
  if (!koreni.length) return napaka("Nimam mape, v kateri bi lahko iskala: lastnik naj pove mapo ali jo doda v zavihku Računalnik (dovoljene mape).");

  /** 3 = točno ime, 2 = vse besede, 1 = vse besede v drugi obliki, 0..1 = delež pri podobnem imenu, 0 = nič. */
  const oceni = (ime: string, mapa: boolean): number => {
    const pika = mapa ? -1 : ime.lastIndexOf(".");
    const [osnova, koncnica] = pika > 0 ? [ime.slice(0, pika), ime.slice(pika + 1).toLowerCase()] : [ime, ""];
    const deli = razrezi(osnova);
    const celo = deli.join(" ");
    if (mapa) return iskano.koncnica === null && celo === iskano.besede.join(" ") ? 3 : 0;
    const ujema = (b: string): number => (deli.includes(b) ? 2 : b.length > 2 && (celo.includes(b) || deli.some((d) => enakaBeseda(d, b))) ? 1 : 0);
    const ocene = iskano.besede.map(ujema);
    if (ocene.every(Boolean) && (iskano.koncnica ?? koncnica) === koncnica) return celo === iskano.besede.join(" ") ? 3 : Math.min(2, ...ocene);
    const skupne = iskano.besede.filter((b, i) => ocene[i] && b.length > 3);
    return skupne.length / (iskano.besede.length + 1);
  };

  const zadetki: Zadetek[] = [];
  const videne = new Set<string>();
  const konec = Date.now() + (odv.rokMs ?? ROK_ISKANJA_MS);
  let [vnosov, nevidnih, popolno] = [0, 0, true];
  const vrsta = koreni.map((pot) => ({ pot, globina: 0 }));
  iskanje: for (const { pot, globina } of vrsta) { // vrsta med zanko raste: najprej bližnje mape
    if (videne.has(pot) || znotrajPoti(m.podatki, pot, true) || m.prepovedane.some((x) => znotrajPoti(x, pot, true))) continue;
    videne.add(pot);
    try {
      for await (const v of await opendir(pot, { bufferSize: 256 })) {
        if (odv.signal?.aborted) return napaka("Iskanje je bilo prekinjeno.");
        if (++vnosov > (odv.najvecVnosov ?? NAJVEC_VNOSOV) || Date.now() > konec) {
          popolno = false;
          break iskanje;
        }
        if (v.name.startsWith(".") || !(v.isFile() || v.isDirectory())) continue;
        const cela = path.join(pot, v.name);
        const ocena = oceni(v.name, v.isDirectory());
        if (ocena && NEVIDNO.test(v.name)) nevidnih++;
        else if (ocena) {
          const st = await lstat(cela).catch(() => null);
          if (st) zadetki.push({ pot: cela, mapa: v.isDirectory(), ocena, st });
        }
        if (v.isDirectory() && !TUJE_MAPE.has(v.name)) {
          if (globina < NAJVEC_GLOBINA) vrsta.push({ pot: cela, globina: globina + 1 });
          else popolno = false;
        }
      }
    } catch {
      // mapa brez pravice branja ali medtem odstranjena
    }
  }
  if (odv.signal?.aborted) return napaka("Iskanje je bilo prekinjeno.");

  zadetki.sort((x, y) => y.ocena - x.ocena || y.st.mtimeMs - x.st.mtimeMs);
  const tocni = zadetki.filter((z) => z.ocena >= 1);
  const izbrani = tocni.length ? tocni.slice(0, NAJVEC_ZADETKOV) : zadetki.slice(0, NAJVEC_PODOBNIH);
  const najdene = await zNajdenimi(izbrani.map((z) => z.pot), async () => {
    const sme = await Promise.all(izbrani.map(async (z) => { const p = await beri(z.pot); return "pot" in p && p.pot === z.pot; }));
    return izbrani.filter((_, i) => sme[i]);
  });
  const vrstice = najdene.map((z) => `- ${z.pot} (${z.mapa ? "mapa" : `${velikost(z.st.size)}, ${datum(z.st.mtimeMs)}`})`);
  const kje = poDomaci ? `${dom} (skrite in prepovedane mape izpuščene)` : koreni.join(", ");
  const opombe = [
    ...(tocni.length > NAJVEC_ZADETKOV ? [`Navedenih je prvih ${NAJVEC_ZADETKOV} od ${tocni.length}: zoži iskanje z daljšim imenom ali mapo.`] : []),
    ...(nevidnih ? [`Datotek z nevidnimi znaki v imenu, ki jih ne ponujam: ${nevidnih}.`] : []),
    ...(a.mapa !== undefined || lastnikovo ? [] : ["Iskala sem samo v dovoljenih mapah: po celi domači mapi iščem samo z besedami, ki jih je lastnik povedal v naročilu (brez dodanih besed ali letnic)."]),
    ...(popolno ? [] : ["POZOR: iskanje sem ustavila ob meji in nisem pregledala vsega; to povej lastniku ali išči v ožji mapi (mapa)."]),
  ];
  const glava = tocni.length && najdene.length ? `Najdeno (${najdene.length}), iskala sem v ${kje}:`
    : `Datoteke s tem imenom nisem našla. Iskala sem v ${kje}.${najdene.length ? "\nPodobna imena (preveri, preden jih uporabiš):" : ""}`;
  return { ok: true, rezultat: [glava, ...vrstice, ...opombe].join("\n"), ...(lastnikovo ? { najdene: await najdenePoNarocilu(String(a.ime), najdene.map((z) => z.pot)) } : {}) };
}

type Kopija = { iz: string; v: string; st: BigIntStats };
const st = (p: string) => lstat(p, { bigint: true }).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw e; });
const zgostitev = async (p: string): Promise<string> => { const h = createHash("sha256"); for await (const kos of createReadStream(p)) h.update(kos as Buffer); return h.digest("hex"); };

/** Preveri cel seznam brez spremembe diska. */
async function preveriKopije(root: string, a: Record<string, unknown>, sme: SmeDatotek): Promise<{ napaka: string } | { kopije: Kopija[] }> {
  const { viri, mapa } = a;
  if (!Array.isArray(viri) || !viri.length || viri.some((x) => typeof x !== "string") || typeof mapa !== "string") return { napaka: "Podaj viri (cele poti datotek) in mapo cilja." };
  if (viri.length > NAJVEC_PAROV) return { napaka: `Naenkrat kopiram največ ${NAJVEC_PAROV} datotek.` };
  const ime = a.ime === undefined ? null : String(a.ime);
  if (ime !== null && (viri.length > 1 || !ime.trim() || ime !== ime.trim() || ime.startsWith(".") || /[\\/]/.test(ime) || NEVIDNO.test(ime) || Buffer.byteLength(ime) > 240)) return { napaka: "Ime je samo ime ene nove datoteke, brez mape in nevidnih znakov." };
  const cilj = path.normalize(mapa).replace(/(?<=.)[\\/]+$/, "");
  const kopije: Kopija[] = [];
  for (const vir of viri as string[]) {
    const p = await sme.beri(vir);
    if ("napaka" in p) return { napaka: `${vir}: ${p.napaka}` };
    if (kopije.some((x) => x.iz === p.pot)) return { napaka: `${vir}: datoteka je v seznamu dvakrat.` };
    if (NEVIDNO.test(p.pot)) return { napaka: `${vir}: ime vsebuje nevidne znake.` };
    if (/(?:^|[\\/])zunanja-koda[\\/]/.test(p.pot)) return { napaka: "Zunanje kode ne kopiram iz njene mape." };
    const s = await st(p.pot);
    if (!s?.isFile()) return { napaka: `${vir} ni navadna datoteka; map ne kopiram, podaj datoteke iz nje.` };
    const v = ciljKopije(p.pot, cilj, ime);
    const c = await sme.pisi(v, a.ustvariMape === true);
    if ("napaka" in c) return { napaka: `${v}: ${c.napaka}` };
    // lastnik potrdi zapisano pot, zato mora biti enaka razrešeni
    if (c.pot !== v) return { napaka: `Pot ${v} vodi prek povezave; prava pot je ${c.pot}.` };
    const nad = await st(cilj);
    if (nad && !nad.isDirectory()) return { napaka: `${cilj} ni mapa.` };
    const z = await presodiSPotmi(root, "kopiraj_datoteke", "", { pisePoti: [v] });
    if (z.odlocitev !== "dovoli") return { napaka: besediloPresoje(z) };
    kopije.push({ iz: p.pot, v, st: s });
  }
  return { kopije };
}

/** Prosto ime cilja ali datoteka, ki ima tam že isto vsebino (kopije v isto mapo to ne zadeva: izvirnik ni kopija). */
async function prostoIme(k: Kopija): Promise<{ v: string } | { ze: string }> {
  for (let n = 1; n < 1000; n++) {
    const p = stevilka(k.v, n);
    const s = await st(p);
    if (!s) return { v: p };
    if (p !== k.iz && s.isFile() && s.size === k.st.size && (await zgostitev(p)) === (await zgostitev(k.iz))) return { ze: p };
  }
  throw Object.assign(new Error(), { besedilo: `Za ${k.v} ni prostega imena.` });
}

const zakaj = (e: unknown, iz: string): string => {
  const x = e as { besedilo?: string; razlog?: string; message?: string; code?: string };
  return x.besedilo ?? (x.razlog === "spremenjen" ? `Datoteka ${iz} se je medtem spremenila.` : x.razlog ? x.message! : x.code === "ENOSPC" ? "Na disku ni dovolj prostora." : `Kopiranje ni uspelo (${x.code ?? "napaka"}).`);
};

/** Kopira po vrsti in se ob prvi napaki ustavi; izid pove, kaj je kopirano in kaj ne. */
export async function kopiraj(root: string, a: Record<string, unknown>, sme: SmeDatotek, k: { nalogaId: string; signal?: AbortSignal }, odv: OdvDatotek = {}): Promise<IzidOrodja> {
  const pred = await preveriKopije(root, a, sme);
  if ("napaka" in pred) return napaka(pred.napaka);
  const cilj = path.dirname(pred.kopije[0]!.v);
  let obstaja = cilj;
  while (!(await st(obstaja))) obstaja = path.dirname(obstaja);
  const prosto = await (odv.prosto ?? (async (mapa) => { const f = await statfs(mapa); return f.bavail * f.bsize; }))(obstaja);
  if (prosto < Number(pred.kopije.reduce((n, x) => n + x.st.size, 0n)) + REZERVA_DISKA) return napaka("Na disku cilja ni dovolj prostora. Nič ni kopirano.");
  const { zabeleziUrejanje } = await import("./razvojni-tok.server.ts");
  const hex = randomBytes(8).toString("hex");
  const [narejene, ze]: [Array<{ iz: string; v: string }>, string[]] = [[], []];
  let vzrok = "";
  for (const [i, x] of pred.kopije.entries()) {
    try {
      if (k.signal?.aborted) throw Object.assign(new Error(), { besedilo: "Naloga je bila prekinjena." });
      const vrata = await vrataDejanja(root, "orkestrator", "kopiraj_datoteke", "", { pisePoti: [x.v] });
      if (vrata.odlocitev !== "dovoli") throw Object.assign(new Error(), { besedilo: vrata.besedilo });
      if (a.ustvariMape === true) await mkdir(cilj, { recursive: true, mode: 0o755 });
      if (kanonicno(cilj) !== cilj) throw Object.assign(new Error(), { besedilo: `Mapa cilja ${cilj} je medtem postala povezava.` });
      await odv.pred?.(x.iz);
      const vir = await odpriBrezPovezave(x.iz, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
      try {
        for (let poskus = 1; ; poskus++) {
          const p = await prostoIme(x);
          if ("ze" in p) {
            ze.push(p.ze);
            break;
          }
          await zabeleziUrejanje(root, p.v, k.nalogaId);
          try {
            await kopirajDatoteko(vir, x.iz, p.v, path.join(cilj, `.lina-kopija-${hex}-${i}`), x.st, { poKopiji: odv.poKopiji }, k.signal);
            narejene.push({ iz: x.iz, v: p.v });
            break;
          } catch (e) {
            // ime je medtem zasedel nekdo drug: njegova datoteka ostane, kopija dobi naslednje
            if ((e as NodeJS.ErrnoException).code !== "EEXIST" || poskus > 5) throw e;
          }
        }
      } finally {
        await vir.close();
      }
    } catch (e) {
      vzrok = `Ni kopirano: ${zakaj(e, x.iz)} Brez kopije: ${pred.kopije.slice(i).map((y) => y.iz).join(", ")}`;
      break;
    }
  }
  const rezultat = [
    ...(narejene.length ? [`Kopirano (${narejene.length}), izvirniki ostanejo:`, ...narejene.map((x) => `- ${x.iz} → ${x.v}`)] : []),
    ...(ze.length ? [`Enaka datoteka je že tam: ${ze.join(", ")}`] : []),
    ...(vzrok ? [vzrok] : []),
  ].join("\n");
  return vzrok ? napaka(rezultat) : { ok: true, rezultat, ustvarjene: narejene.map((x) => x.v) };
}

export function orodjaDatotek(root: string, sme: SmeDatotek): OrodjeOrkestratorja[] {
  const pot = { type: "string", maxLength: 512 } as const;
  return [
    {
      razred: "branje",
      zasebniIzid: true,
      rokMs: 60_000,
      definicija: {
        ime: "poisci_datoteko",
        opis: "Poišči datoteko ali mapo po imenu (find file, kje je, najdi dokument, račun, sliko). ime = besede imena iz lastnikovega naročila, lahko s končnico: racun.pdf, *.docx. Brez mape išče po dovoljenih mapah, ob naročilu z imenom pa po celi domači mapi. Izid so cele poti od najbolj podobne in najnovejše; z njimi kliči preberi_dokument, kopiraj_datoteke ali premakni_datoteke. Če je zadetkov več in naročilo ne pove, katerega, vprašaj lastnika.",
        parametri: { type: "object", properties: { ime: { type: "string", maxLength: 120 }, mapa: pot }, required: ["ime"] },
      },
      izvedi: (a, k) => poisci(root, a, sme.beri, { signal: k.signal }),
    },
    {
      razred: "pisanje",
      potrditev: true,
      zavrnitevZa: async (a) => { const r = await preveriKopije(root, a, sme); return "napaka" in r ? r.napaka : null; },
      rokMs: 10 * 60_000,
      definicija: {
        ime: "kopiraj_datoteke",
        opis: "Kopiraj ali shrani datoteke v drugo mapo (copy, save to desktop, shrani na namizje, na ključ USB). viri = cele poti (največ 100), mapa = cela pot mape cilja, ime = novo ime, samo pri eni datoteki. Izvirniki ostanejo, obstoječe datoteke ne prepiše: kopija dobi ime s številko. Mape cilja še ni: ustvariMape: true. Lastniku povej celo pot kopije iz izida.",
        parametri: {
          type: "object",
          properties: { viri: { type: "array", maxItems: NAJVEC_PAROV, items: pot }, mapa: pot, ime: { type: "string", maxLength: 240 }, ustvariMape: { type: "boolean" } },
          required: ["viri", "mapa"],
        },
      },
      izvedi: (a, k) => kopiraj(root, a, sme, { nalogaId: k.nalogaId, signal: k.signal }),
    },
  ];
}
