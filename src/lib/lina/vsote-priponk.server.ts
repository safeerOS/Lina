/**
 * Preglednica XLSX ali CSV, prilozena pogovoru: vsote stevilskih stolpcev izracuna koda (tabela-racun.ts), ne model.
 * Izid vsebuje imena stolpcev in vrstice iz tuje datoteke, zato gre do modela kot podatek (besediloDatotek), NAVODILO_VSOT pa zunaj podatka.
 * shortcut: samo vsote celih stolpcev in tabele do NAJVEC_VRSTIC; filter, skupina, povprecje in vecje tabele tecejo kot naloga z orodjem
 * izracunaj_tabelo (datoteka v dovoljeni mapi). Komentarji brez sumnikov.
 */
import { MEJE_LASTNIKA, surovIzvlecek } from "./dokument-izvlecek.server.ts";
import { izracunajTabelo } from "./tabela-racun.ts";

/** Izracun je sinhron: do te velikosti en stolpec ne ustavi streznika za opazen cas. */
const NAJVEC_VRSTIC = 3000;
const NAJVEC_STOLPCEV = 12;
const ROK_MS = 1500;
export const IME_VSOT = "Izračun Line";
export const NAVODILO_VSOT = "[»Izračun Line« zgoraj je izracunala koda, ne ti. Vsote povej samo od tam. Drugih izracunov (po skupini, s pogojem, povprecje, prevelika tabela) ne racunaj na pamet: povej lastniku, da jih natancno izracunas, ce pove pot do datoteke v dovoljeni mapi.]";
const BREZ_STEVIL = "V stolpcu ni nobenega stevila";
/** Vrstice izida, ki jih model v pogovoru ne potrebuje (glava je v besedilu priponke, list je v oznaki). */
const ODVEC = /^(?:Glava|List|Upostevane|Obseg|Zapis izida)/;

export async function vsotePriponk(tabele: ReadonlyArray<{ ime: string; bajti: Uint8Array }>): Promise<string> {
  const deli: string[] = [];
  // brezSkritih: skritih listov, stolpcev, vrstic in celic model ne dobi, zato jih tudi v vsoti ni
  const izvlecki = await Promise.all(tabele.map(({ ime, bajti }) => surovIzvlecek(ime, bajti, { ...MEJE_LASTNIKA, znakov: 2_000_000, brezSkritih: true }).catch(() => null)));
  for (const [t, { ime }] of tabele.entries()) {
    const iz = izvlecki[t];
    if (!iz?.vrstice) { deli.push(`»${ime}«: vsot koda ni mogla izracunati.`); continue; }
    const vrstice = iz.vrstice;
    if (vrstice.length > NAJVEC_VRSTIC) { deli.push(`»${ime}«: tabela je prevelika za izracun v pogovoru.`); continue; }
    const rok = performance.now() + ROK_MS / tabele.length;
    const zacetki = iz.zacetkiListov ?? [0];
    const vidne = iz.izpusceno?.includes("skrito") ? " (samo vidne celice)" : "";
    for (const [l, od] of zacetki.entries()) {
      if (iz.listi?.[l]?.skrit) continue;
      const list = vrstice.slice(od, zacetki[l + 1] ?? vrstice.length);
      const stolpcev = Math.max(0, ...list.map((v) => v.length));
      const kje = `»${ime}«${zacetki.length > 1 ? `, list ${iz.listi?.[l]?.ime ?? l + 1}` : ""}${vidne}`;
      for (let i = 0; i < stolpcev; i++) {
        if (i >= NAJVEC_STOLPCEV || performance.now() > rok) { deli.push(`${kje}: drugih stolpcev koda ni izracunala.`); break; }
        await new Promise((r) => setImmediate(r)); // izracun je sinhron: med stolpci dobi streznik besedo
        const r = izracunajTabelo({ ...iz, vrstice }, { racun: "sestej", stolpec: `#${i + 1}`, ...(zacetki.length > 1 ? { list: l + 1 } : {}) });
        const stolpec = list[0]?.[i]?.trim().slice(0, 80) || `stolpec ${i + 1}`;
        if (r.ok) deli.push(`${kje}, ${stolpec}: ${r.rezultat.split("\n").filter((v) => !ODVEC.test(v)).join(" ").slice(0, 900)}`);
        else if (r.napaka.startsWith("Nejasnih vrstic")) deli.push(`${kje}, ${stolpec}: vsota ni zanesljiva, dokler lastnik ne pove, ali so to podatki: ${r.napaka.split("\n").filter((v) => /^[A-Z] /.test(v)).join(" ").slice(0, 900)}`);
        // stolpec z besedilom ali datumi vsote nima; vsak drug razlog mora model povedati
        else if (!r.napaka.startsWith(BREZ_STEVIL)) deli.push(`${kje}, ${stolpec}: vsota ni zanesljiva: ${r.napaka.split("\n")[0]!.slice(0, 300)}`);
      }
    }
  }
  return deli.join("\n");
}
