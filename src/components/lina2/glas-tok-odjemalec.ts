/**
 * F5 pretocni glas, brskalnik: med snemanjem zbira PCM (16 kHz Int16) in ga po ~250 ms posilja strezniku (en zahtevek naenkrat,
 * najvec 4 s na zahtevek). Ko streznik izvede takojsnji ukaz, snemanje tece naprej; ustavi() vrne izid in govor ZA ukazom (ce ga je
 * kaj), ki ga klicatelj poslje po obicajni poti. Brez ukaza gre po obicajni poti ves posnetek MediaRecorder, kot doslej.
 * Komentarji so brez sumnikov.
 */
import { HITROST, Koncevalnik, na16k, NAJDALJE_MS, vInt16 } from "../../lib/lina/glas-tok.ts";

const KOS = HITROST / 4; // 250 ms
const NAJVEC = HITROST * 4; // 4 s

type IzidZacetka = { ok: true; id: string } | { ok: false };
export type IzidUkaza = { uspeh: boolean; sporocilo: string; od: number };
type IzidKosa = { ok: true; stanje: "poslusam"; delni?: string } | { ok: true; stanje: "konec" } | ({ ok: true; stanje: "izvedeno" } & IzidUkaza) | { ok: false };

export type Vrata = {
  zacni: () => Promise<IzidZacetka>;
  poslji: (id: string, st: number, pcmB64: string) => Promise<IzidKosa>;
  koncaj: (id: string) => Promise<{ izveden: IzidUkaza | null }>;
  /** Takojsnji ukaz je izveden (za sprotni prikaz); snemanje se nadaljuje. */
  obIzvedenem: (izid: IzidUkaza) => void;
  /** Delni prepis med govorom, samo za prikaz (ne poslje se in ne gre v zapis). */
  obDelnem?: (besedilo: string) => void;
  /** Streznik je zaznal konec govora. */
  obKoncu: () => void;
  base64?: (b: Uint8Array) => string;
};

const b64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export function ustvariTok(v: Vrata): { dodaj: (f: Float32Array, hitrost: number) => void; ustavi: () => Promise<(IzidUkaza & { ostanek: Int16Array | null }) | null> } {
  let id: string | null = null;
  let aktiven = true;
  let zbiraj = true;
  let izveden: IzidUkaza | null = null;
  let vLetu = false;
  let st = 0;
  // ves zvok posnetka (snemanje je omejeno na 60 s; sekunda rezerve): streznikov »od« je indeks v tem polju
  const vse = new Int16Array(HITROST * (NAJDALJE_MS / 1000 + 1));
  let dolzina = 0;
  let poslano = 0;
  v.zacni().then((z) => {
    if (z.ok && aktiven) id = z.id;
    else if (z.ok) void v.koncaj(z.id).catch(() => undefined);
    else aktiven = zbiraj = false;
    poslji();
  }, () => { aktiven = zbiraj = false; });

  function poslji(): void {
    if (!aktiven || !id || vLetu || dolzina - poslano < KOS) return;
    const kos = vse.slice(poslano, Math.min(dolzina, poslano + NAJVEC));
    poslano += kos.length;
    vLetu = true;
    v.poslji(id, st++, (v.base64 ?? b64)(new Uint8Array(kos.buffer)))
      .then((r) => {
        vLetu = false;
        if (!aktiven) return;
        if (!r.ok) return void (aktiven = false);
        if (r.stanje === "konec") {
          aktiven = false;
          return v.obKoncu();
        }
        if (r.stanje === "izvedeno") {
          izveden = { uspeh: r.uspeh, sporocilo: r.sporocilo, od: r.od };
          v.obIzvedenem(izveden);
        }
        if (r.stanje === "poslusam" && r.delni) v.obDelnem?.(r.delni);
        poslji();
      }, () => { vLetu = false; aktiven = false; });
  }

  return {
    dodaj(f, hitrost) {
      if (!zbiraj) return;
      const i16 = vInt16(na16k(f, hitrost)).subarray(0, vse.length - dolzina);
      vse.set(i16, dolzina);
      dolzina += i16.length;
      poslji();
    },
    /** null = ukaza ni bilo: ves posnetek gre v obicajni prepis. Izid pride tudi, ce se je ukaz sprozil, ko je odgovor kosa se potoval. */
    async ustavi() {
      const seja = id;
      aktiven = zbiraj = false;
      id = null;
      const k = seja ? await v.koncaj(seja).catch(() => null) : null;
      // vec ukazov v posnetku: velja zadnji (najvecji od), sicer bi govor drugega ukaza sel se enkrat po obicajni poti
      const izid = k?.izveden && k.izveden.od >= (izveden?.od ?? 0) ? k.izveden : izveden;
      if (!izid) return null;
      const za = vse.slice(izid.od, dolzina);
      return { ...izid, ostanek: new Koncevalnik().dodaj(za).govor ? za : null };
    },
  };
}
