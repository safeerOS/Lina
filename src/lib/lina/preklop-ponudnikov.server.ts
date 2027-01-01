/**
 * NALOGA-95: veriga preklopa za asistentko (pogovor brez nacrta samodejne izbire) in tajnico (pot Gather, razumevanje in odgovor).
 * Kandidati so SAMO lastnikovi shranjeni ponudniki in kljuci (ponudniki.json, nabor kljucev; nikoli kljuc iz okolja). Lastnikov
 * vrstni red je `veriga` v izbira-mozganov.json, filtriran ob vsakem branju. Nic se ne shrani ob preklopu. Komentarji brez sumnikov.
 */
import { googleNeUporabljam } from "./google-ne-uporabljam.server.ts";
import { idKandidata, type Kandidat } from "./izbira-mozganov.ts";
import { urejenaVeriga } from "./zasebno-varovala.server.ts";
import { ALIAS_LOKALNIH, oceniModel } from "./izbira-mozganov.ts";
import { activeBrain, kandidatiAsistentke } from "./keys.server.ts";
import { rezervniKljuci } from "./kljuci-mozganov.server.ts";
import { jeIzlocen, klicPoVerigi, kljucIzlocitve, mocOsnoveVerige, ODKLOP_MS, prevelikZa, stanjeNedelujocega, verigaPreklopa, zabeleziNadomestek, type NamenKlica } from "./preklop-ponudnikov.ts";
import { callProvider, type ProviderCall, type RezultatPonudnika } from "./providers.ts";
import { readJsonFile, resolveDataDir } from "./store.server.ts";
import { IME_PONUDNIKA, jeBrezplacenModel } from "./types.ts";

type Mozgani = NonNullable<Awaited<ReturnType<typeof activeBrain>>> & { oznaka?: string; brezplacniDovoljeni?: boolean };

/** Vsi shranjeni kandidati (tudi ob rocni izbiri) z drugimi kljuci istega ponudnika iz nabora kljucev. */
async function shranjeni(root: string): Promise<Mozgani[]> {
  const { kandidati } = await kandidatiAsistentke(root);
  const vsi: Mozgani[] = [...kandidati];
  for (const r of await rezervniKljuci(root).catch(() => [])) {
    const glavni = vsi.find((k) => k.provider === r.ponudnik && !k.oznaka);
    if (glavni && r.vrednost !== glavni.key) vsi.push({ ...glavni, key: r.vrednost, oznaka: r.oznaka });
  }
  return vsi;
}

/**
 * Veriga asistentke: izbrani (pogovorBrain) prvi, nato shranjeni. Lasten streznik (custom, ne lokalni mozgani) je lastnikova izbira
 * zasebnosti (naloga 38): pogovor ne gre k oblacnemu ponudniku. Z zaupno vsebino v oknu brez brezplacnih modelov.
 */
export async function verigaAsistentke(dir: string | undefined, izbrani: Mozgani, o: { zaupno?: boolean } = {}): Promise<Mozgani[]> {
  const root = resolveDataDir(dir);
  // tudi lokalni mozgani Line (NALOGA-77) so lastnikova izbira zasebnosti: ob napaki ne gredo v oblak
  if (izbrani.provider === "custom") return [izbrani];
  const kandidati = (await shranjeni(root)).filter((k) => !(o.zaupno && jeBrezplacenModel(k.model)));
  // P1: ob zaupno je izložen tudi IZBRANI, če je brezplačen — sicer bi brezplačni pogovorni možgani prejemal zaupno vsebino (kljub obljubi zgoraj).
  const primarni = o.zaupno && jeBrezplacenModel(izbrani.model) ? null : izbrani;
  return verigaPreklopa(primarni, kandidati, await urejenaVeriga(root));
}

/**
 * Veriga tajnice: activeBrain prvi, nato shranjeni placljivi kljuci (vsebina klica nikoli brezplacnemu modelu, C6), lokalni mozgani
 * Line (NALOGA-77) da, drug lasten streznik in OmniRoute ne (za klice samo z izrecno izbiro, keys.server.ts).
 */
export async function verigaKlica(dir?: string): Promise<Mozgani[]> {
  const root = resolveDataDir(dir);
  const glavni = await activeBrain(root);
  // B9: brez mozganov za klice (npr. lasten streznik ni na lastnikovi napravi, OmniRoute brez izrecne izbire) ni verige - kot prej
  if (!glavni) return [];
  if (glavni.provider === "custom") return [glavni];
  // kljuc samo za asistentko (samoAsistentka, A4/C v keys.server.ts) klici nikoli ne berejo
  const samoAsistentka = new Set(
    Object.entries((await readJsonFile<{ ponudniki?: Record<string, { samoAsistentka?: unknown }> }>(root, "ponudniki.json").catch(() => null))?.ponudniki ?? {})
      .filter(([, z]) => z?.samoAsistentka === true)
      .map(([p]) => p),
  );
  const kandidati = (await shranjeni(root)).filter(
    (k) => !samoAsistentka.has(k.provider) && !jeBrezplacenModel(k.model) && k.provider !== "omniroute" && (k.provider !== "custom" || k.model === ALIAS_LOKALNIH),
  );
  const veriga = verigaPreklopa(glavni, kandidati, await urejenaVeriga(root));
  // 0.2.44 S1: uporabnik Googla ne uporablja - Vertex ni v verigi klica (ne izloci se, ne steje, ne vleče prijave)
  return (await googleNeUporabljam(root)) ? veriga.filter((m) => m.provider !== "vertex") : veriga;
}

