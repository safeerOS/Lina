/**
 * F5 hitri odlocevalni model (NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md, vrstica »Hiter odločevalni model«). razvrstiZahtevnost
 * izbere model za celo nalogo; tu se izbere model za EN korak zanke: preprost korak na zaslonu (model je pravkar prebral drevo
 * okna ali zaslona z ostevilcenimi elementi, naslednje dejanje je izbira elementa, pomik ali tipka) gre najhitrejsemu modelu.
 * Nacrtovanje (prvi korak, popravek lastnika) in preverjanje (po dejanju, po napaki) ostaneta na modelu naloge.
 * Potrditve in vrata so v orkestratorju pri izvedbi orodja in niso odvisne od modela, ki je klic predlagal.
 * Cista logika brez diska in omrezja. Komentarji brez sumnikov.
 */
import { ALIAS_LOKALNIH, oceniModel, vrstniRed, type Kandidat } from "./izbira-mozganov.ts";
import type { KlicModela } from "./orkestrator.server.ts";
import type { RezultatOrodij, SporociloOrodja } from "./providers.ts";

/** Bralna orodja, ki vrnejo vidne ostevilcene elemente (id iz drevesa) za naslednje dejanje. */
export const BRANJE_ZASLONA: ReadonlySet<string> = new Set([
  "drevo_okna_racunalnika", "najdi_v_oknu_racunalnika", "element_na_tocki_okna", "drevo_zaslona_naprave",
]);

/** Gemini/Vertex vezeta podpis razmisljanja (thoughtSignature) na model teka: klic orodja drugega modela v zgodovini da 400. */
const S_PODPISOM: ReadonlySet<string> = new Set(["gemini", "vertex"]);

/** Ali je naslednji korak preprost korak na zaslonu: zadnji obrat modela je samo bral zaslon in vsi izidi so uspeli. */
export function jePreprostKorakZaslona(sporocila: readonly SporociloOrodja[]): boolean {
  let i = sporocila.length - 1;
  const izidi: Extract<SporociloOrodja, { vloga: "orodje" }>[] = [];
  while (i >= 0 && sporocila[i]!.vloga === "orodje") izidi.push(sporocila[i--] as Extract<SporociloOrodja, { vloga: "orodje" }>);
  const asistent = sporocila[i];
  // brez izidov ali brez obrata modela pred njimi (prvi korak, popravek lastnika, odgovor na vprasanje) = nacrtovanje
  if (!izidi.length || asistent?.vloga !== "asistent" || !asistent.klici?.length) return false;
  if (izidi.length !== asistent.klici.length) return false;
  return izidi.every((o) => BRANJE_ZASLONA.has(o.ime) && !o.napaka && !o.odlozeno && !o.nenalozeno);
}

/**
 * Model za ta korak ali null (= model naloge). kandidati = ze filtriran nacrt naloge (dovoljeni, zasebno, z orodji).
 * Prednost ima lokalni model Line (custom), sicer najcenejsi; samo ce je drugacen in hitrejsi/cenejsi od modela naloge.
 */
export function hitriModelKoraka<K extends Kandidat>(sporocila: readonly SporociloOrodja[], kandidati: readonly K[], naloge: Kandidat): K | null {
  if (!jePreprostKorakZaslona(sporocila)) return null;
  // naloga na lastnikovem strezniku (custom, katerikoli alias) nikoli ne gre v oblak zaradi hitrosti, tudi brez pravila »zasebno«
  const dovoljeni = naloge.provider === "custom" ? kandidati.filter((k) => k.provider === "custom") : kandidati;
  const lokalni = dovoljeni.find((k) => k.provider === "custom" && k.model === ALIAS_LOKALNIH);
  const hitri = lokalni ?? vrstniRed("preprosto", dovoljeni)[0];
  if (!hitri || (hitri.provider === naloge.provider && hitri.model === naloge.model)) return null;
  // shortcut: mesanje ponudnikov z Gemini/Vertex izkljuceno (podpisi razmisljanja); ce bo providers.ts znal nadomestni podpis, odstrani
  if (S_PODPISOM.has(hitri.provider) || S_PODPISOM.has(naloge.provider)) return null;
  if (!lokalni && oceniModel(hitri.provider, hitri.model).cena >= oceniModel(naloge.provider, naloge.model).cena) return null;
  return hitri;
}

/**
 * Ovoj klica modela: preprost korak gre hitremu modelu; ce ne odgovori veljavno, korak naredi model naloge (slab klic gre v porabo
 * kot zavrzeno). izberi vrne null, ko je stikalo izklopljeno, ni pripetega modela naloge ali korak ni preprost.
 */
export function zHitrimKorakom<K extends Kandidat>(
  glavni: KlicModela,
  izberi: (sporocila: SporociloOrodja[]) => Promise<K | null>,
  klic: (m: K, ...ostalo: Parameters<KlicModela>) => Promise<RezultatOrodij>,
): KlicModela {
  return async (sporocila, orodja, moznosti) => {
    const m = await izberi(sporocila).catch(() => null);
    if (!m) return glavni(sporocila, orodja, moznosti);
    const r = await klic(m, sporocila, orodja, moznosti);
    if (r.ok && r.razlogKonca !== "neveljaven-klic") return r;
    // ustavljena naloga ali dosezena dnevna meja: drugega (placljivega) klica ni; zasebno-vprasaj in ostale napake gredo modelu naloge
    if (!r.ok && (moznosti.signal?.aborted || r.vzrok === "meja-porabe")) return r;
    const izid = await glavni(sporocila, orodja, moznosti);
    return r.ok ? { ...izid, zavrzeno: [...(izid.zavrzeno ?? []), r.usage] } : izid;
  };
}
