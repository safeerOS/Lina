/** 0.2.46 (po Wispr »Light«): iz nareka odstrani mašila in jecljanje kratkih besed; pomena ne spreminja. */
// »mm« (enota) in »AAA« (kratica) nista masili
const MASILO = /^(?:[eE]{2,}|[eE]h|[eE]hm+|[hH]m+|[mM]{3,}|a{3,})$/u;
const LOCILO = /[,.!?]+$/u;

export function ocistiNarek(surovo: string): { besedilo: string; surovo?: string } {
  const izid: string[] = [];
  let zacetnoMasilo = false;
  surovo.trim().split(/\s+/).filter(Boolean).forEach((b, i) => {
    const jedro = b.replace(LOCILO, "");
    const locilo = b.slice(jedro.length).replace(/^,+/, "");
    const prej = izid[izid.length - 1];
    if (MASILO.test(jedro)) {
      if (i === 0) zacetnoMasilo = true;
      // locilo konca stavka (»ehm.«) ostane na prejsnji besedi
      if (locilo && prej && !LOCILO.test(prej)) izid[izid.length - 1] = prej + locilo;
      return;
    }
    // jecljanje: ista kratka beseda dvakrat brez locila vmes (»je je«); »zelo zelo« in »da, da« ostaneta
    if (prej && jedro.length <= 2 && /^\p{L}+$/u.test(jedro) && !/^(ne|da|ja|no)$/iu.test(jedro) && !LOCILO.test(prej) && prej.toLocaleLowerCase("sl") === jedro.toLocaleLowerCase("sl")) {
      izid[izid.length - 1] = b;
      return;
    }
    izid.push(b);
  });
  let besedilo = izid.join(" ");
  // veliko zacetnico samo, ce je prva beseda v celoti malih crk (»iPhone« ostane)
  const prva = besedilo.split(" ")[0] ?? "";
  if (zacetnoMasilo && prva && prva === prva.toLocaleLowerCase("sl")) besedilo = besedilo[0]!.toLocaleUpperCase("sl") + besedilo.slice(1);
  return besedilo === surovo.trim() ? { besedilo } : { besedilo, surovo };
}
