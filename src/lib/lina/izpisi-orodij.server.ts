/**
 * Dolgi izpisi orodij ostanejo lokalno (zamisel context-mode, github.com/mksglu/context-mode @abf0e862, ELv2 - koda ni prevzeta).
 * Model dobi zacetek in KONEC izpisa (napaka je navadno na koncu) ter oznako; ostalo poisce z isci_v_izpisu (samo branje, samo
 * izpisi svoje naloge). Cel izpis je na disku z zakritimi znanimi skrivnostmi, 0600, v mapi naloge; izbris naloge ga odstrani.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { IME_KONTEKSTA, izbrisiKontekstNaloge } from "./kontekst.server.ts";
import { NAJVEC_ZNAKOV_IZIDA_ORODJA, type OrodjeOrkestratorja } from "./orkestrator.ts";

export const NAJVEC_IZPISOV_NALOGE = 20;
const ZACETEK = 4000;
const KONEC = 3000;
const NAJVEC_ZADETKOV = 60;
const NAJVEC_VRSTIC_RAZPONA = 200;
/** Shranjeni izpis najvec 5 MB (zacetek in konec); vecji se ne bere cel ob vsakem iskanju. */
export const NAJVEC_BAJTOV_IZPISA = 5_000_000;
/** Izid iskanja ostane pod mejo izida orodja (sicer bi ga orkestrator spet skrajsal in shranil kot nov izpis). */
const NAJVEC_IZIDA_ISKANJA = 7000;
/** Vrstica je lahko cel odstavek dokumenta: iskanje pokaze toliko znakov pred zadetkom in dvakrat toliko za njim, izpusceno oznaci. */
const OKNO_ZADETKA = 500;
const JE_NALOGA = /^o-[a-f0-9]{16}$/;
const JE_KLIC = /^[A-Za-z0-9_-]{1,64}$/;

const mapaNaloge = (root: string, naloga: string) => path.join(root, "orkestrator", "izpisi", naloga);

function skrajsaj(s: string, opomba: string): string {
  // rez na meji vrstice (ce je v blizini), da model ne dobi pol besede
  const k = s.lastIndexOf("\n", ZACETEK), z = s.indexOf("\n", s.length - KONEC);
  const konecGlave = k > ZACETEK / 2 ? k : ZACETEK, zacetekRepa = z !== -1 && z < s.length - KONEC / 2 ? z + 1 : s.length - KONEC;
  const izpusceno = s.slice(konecGlave, zacetekRepa).split("\n").length - 1;
  return `${s.slice(0, konecGlave)}\n[... ${izpusceno} vrstic izpuščenih${opomba}]\n${s.slice(zacetekRepa)}`;
}

/** Kratek izid vrne nespremenjen; dolgega shrani (ce je prostor) in vrne zacetek, konec in oznako za iskanje. */
export async function shraniIzpis(root: string, naloga: string, klic: string, besedilo: string): Promise<string> {
  if (besedilo.length <= NAJVEC_ZNAKOV_IZIDA_ORODJA) return besedilo;
  const pol = NAJVEC_BAJTOV_IZPISA / 2;
  const omejeno = besedilo.length > NAJVEC_BAJTOV_IZPISA ? `${besedilo.slice(0, pol)}\n[... sredina izpusčena, izpis je bil prevelik]\n${besedilo.slice(-pol)}` : besedilo;
  const cisto = zakrijZnaneSkrivnosti(omejeno);
  if (!JE_NALOGA.test(naloga) || !JE_KLIC.test(klic)) return skrajsaj(cisto, "");
  const mapa = mapaNaloge(root, naloga);
  try {
    await mkdir(mapa, { recursive: true, mode: 0o700 });
    // cel izid vsakega koraka je tudi v kontekst.sqlite, zato model tudi po zadnji datoteki ve, kje je izpusceno
    if ((await readdir(mapa)).length >= NAJVEC_IZPISOV_NALOGE) return skrajsaj(cisto, `; cel izpis vrne ${IME_KONTEKSTA} id="${klic}"`);
    // wx: isti id klica se ne prepise (model bi iskal v napacnem izpisu)
    await writeFile(path.join(mapa, `${klic}.txt`), cisto, { mode: 0o600, flag: "wx" });
  } catch {
    return skrajsaj(cisto, "");
  }
  return skrajsaj(cisto, `; cel izpis poisci z isci_v_izpisu izpis="${klic}" (iskanje ali od/do)`);
}

