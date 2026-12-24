/**
 * Pomocniki za OpenAI-zdruzljive streznike z modeli Qwen (npr. Qwen4 s slovensko prilagoditvijo, vLLM/SGLang), povzeti po
 * qwen4_detector.py in README-tokenizer.md:
 * - tipIzSheme / dekodirajArgumentPoShemi: vrednost parametra iz besedilnega (XML) klica orodja se pretvori po JSON shemi
 *   orodja; ce shema zahteva niz, ostane surovo besedilo niz (»1000« ali »75001« ne postane stevilo),
 * - razcleniXmlKliceOrodij: klici oblike <tool_call><function=IME><parameter=KLJUC>VREDNOST</parameter></function></tool_call>,
 * - ustvariPretocniRazclenjevalnikOrodij: pretok, ki delno oznako <tool_call> na koncu kosa zadrzi in je ne pokaze,
 * - urediRezultateOrodij: zaporedni rezultati orodij (role »tool«) v vrstnem redu tool_calls prejsnjega odgovora,
 * - dodatnaPoljaZahtevka: neobvezna dodatna polja zahtevka (extra_body, chat_template_kwargs), ki ne smejo prepisati jedra.
 * Cista enota brez omrezja, datotek in zunanjih ukazov.
 */

export type TipSheme = "string" | "integer" | "number" | "boolean" | "object" | "array" | "null";

const TIPI: ReadonlySet<string> = new Set(["string", "integer", "number", "boolean", "object", "array", "null"]);

