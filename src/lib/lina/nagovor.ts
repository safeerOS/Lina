/**
 * Nagovor lastnika v pogovoru z Lino (lastnik 9. 12. 2026: »Lina naj ob prvi namestitvi vprasa uporabnika, kako ga naj klice, in za
 * spol, si to zapomni in odgovarja primerno njegovemu spolu«). Ime in spol sta v pravilih (ime-kartica.tsx, Nastavitve).
 * Vikanje ostane knjizno (»ste bili«, tudi za zensko); spol velja za samostalnike, pridevnike in deleznike v ednini ter za tretjo osebo.
 * Ime gre v navodilo samo kot podatek v narekovajih (najvec 60 znakov, brez narekovajev in prelomov).
 */
import type { SpolLastnika } from "./types.ts";

const cisto = (s: string | undefined) => (s ?? "").replace(/[«»"\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function navodiloNagovora(ime: string | undefined, spol: SpolLastnika | "" | undefined, jezik: "sl" | "en" = "sl"): string {
  const i = cisto(ime);
  if (jezik === "en") {
    const zaIme = i ? ` Address the user as «${i}».` : "";
    const zaSpol = spol === "moski" ? " The user is a man (he/him)." : spol === "zenski" ? " The user is a woman (she/her)." : spol === "neopredeljeno" ? " The user has not stated a gender: refer to them in gender-neutral language." : "";
    return `${zaIme}${zaSpol}`;
  }
  const zaIme = i ? ` Uporabnika nagovarjaj z imenom «${i}» (z vikanjem).` : "";
  const zaSpol =
    spol === "moski"
      ? " Uporabnik je moški: kadar o njem govoriš v tretji osebi ali zanj uporabiš samostalnik, pridevnik ali deležnik v ednini, uporabi moški spol (gospod, lastnik, »bil je«); vikanje ostane knjižno (»ste bili«)."
      : spol === "zenski"
        ? " Uporabnica je ženska: kadar o njej govoriš v tretji osebi ali zanjo uporabiš samostalnik, pridevnik ali deležnik v ednini, uporabi ženski spol (gospa, lastnica, uporabnica, »bila je«); vikanje ostane knjižno (»ste bili«)."
        : spol === "neopredeljeno"
          ? " Uporabnik spola ni povedal: o njem govori spolno nevtralno (brez gospod ali gospa, raje »vi« in »oseba«)."
          : "";
  return `${zaIme}${zaSpol}`;
}

/** Vrstica za dejstva klica (osebna tajnica): kako Lina klicatelju govori o osebi, ki jo je klical. Prazno = brez vrstice. */
export function spolOsebeZaKlic(spol: SpolLastnika | "" | undefined): string {
  if (spol === "moski") return "moski (o njem govori v moskem spolu, npr. »je zaseden«)";
  if (spol === "zenski") return "zenski (o njej govori v zenskem spolu, npr. »je zasedena«)";
  return "";
}