async function isciSurovo(root: string, naloga: string, a: { izpis?: unknown; iskanje?: unknown; od?: unknown; do?: unknown }): Promise<{ ok: true; besedilo: string } | { ok: false; napaka: string }> {
  const izpis = String(a.izpis ?? "");
  if (!JE_NALOGA.test(naloga) || !JE_KLIC.test(izpis)) return { ok: false, napaka: "Neveljaven izpis." };
  const vsebina = await readFile(path.join(mapaNaloge(root, naloga), `${izpis}.txt`), "utf8").catch(() => null);
  if (vsebina === null) return { ok: false, napaka: `Izpisa ${izpis} v tej nalogi ni.` };
  const vrstice = vsebina.split("\n");
  const isci = typeof a.iskanje === "string" ? a.iskanje.trim().toLowerCase() : "";
  if (isci) {
    const zadetki: string[] = [];
    for (let i = 0; i < vrstice.length && zadetki.length < NAJVEC_ZADETKOV; i++) {
      const v = vrstice[i]!, mesto = v.toLowerCase().indexOf(isci);
      if (mesto < 0) continue;
      const od = Math.max(0, mesto - OKNO_ZADETKA), do_ = mesto + 2 * OKNO_ZADETKA;
      zadetki.push(`${i + 1}: ${od ? "…" : ""}${v.slice(od, do_)}${do_ < v.length ? "…" : ""}`);
    }
    return { ok: true, besedilo: zadetki.length ? zadetki.join("\n") : `Ni zadetkov (${vrstice.length} vrstic).` };
  }
  const od = Math.max(1, Math.floor(Number(a.od) || 1));
  const do_ = Math.min(vrstice.length, od + NAJVEC_VRSTIC_RAZPONA - 1, Math.floor(Number(a.do) || od + 49));
  if (od > vrstice.length) return { ok: false, napaka: `Izpis ima ${vrstice.length} vrstic.` };
  return { ok: true, besedilo: vrstice.slice(od - 1, do_).map((v, i) => `${od + i}: ${v}`).join("\n") };
}

export async function isciVIzpisu(root: string, naloga: string, a: { izpis?: unknown; iskanje?: unknown; od?: unknown; do?: unknown }): Promise<{ ok: true; besedilo: string } | { ok: false; napaka: string }> {
  const r = await isciSurovo(root, naloga, a);
  if (!r.ok || r.besedilo.length <= NAJVEC_IZIDA_ISKANJA) return r;
  const rez = r.besedilo.lastIndexOf("\n", NAJVEC_IZIDA_ISKANJA);
  return { ok: true, besedilo: `${r.besedilo.slice(0, rez > 0 ? rez : NAJVEC_IZIDA_ISKANJA)}\n[... več zadetkov ali vrstic: zoži iskanje ali razpon od/do]` };
}

/** Z nalogo gredo njeni izpisi in njeni zapisi v kontekst.sqlite (napaka enega ne ustavi drugega). */
export async function izbrisiIzpiseNaloge(root: string, naloga: string): Promise<void> {
  try {
    if (JE_NALOGA.test(naloga)) await rm(mapaNaloge(root, naloga), { recursive: true, force: true });
  } finally {
    await izbrisiKontekstNaloge(root, naloga);
  }
}

export function orodjeIzpisov(root: string): OrodjeOrkestratorja {
  return {
    razred: "branje",
    samoBere: true,
    definicija: {
      ime: "isci_v_izpisu",
      opis: "Poisci v celem dolgem izpisu orodja te naloge (izid, ki je bil skrajsan, ima oznako izpis=\"...\"). Daj iskanje (besedilo) ali od/do (stevilki vrstic).",
      parametri: {
        type: "object",
        properties: { izpis: { type: "string", maxLength: 64 }, iskanje: { type: "string", maxLength: 200 }, od: { type: "integer", minimum: 1 }, do: { type: "integer", minimum: 1 } },
        required: ["izpis"],
      },
    },
    izvedi: async (a, k) => {
      const r = await isciVIzpisu(root, k.nalogaId, a);
      return r.ok ? { ok: true, rezultat: r.besedilo } : r;
    },
  };
}