function jeObjekt(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function tipVrednosti(v: unknown): TipSheme {
  if (v === null) return "null";
  if (typeof v === "boolean") return "boolean";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  if (typeof v === "string") return "string";
  if (Array.isArray(v)) return "array";
  return "object";
}

/**
 * Tip iz JSON sheme: type (niz ali seznam tipov), anyOf/oneOf, sicer properties -> object, items -> array, enum -> skupni tip
 * vrednosti. Vec razlicnih tipov (razen para X + null) ali brez podatka -> undefined (tip ni znan).
 */
export function tipIzSheme(shema: unknown): TipSheme | undefined {
  if (!jeObjekt(shema)) return undefined;
  const t = shema.type;
  if (typeof t === "string") return TIPI.has(t) ? (t as TipSheme) : undefined;
  if (Array.isArray(t)) {
    const tipi = [...new Set(t.filter((x): x is string => typeof x === "string" && TIPI.has(x) && x !== "null"))];
    return tipi.length === 1 ? (tipi[0] as TipSheme) : undefined;
  }
  const razlicice = Array.isArray(shema.anyOf) ? shema.anyOf : Array.isArray(shema.oneOf) ? shema.oneOf : undefined;
  if (razlicice) {
    const tipi = [...new Set(razlicice.map(tipIzSheme).filter((x): x is TipSheme => x !== undefined && x !== "null"))];
    return tipi.length === 1 ? tipi[0] : undefined;
  }
  if (jeObjekt(shema.properties)) return "object";
  if (shema.items !== undefined) return "array";
  if (Array.isArray(shema.enum) && shema.enum.length > 0) {
    const tipi = [...new Set(shema.enum.map(tipVrednosti))];
    if (tipi.length === 1) return tipi[0];
    if (tipi.length === 2 && tipi.includes("integer") && tipi.includes("number")) return "number";
    return undefined;
  }
  return undefined;
}

/** Ali vrednost ustreza tipu sheme. */
function ustreza(v: unknown, tip: TipSheme): boolean {
  switch (tip) {
    case "integer":
      return typeof v === "number" && Number.isInteger(v);
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "boolean":
      return typeof v === "boolean";
    case "object":
      return jeObjekt(v);
    case "array":
      return Array.isArray(v);
    case "null":
      return v === null;
    case "string":
      return typeof v === "string";
  }
}

/**
 * Surova (besedilna) vrednost parametra, pretvorjena po shemi. Niz ali neznan tip: vedno surovo besedilo. Sicer JSON.parse in
 * pretvorba samo, ce se tip ujema; ob napaki ali neujemanju ostane surovo besedilo (preverbo naredi klicatelj).
 */
export function dekodirajArgumentPoShemi(surovo: string, shema: unknown): unknown {
  const tip = tipIzSheme(shema);
  if (tip === undefined || tip === "string") return surovo;
  let razclenjeno: unknown;
  try {
    razclenjeno = JSON.parse(surovo.trim());
  } catch {
    return surovo;
  }
  return ustreza(razclenjeno, tip) ? razclenjeno : surovo;
}

export type ShemaOrodjaZaRazclenitev = { ime: string; parametri?: unknown };
export type XmlKlicOrodja = { ime: string; argumenti: Record<string, unknown> };
export type IzidXmlKlicev = {
  /** Besedilo brez razclenjenih blokov <tool_call>. */
  besedilo: string;
  klici: XmlKlicOrodja[];
  /** Vsaj en blok <tool_call> ni bil veljaven klic deklariranega orodja (ali je bil v bloku kode): nic se ne pretvori. */
  zavrnjeno: boolean;
};

const ZACETEK = "<tool_call>";
const KONEC = "</tool_call>";

/** Odstrani najvec en prelom vrstice na zacetku in na koncu (oblika zapisa Qwen). */
function brezRobnihPrelomov(s: string): string {
  return s.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

/** Obmocja znakov, ki so znotraj bloka kode (tri ali vec vzvratnih narekovajev ali vijug) ali so ograja: primeri zapisa tam niso klici. */
function obmocjaKode(besedilo: string): Array<[number, number]> {
  const obmocja: Array<[number, number]> = [];
  let ograja = "";
  let zacetek = 0;
  let poz = 0;
  for (const vrstica of besedilo.split("\n")) {
    const konecVrste = poz + vrstica.length;
    const o = /^[ \t]*(\x60{3,}|~{3,})(.*)$/.exec(vrstica.replace(/\r$/, ""));
    if (ograja) {
      if (o && o[1]![0] === ograja[0] && o[1]!.length >= ograja.length && !o[2]!.trim()) {
        obmocja.push([zacetek, konecVrste]);
        ograja = "";
      }
    } else if (o && !(o[1]![0] === "\x60" && o[2]!.includes("\x60"))) {
      ograja = o[1]!;
      zacetek = poz;
    }
    poz = konecVrste + 1;
  }
  if (ograja) obmocja.push([zacetek, besedilo.length]);
  return obmocja;
}

function shemeParametrov(orodje: ShemaOrodjaZaRazclenitev): Record<string, unknown> {
  return jeObjekt(orodje.parametri) && jeObjekt(orodje.parametri.properties) ? orodje.parametri.properties : {};
}

/**
 * Razbere en blok (vsebino med <tool_call> in </tool_call>): <function=IME> … <parameter=KLJUC>VREDNOST</parameter> … </function>.
 * null = ni veljaven klic deklariranega orodja.
 */
function razberiBlok(blok: string, orodja: ReadonlyArray<ShemaOrodjaZaRazclenitev>): XmlKlicOrodja | null {
  const m = /^\s*<function=([A-Za-z0-9_.-]+)\s*>([\s\S]*)<\/function>\s*$/.exec(blok);
  if (!m) return null;
  const orodje = orodja.find((o) => o.ime === m[1]);
  if (!orodje) return null;
  const sheme = shemeParametrov(orodje);
  const notranjost = m[2]!;
  const argumenti: Record<string, unknown> = {};
  const vzorec = /<parameter=([A-Za-z0-9_.-]+)\s*>([\s\S]*?)<\/parameter>/g;
  let zadnji = 0;
  let p: RegExpExecArray | null;
  while ((p = vzorec.exec(notranjost)) !== null) {
    if (notranjost.slice(zadnji, p.index).trim()) return null;
    const kljuc = p[1]!;
    if (kljuc === "__proto__" || kljuc === "constructor" || kljuc === "prototype" || Object.hasOwn(argumenti, kljuc)) return null;
    argumenti[kljuc] = dekodirajArgumentPoShemi(brezRobnihPrelomov(p[2]!), sheme[kljuc]);
    zadnji = p.index + p[0].length;
  }
  // ostanek sme biti samo prazen prostor; drugi zapis (npr. JSON namesto parametrov) ali nepopoln parameter ni ta oblika
  if (notranjost.slice(zadnji).trim()) return null;
  return { ime: orodje.ime, argumenti };
}

/**
 * Poisce bloke <tool_call>…</tool_call> v besedilu odgovora. Pretvori jih SAMO, ce je vsak blok zunaj kode in veljaven klic
 * deklariranega orodja; sicer vrne izvirno besedilo brez klicev (zavrnjeno), da obstojeca obravnava ostane nespremenjena.
 */
export function razcleniXmlKliceOrodij(besedilo: string, orodja: ReadonlyArray<ShemaOrodjaZaRazclenitev>): IzidXmlKlicev {
  if (!besedilo.includes(ZACETEK)) return { besedilo, klici: [], zavrnjeno: false };
  const vKodi = obmocjaKode(besedilo);
  const klici: XmlKlicOrodja[] = [];
  const deli: string[] = [];
  let poz = 0;
  while (poz < besedilo.length) {
    const z = besedilo.indexOf(ZACETEK, poz);
    if (z < 0) {
      deli.push(besedilo.slice(poz));
      break;
    }
    const k = besedilo.indexOf(KONEC, z + ZACETEK.length);
    if (k < 0 || vKodi.some(([a, b]) => z >= a && z <= b)) return { besedilo, klici: [], zavrnjeno: true };
    const klic = razberiBlok(besedilo.slice(z + ZACETEK.length, k), orodja);
    if (!klic) return { besedilo, klici: [], zavrnjeno: true };
    klici.push(klic);
    deli.push(besedilo.slice(poz, z));
    poz = k + KONEC.length;
  }
  // osamljena zakljucna oznaka zunaj blokov pomeni pokvarjen zapis
  if (deli.some((d) => d.includes(KONEC))) return { besedilo, klici: [], zavrnjeno: true };
  return { besedilo: deli.join("").trim(), klici, zavrnjeno: false };
}

export type PretocniIzid = { besedilo: string; klici: XmlKlicOrodja[] };

export type PretocniRazclenjevalnik = {
  /** Sprejme naslednji kos pretoka; vrne besedilo, ki ga je ze varno pokazati, in pravkar dokoncane klice. */
  dodaj(kos: string): PretocniIzid;
  /** Konec pretoka: sprosti zadrzani ostanek (nedokoncan blok gre ven kot besedilo). */
  zakljuci(): PretocniIzid;
};

/** Dolzina najdaljse pripone besedila, ki je pravi predpona oznake. */
function delnaOznaka(s: string, oznaka: string): number {
  const najvec = Math.min(s.length, oznaka.length - 1);
  for (let n = najvec; n > 0; n -= 1) if (oznaka.startsWith(s.slice(s.length - n))) return n;
  return 0;
}

/**
 * Pretocni razclenjevalnik: zunaj klica zadrzi morebitno delno oznako <tool_call> na koncu kosa (npr. »<to«), znotraj klica
 * zbira do </tool_call>. Dokoncani bloki se razclenijo z razcleniXmlKliceOrodij; neveljaven blok gre ven kot besedilo.
 */
export function ustvariPretocniRazclenjevalnikOrodij(orodja: ReadonlyArray<ShemaOrodjaZaRazclenitev>): PretocniRazclenjevalnik {
  let medpomnilnik = "";
  let vKlicu = false;

  const obdelaj = (konec: boolean): PretocniIzid => {
    let besedilo = "";
    const klici: XmlKlicOrodja[] = [];
    for (;;) {
      if (!vKlicu) {
        const z = medpomnilnik.indexOf(ZACETEK);
        if (z >= 0) {
          besedilo += medpomnilnik.slice(0, z);
          medpomnilnik = medpomnilnik.slice(z);
          vKlicu = true;
          continue;
        }
        const zadrzi = konec ? 0 : delnaOznaka(medpomnilnik, ZACETEK);
        besedilo += medpomnilnik.slice(0, medpomnilnik.length - zadrzi);
        medpomnilnik = medpomnilnik.slice(medpomnilnik.length - zadrzi);
        return { besedilo, klici };
      }
      const k = medpomnilnik.indexOf(KONEC);
      if (k < 0) {
        if (konec) {
          besedilo += medpomnilnik;
          medpomnilnik = "";
          vKlicu = false;
        }
        return { besedilo, klici };
      }
      const blok = medpomnilnik.slice(0, k + KONEC.length);
      medpomnilnik = medpomnilnik.slice(k + KONEC.length);
      vKlicu = false;
      const izid = razcleniXmlKliceOrodij(blok, orodja);
      if (izid.zavrnjeno || izid.klici.length === 0) besedilo += blok;
      else {
        klici.push(...izid.klici);
        if (izid.besedilo) besedilo += izid.besedilo;
      }
    }
  };

  return {
    dodaj(kos: string) {
      medpomnilnik += kos;
      return obdelaj(false);
    },
    zakljuci() {
      return obdelaj(true);
    },
  };
}

/** Sporocilo OpenAI oblike (role, content, tool_calls, tool_call_id …). */
export type SporociloOpenAI = Record<string, unknown>;

const samoBesedilo = (v: unknown): boolean => typeof v === "string" || v === null || v === undefined;

/**
 * Zaporedne rezultate orodij (role »tool«) uredi po vrstnem redu tool_calls prejsnjega sporocila assistant, po tool_call_id.
 * Uredi samo niz, v katerem je vsako sporocilo samo besedilo in ima izrecen tool_call_id, ki se ujema z enim od klicev (in se
 * noben id ne ponovi); niz s predstavnostjo ali manjkajocim/neznanim id ostane v vhodnem vrstnem redu. Vhod se ne spreminja.
 */
export function urediRezultateOrodij<T extends SporociloOpenAI>(sporocila: ReadonlyArray<T>): T[] {
  const izhod: T[] = [];
  let i = 0;
  while (i < sporocila.length) {
    const s = sporocila[i]!;
    izhod.push(s);
    i += 1;
    if (s.role !== "assistant" || !Array.isArray(s.tool_calls) || i >= sporocila.length || sporocila[i]!.role !== "tool") continue;
    let j = i;
    while (j < sporocila.length && sporocila[j]!.role === "tool") j += 1;
    const niz = sporocila.slice(i, j);
    const vrstniRed = new Map<string, number>();
    for (const [n, tc] of (s.tool_calls as unknown[]).entries()) {
      if (jeObjekt(tc) && typeof tc.id === "string" && tc.id && !vrstniRed.has(tc.id)) vrstniRed.set(tc.id, n);
    }
    const videni = new Set<string>();
    const sme = niz.every((t) => {
      const id = t.tool_call_id;
      if (!samoBesedilo(t.content) || typeof id !== "string" || !vrstniRed.has(id) || videni.has(id)) return false;
      videni.add(id);
      return true;
    });
    if (sme) niz.sort((a, b) => vrstniRed.get(a.tool_call_id as string)! - vrstniRed.get(b.tool_call_id as string)!);
    izhod.push(...niz);
    i = j;
  }
  return izhod;
}

/** Polja zahtevka, ki jih dodatna polja ne smejo prepisati. */
const ZASCITENA_POLJA: ReadonlySet<string> = new Set([
  "model",
  "messages",
  "tools",
  "tool_choice",
  "functions",
  "function_call",
  "stream",
  "n",
  "max_tokens",
  "max_completion_tokens",
  "provider",
]);

const VELJAVNO_IME_POLJA = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Dodatna polja zahtevka OpenAI-zdruzljivega streznika: extraBody (kot extra_body v odjemalcu OpenAI) in chatTemplateKwargs
 * (polje chat_template_kwargs, npr. za predlogo klepeta). Zascitena polja in neveljavna imena se izpustijo; chatTemplateKwargs
 * ima prednost pred istoimenskim kljucem v extraBody.
 */
export function dodatnaPoljaZahtevka(extraBody?: unknown, chatTemplateKwargs?: unknown): Record<string, unknown> {
  const izhod: Record<string, unknown> = {};
  if (jeObjekt(extraBody)) {
    for (const [k, v] of Object.entries(extraBody)) {
      if (!ZASCITENA_POLJA.has(k) && VELJAVNO_IME_POLJA.test(k) && k !== "__proto__" && v !== undefined) izhod[k] = v;
    }
  }
  if (jeObjekt(chatTemplateKwargs)) izhod.chat_template_kwargs = { ...chatTemplateKwargs };
  return izhod;
}
