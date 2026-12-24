/**
 * N2 (neodvisni pregled 0.2.64, 22. 12. 2026): katero branje sme razresiti korak orkestratorja, katerega izid ni znan. Prej ga je razresilo vsako
 * uspesno branje, tudi nepovezano, vmesno porocilo in potek roka vprasanja, zato se je naloga koncala kot opravljena brez preverbe.
 * Cista logika; kdaj je bilo branje zahtevano in ali je lastnik res odgovoril, presodi orkestrator.server.ts. Komentarji brez sumnikov.
 */
import path from "node:path";

/** Polja, ki povedo, zakaj ali kako, ne pa na kaj se dejanje nanasa. */
const OPISI = /^(?:namen|razlog|opis|komentar|posnetek|vrsta|dejanje|nacin|obseg|jezik|enota|najvec|od|do)$/i;
/** Orodja, ki nicesar novega ne preberejo, ceprav so v razredu »branje«. */
const NI_BRANJE = new Set(["porocaj_vmesno", "vprasaj_lastnika", "vprasaj_svetovalca", "poisci_orodja", "isci_v_izpisu", "poglej_v_kontekst", "zakljuci_nalogo"]); // poglej_v_kontekst bere Linine zapise (nepodpisana datoteka), ne sveta
/** Orodja za dovoljeno okno: katero koli branje okna pove, kaj se je po dejanju v njem zgodilo. */
const OKNO = /_(?:okna|oknu|zaslona)_racunalnika$|^element_na_tocki_okna$/;
const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const jePot = (s: string) => /^(?:\/|~\/)/.test(s);

/** Na kaj se klic nanasa: poti, prejemnik, naslov, id ... (normirano, najvec 20). */
export function ciljiKlica(argumenti: unknown): string[] {
  const izid = new Set<string>();
  const zberi = (v: unknown, kljuc: string, globina: number): void => {
    if (izid.size >= 20 || globina > 4 || OPISI.test(kljuc)) return;
    if (typeof v === "number" ? Math.abs(v) >= 10_000 : typeof v === "string" && !v.startsWith("-")) {
      const s = norm(String(v)).slice(0, 300);
      if (s.length >= 3) izid.add(jePot(s) && s.length > 1 ? s.replace(/\/+$/, "") : s);
    } else if (Array.isArray(v)) v.slice(kljuc === "ukaz" ? 1 : 0).forEach((x) => zberi(x, "", globina + 1)); // ime programa ni cilj
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) zberi(x, k, globina + 1);
  };
  zberi(argumenti, "", 0);
  return [...izid];
}

/** Ali uspesno branje `k` pove kaj o koraku z neznanim izidom (`cilji` iz ciljiKlica): ista pot ali njena mapa, isti cilj, isto okno ali izid, ki ga navede. */
export function branjePreveri(korak: { ime: string; cilji?: readonly string[] }, k: { ime: string; argumenti: unknown }, izid: string): boolean {
  if (NI_BRANJE.has(k.ime)) return false;
  if (OKNO.test(korak.ime) && OKNO.test(k.ime)) return true;
  const moji = ciljiKlica(k.argumenti), r = norm(izid), cilji = korak.cilji ?? [];
  const poti = cilji.filter(jePot), drugo = cilji.filter((c) => !jePot(c));
  if (poti.some((c) => r.includes(c) || moji.some((m) => jePot(m) && (m === c || path.posix.dirname(c) === m || m.startsWith(`${c}/`) || (c.startsWith(`${m}/`) && r.includes(path.posix.basename(c))))))) return true;
  if (drugo.some((c) => moji.some((m) => !jePot(m) && (m === c || (Math.min(m.length, c.length) >= 6 && (m.includes(c) || c.includes(m))))))) return true;
  // orodje brez argumentov (npr. poslana sporocila): izid navede dolg cilj ali vec njih; eno samo kratko ime je lahko nakljucje
  const navedeni = drugo.filter((c) => c.length >= 4 && r.includes(c));
  return navedeni.length > 1 || navedeni.some((c) => c.length >= 12);
}
