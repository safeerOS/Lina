/**
 * Preverba virov pred prikazom odgovora (lastnik 25. 12. 2026): model si rad izmisli prepricljive opombe, naslove in navedke, zato
 * navodilo v pozivu ne zadosca. Vsak izid bralnega orodja dobi v registru id (V1, V2 ..) z resnicnim naslovom in besedilom; model
 * sme pisati samo [Vn]. Kar ni v registru (ali v sporocilu uporabnika), ni nikoli klikljiv vir.
 *
 * O tem, kaj je klikljivo, ta modul NE ugiba: vprasa izrisovalnik (razclemiMarkdown) in razorozi natanko naslove, ki jih ta najde in
 * niso dovoljeni, dokler ne najde nobenega vec. Prva razlicica je sintakso povezav razclenjevala sama in pregled je nasel 575 obvodov.
 * Velja samo naslov, ki ga je orodje RES prebralo; naslov, ki se le pojavi v besedilu prebrane strani, je pod nadzorom tuje strani.
 * Meje: navedek se preverja samo v odstavku s sklicem [Vn], v eni vrstici in v dvojnih narekovajih; pomena povzetka koda ne preverja.
 */
import { razclemiMarkdown } from "../../components/lina2/markdown-mini.ts";

export type Vir = { id: string; naslov: string; ime?: string; besedilo: string };
export type Nepreverjeno = { vrsta: "povezava" | "sklic" | "opomba" | "navedek"; vrednost: string };
export type Opomba = { id: string; naslov: string; ime?: string; izsek: string };
export type IzidPreverbeVirov = {
  besedilo: string;
  /** Opombe sestavi streznik iz registra, v vrstnem redu prve uporabe; vmesnik jih pokaze kot znacke z izsekom. */
  opombe: Opomba[];
  nepreverjeno: Nepreverjeno[];
  /** true: odgovor se ne opira na noben vir iz registra in nima nobene dovoljene povezave. */
  brezVirov: boolean;
};

export const NEPREVERJEN_VIR = "[nepreverjen vir]";
export const NEPREVERJEN_NAVEDEK = "[nepreverjen navedek]";
export const BREZ_VIROV = "Odgovor brez preverjenih virov.";
const DOLZINA_IZSEKA = 280;
/** Nad to dolzino se izrisovalnik ne sprasuje (njegovi izrazi niso linearni): vsi naslovi se razorozijo. */
const NAJVEC_ZA_IZRISOVALNIK = 200_000;
const NAJVEC_KROGOV = 20;

/** Register virov enega kroga: isti naslov dobi isti id, besedilo se dopise. */
export function ustvariRegisterVirov(): { viri: Vir[]; dodaj: (naslov: string, besedilo: string, ime?: string) => string } {
  const viri: Vir[] = [];
  return {
    viri,
    dodaj(naslov, besedilo, ime) {
      const n = naslov.trim();
      const ze = viri.find((v) => v.naslov === n);
      if (ze) {
        ze.besedilo += "\n" + besedilo;
        return ze.id;
      }
      const id = `V${viri.length + 1}`;
      viri.push({ id, naslov: n, besedilo, ...(ime ? { ime } : {}) });
      return id;
    },
  };
}

/** Naslovi, ki jih izrisovalnik v tem besedilu res naredi klikljive. */
export function klikljiviNaslovi(besedilo: string): string[] {
  const najdeno: string[] = [];
  const sklad: unknown[] = [razclemiMarkdown(besedilo)];
  while (sklad.length > 0) {
    const x = sklad.pop();
    if (Array.isArray(x)) sklad.push(...x);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      if (o.t === "a" && typeof o.href === "string") najdeno.push(o.href);
      for (const v of Object.values(o)) if (v && typeof v === "object") sklad.push(v);
    }
  }
  return najdeno;
}