/** Prvi neizloceni v verigi klica (za poti, ki model izberejo enkrat, npr. osebno razumevanje). */
export async function mozganiKlica(dir?: string): Promise<Mozgani | null> {
  const v = await verigaKlica(dir);
  // NALOGA-100a: najprej preverjeno delujoc (ne izlocen in ne nedelujoc za klic), sicer kot prej
  const prvi = v.find((m) => !jeIzlocen(m));
  // NALOGA-100c CR3: ista osnova moci kot klicPoVerigi
  const moc = mocOsnoveVerige(v);
  return v.find((m) => !jeIzlocen(m) && !stanjeNedelujocega("klic", m) && oceniModel(m.provider, m.model).moc >= moc) ?? prvi ?? v[0] ?? null;
}

export type IzidPreklopa = RezultatPonudnika & { mozgani?: Mozgani; preklop?: boolean; novaIzlocitev?: Mozgani[]; preskoceni?: Mozgani[] };

/** Klic modela za tajnico po verigi. Vhod brez ponudnika in kljuca (te da veriga). */
export async function klicKlica(dir: string | undefined, vhod: Omit<ProviderCall, "provider" | "model" | "key" | "project" | "location" | "naslov">): Promise<IzidPreklopa> {
  const { zasebnoBlokiraKlic } = await import("./zasebno-varovala.server.ts");
  const vsi = await verigaKlica(dir);
  const v: typeof vsi = [];
  for (const m of vsi) if (!(await zasebnoBlokiraKlic(dir, m.provider))) v.push(m);
  // S7 (a): ob zasebnem pravilu besedilo klica ne gre v oblak; klicatelji imajo pot kode (parafraza = dejstvo, razumevanje = pravilo kode)
  if (vsi.length && !v.length) return { ok: false, sporocilo: "Zasebno pravilo je vklopljeno: besedila klica ne pošiljam v oblak." };
  return klicPoVerigiZBesedilom(v, (m) => callProvider({ ...m, ...vhod } as ProviderCall), "klic");
}

/** Skupno: klic po verigi in zapis nadomestka; brez kandidatov enak izid kot brez mozganov. */
export async function klicPoVerigiZBesedilom<M extends Mozgani>(v: readonly M[], klic: (m: M) => Promise<RezultatPonudnika>, namen: NamenKlica, znakov?: number): Promise<IzidPreklopa> {
  const izid = await klicPoVerigi(v, klic, { samoDostop: true, namen, znakov, dnevnik: (x) => console.warn(`LINA PREKLOP: ${x}`) });
  // NALOGA-100a: vsi so nedelujoci (zaporedne napake) - pravi vzrok, ne »ni kljuca«; brez vzroka dostopa (klicatelj nadaljuje z zasilnimi potmi)
  const nedelujoc = !izid && v[0] ? stanjeNedelujocega(namen, v[0]) : null;
  if (!izid && nedelujoc) return { ok: false, sporocilo: `Model ${v[0]!.model} je nedelujoč (${nedelujoc.vzrok}); znova ga poskusim po ${Math.round(ODKLOP_MS / 60_000)} min.` };
  // NALOGA-100c B3: preskocen zaradi prevelikega vhoda - pravi vzrok (ne »ni kljuca«)
  if (!izid && v.some((m) => prevelikZa(namen, m, znakov))) return { ok: false, sporocilo: "Ponudnik je zavrnil klic: vhod je prevelik za model (ERR_INPUT_LIMIT). Pomaga krajše sporočilo ali nov pogovor.", vzrok: "vhod" };
  if (!izid) return { ok: false, sporocilo: "Ni vnesenega ključa, ki bi zdaj deloval.", vzrok: "kljuc" };
  if (izid.preklop && izid.rezultat.ok) for (const p of v.slice(0, izid.indeks)) zabeleziNadomestek(p, izid.izbran);
  return { ...izid.rezultat, mozgani: izid.izbran, preklop: izid.preklop, novaIzlocitev: izid.novaIzlocitev, preskoceni: izid.preskoceni };
}

/** Besedilo za lastnika ob preklopu (enkrat na izlocitev; klicatelj ga pokaze samo ob novi izlocitvi). */
export function besediloPreklopa(iz: Kandidat & { provider: keyof typeof IME_PONUDNIKA }, na: Kandidat & { provider: keyof typeof IME_PONUDNIKA }, vzrok: string | undefined, en: boolean): string {
  const ime = (k: typeof iz) => `${IME_PONUDNIKA[k.provider]} ${k.model}`;
  if (vzrok === "prijava") {
    return en
      ? `Google sign-in has expired - Lina is working through ${ime(na)}. Sign in again in Settings → AI (»Sign in with Google«).`
      : `Prijava Google je potekla - Lina dela prek ${ime(na)}. Prijavite se znova v Nastavitve → Možgani (»Prijava z Google«).`;
  }
  const zakaj = vzrok === "dobroimetje" ? (en ? "has no credit" : "nima dobroimetja") : en ? "key is not valid" : "ključ ne deluje";
  return en ? `${ime(iz)} ${zakaj} - Lina is working through ${ime(na)}.` : `${ime(iz)}: ${zakaj} - Lina dela prek ${ime(na)}.`;
}

export { idKandidata };

/**
 * Kartica »Kaj potrebuje vas«: koliko TRENUTNO shranjenih kljucev (in kljuc za klice) je zdaj izlocenih. Zamenjan kljuc (nov odtis)
 * ali spet veljavna prijava Google se ne steje vec.
 */
export async function steviloIzlocenih(dir?: string): Promise<number> {
  const root = resolveDataDir(dir);
  const glavni = await activeBrain(root).catch(() => null);
  const brezGoogla = await googleNeUporabljam(root);
  const vsi = [...(glavni ? [glavni] : []), ...(await shranjeni(root))].filter((m) => !(brezGoogla && m.provider === "vertex"));
  return new Set(vsi.filter((m) => jeIzlocen(m)).map((m) => kljucIzlocitve(m))).size;
}