const razorozi = (naslov: string): string => naslov.replace(/:\/\//g, "[:]//");

/** Za primerjavo navedkov: oblika narekovajev, pomisljajev, presledkov in deljenje besede na koncu vrstice ne smejo odlocati. */
function poenoti(s: string): string {
  return s
    .normalize("NFC")
    .replace(/(\p{L})-\n[ \t]*(\p{Ll})/gu, "$1$2")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
    .replace(/[\u201c-\u201f\u00ab\u00bb]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const CRKA = /[\p{L}\p{N}]/u;

/** Kos na meji besed (»5 dni« ni v »15 dni«); vrne mesto za kosom ali -1. */
function najdiKos(t: string, kos: string, od: number): number {
  for (let i = t.indexOf(kos, od); i >= 0; i = t.indexOf(kos, i + 1)) {
    const levo = CRKA.test(kos[0]!) && i > 0 && CRKA.test(t[i - 1]!);
    const desno = CRKA.test(kos[kos.length - 1]!) && i + kos.length < t.length && CRKA.test(t[i + kos.length]!);
    if (!levo && !desno) return i + kos.length;
  }
  return -1;
}

/** Navedek je v viru, ce so vsi njegovi kosi (med tropicji) v viru v tem vrstnem redu. */
function navedekJeVViru(navedek: string, vir: string): boolean {
  let od = 0;
  for (const kos of poenoti(navedek).split(/\s*(?:…|\.{3}|\[\.{3}\])\s*/)) {
    if (!kos) continue;
    od = najdiKos(vir, kos, od);
    if (od < 0) return false;
  }
  return true;
}

/** Kratek navedek brez stevilke (»rok«) je beseda v narekovajih, ne navedek vira. */
const jeNavedek = (s: string): boolean => s.length <= 600 && (s.trim().length >= 8 || /\d/.test(s));

/**
 * Besedilo zunaj ograjenih blokov kode, po pravilu izrisovalnika (vrstica, ki je samo ograja); nezaprta ograja sega do konca.
 * tilde: tudi ~~~ (izrisovalnik je ne pozna, zato samo tam, kjer gre za ohranitev kode, ne za povezave).
 */
function zunajOgraj(besedilo: string, f: (del: string) => string, tilde = false): string {
  const deli: string[] = [];
  let zunaj: string[] = [];
  let konec: string | null = null;
  const izprazni = () => {
    if (zunaj.length > 0) deli.push(f(zunaj.join("\n")));
    zunaj = [];
  };
  for (const v of besedilo.split("\n")) {
    const gola = v.trimEnd();
    if (konec !== null) {
      deli.push(v);
      if (gola === konec) konec = null;
    } else if (/^```\s*[\w+-]*$/.test(gola) || (tilde && /^~~~\s*[\w+-]*$/.test(gola))) {
      izprazni();
      deli.push(v);
      konec = gola.slice(0, 3);
    } else zunaj.push(v);
  }
  izprazni();
  return deli.join("\n");
}

/** Zunaj kode v vrstici (`…`, kot jo bere izrisovalnik): regularni izraz v kodi ni opomba. */
const zunajKode = (del: string, f: (kos: string) => string): string => del.split(/(`[^`\n]+`)/).map((k, i) => (i % 2 === 1 ? k : f(k))).join("");

export function precistiVireOdgovora(
  odgovor: string,
  viri: readonly Vir[],
  moznosti: { sporociloUporabnika?: string; dovoljeniNaslovi?: readonly string[] } = {},
): IzidPreverbeVirov {
  const nepreverjeno: Nepreverjeno[] = [];
  const poId = new Map(viri.map((v) => [v.id, v]));
  const poNaslovu = new Map(viri.map((v) => [v.naslov, v]));
  const sporocilo = moznosti.sporociloUporabnika ?? "";
  const dovoljeni = new Set<string>([
    ...viri.map((v) => v.naslov),
    ...(moznosti.dovoljeniNaslovi ?? []),
    ...(sporocilo.length <= NAJVEC_ZA_IZRISOVALNIK ? klikljiviNaslovi(sporocilo) : []),
  ]);
  // sidro ne gre na streznik in ne spremeni strani; primerja se naslov, kot ga vidi izrisovalnik, brez normalizacije
  const jeDovoljen = (href: string): boolean => dovoljeni.has(href) || dovoljeni.has(href.split("#")[0]!);

  // 1. opombe pod crto, ki jih je napisal model: definicija z naslovom iz registra postane sklic [Vn], druge se odstranijo
  const opombaVVir = new Map<string, string | null>();
  // U+0000 sluzi spodaj kot zacasna oznaka, zato ga odgovor ne sme prinesti
  let b = zunajOgraj(odgovor.replace(/\u0000/g, ""), (del) =>
    del
      .split("\n")
      .filter((vrstica) => {
        const m = /^ {0,3}\[\^([^\]\s]{1,40})\]:/.exec(vrstica);
        if (!m) return true;
        const vir = vrstica.length <= 4000 ? klikljiviNaslovi(vrstica).map((h) => poNaslovu.get(h)).find((v) => v !== undefined) : undefined;
        if (vir) opombaVVir.set(m[1]!, vir.id);
        else {
          if (!opombaVVir.has(m[1]!)) opombaVVir.set(m[1]!, null);
          nepreverjeno.push({ vrsta: "opomba", vrednost: vrstica.trim().slice(0, 300) });
        }
        return false;
      })
      .join("\n"),
    true,
  );
  // sklic [^n] je opomba samo, ce odgovor opombe sploh ima (vsaj ena definicija) in ni v kodi; sicer je [^12] razred znakov.
  // Stevilcen sklic brez svoje definicije se tedaj odstrani, drugacen ([^a-z]) ostane.
  if (opombaVVir.size > 0) {
    b = zunajOgraj(
      b,
      (del) =>
        zunajKode(del, (kos) =>
          kos.replace(/\[\^([^\]\s]{1,40})\]/g, (vse, oznaka: string) => {
            const id = opombaVVir.get(oznaka);
            if (id) return `[${id}]`;
            if (id === undefined && !/^\d{1,3}$/.test(oznaka)) return vse;
            nepreverjeno.push({ vrsta: "opomba", vrednost: vse });
            return "";
          }),
        ),
      true,
    );
  }

  // 2. sklici [Vn] in navedki, po odstavkih; brez registra model oznak [Vn] ne pozna, zato je [V1] navadno besedilo (napetost V1)
  const uporabljeni: string[] = [];
  const poenoteno = new Map<string, string>();
  const besediloVira = (v: Vir): string => poenoteno.get(v.id) ?? (poenoteno.set(v.id, poenoti(v.besedilo)), poenoteno.get(v.id)!);
  const najdenNavedek = new Map<string, string>();
  if (viri.length > 0) b = zunajOgraj(b, (del) =>
    del
      .split(/(\n[ \t]*\n)/)
      .map((odstavek) => {
        const tukaj: Vir[] = [];
        const o = odstavek.replace(/\[(V\d{1,4})\]/g, (vse, id: string) => {
          const vir = poId.get(id);
          if (!vir) {
            nepreverjeno.push({ vrsta: "sklic", vrednost: vse });
            return NEPREVERJEN_VIR;
          }
          if (!uporabljeni.includes(id)) uporabljeni.push(id);
          if (!tukaj.includes(vir)) tukaj.push(vir);
          return vse;
        });
        if (tukaj.length === 0) return o;
        const presodi = (cel: string, navedek: string): string => {
          if (!jeNavedek(navedek)) return cel;
          const vir = tukaj.find((v) => navedekJeVViru(navedek, besediloVira(v)));
          if (vir) {
            if (!najdenNavedek.has(vir.id)) najdenNavedek.set(vir.id, navedek);
            return cel;
          }
          nepreverjeno.push({ vrsta: "navedek", vrednost: navedek });
          return `${cel} ${NEPREVERJEN_NAVEDEK}`;
        };
        return o
          .split("\n")
          .map((vrstica) => {
            const v = vrstica.replace(/„([^„“”"\n]{1,600})[“”]|»([^»«\n]{1,600})«|“([^“”\n]{1,600})”/g, (cel, a?: string, b2?: string, c?: string) =>
              presodi(cel, a ?? b2 ?? c ?? ""),
            );
            // ravni narekovaji se parijo po vrsti (1.-2., 3.-4.); neparno stevilo pomeni, da para ni mogoce dolociti
            const kosi = v.split('"');
            if (kosi.length < 3 || kosi.length % 2 === 0) return v;
            return kosi.reduce((skupaj, k, i) => skupaj + (i % 2 === 1 ? presodi(`"${k}"`, k) : k));
          })
          .join("\n");
      })
      .join(""),
  );

  // 3. povezave: razsoja izrisovalnik. Kar najde in ni dovoljeno, se razorozi; ponavlja, dokler ne najde nicesar vec.
  // Zamenjava je natancna, kolikor gre (zunaj ograj, ne znotraj daljsega dovoljenega naslova); o varnosti odloca koncna preverba.
  const razoroziNaslov = (del: string, h: string): string => {
    const daljsi = [...dovoljeni].filter((d) => d.length > h.length && d.includes(h)).sort((x, y) => y.length - x.length);
    let d = del;
    daljsi.forEach((dolg, i) => (d = d.split(dolg).join(`\u0000${i}\u0000`)));
    d = d.split(`](${h})`).join(`] [nepreverjen vir: ${razorozi(h)}]`).split(h).join(`${razorozi(h)} ${NEPREVERJEN_VIR}`);
    return d.replace(/\u0000(\d+)\u0000/g, (_vse, i: string) => daljsi[Number(i)] ?? "");
  };
  if (b.length <= NAJVEC_ZA_IZRISOVALNIK) {
    for (let krog = 0; krog < NAJVEC_KROGOV; krog++) {
      const slabi = [...new Set(klikljiviNaslovi(b).filter((h) => !jeDovoljen(h)))].sort((x, y) => y.length - x.length);
      if (slabi.length === 0) break;
      for (const h of slabi) {
        nepreverjeno.push({ vrsta: "povezava", vrednost: h });
        b = zunajOgraj(b, (del) => razoroziNaslov(del, h));
      }
    }
  }

  // KONCNA PREVERBA, za njo se besedilo ne spreminja vec: kar bo izrisano klikljivo, mora biti dovoljeno. Ce izrisovalnika ni
  // mogoce vprasati (predolgo) ali je se kaj ostalo, velja zaprti svet: klikljiv ni noben naslov.
  const klikljivi = b.length <= NAJVEC_ZA_IZRISOVALNIK ? klikljiviNaslovi(b) : null;
  const cisto = klikljivi !== null && klikljivi.every(jeDovoljen);
  if (!cisto) {
    if (b.includes("://")) nepreverjeno.push({ vrsta: "povezava", vrednost: "vsi naslovi v odgovoru" });
    b = razorozi(b);
  }
  const imaPovezavo = cisto && klikljivi.length > 0;
  // vir je uporabljen tudi, ce ga odgovor navede z naslovom namesto z oznako [Vn]: znacka ni odvisna od tega, kako model pise
  if (cisto) for (const h of klikljivi) {
    const vir = poNaslovu.get(h) ?? poNaslovu.get(h.split("#")[0]!);
    if (vir && !uporabljeni.includes(vir.id)) uporabljeni.push(vir.id);
  }

  const opombe = uporabljeni.map((id): Opomba => {
    const v = poId.get(id)!;
    const kje = Math.max(0, v.besedilo.indexOf(najdenNavedek.get(id) ?? "\u0000"));
    const zacetek = Math.max(0, kje - 60);
    const izsek = v.besedilo.slice(zacetek, zacetek + DOLZINA_IZSEKA).replace(/\s+/g, " ").trim();
    return { id, naslov: v.naslov, ...(v.ime ? { ime: v.ime } : {}), izsek };
  });
  return { besedilo: b, opombe, nepreverjeno, brezVirov: opombe.length === 0 && !imaPovezavo };
}
