/**
 * Pot telefona z govorom na tem računalniku (lastnik 11. 12. 2026): pozdrav z razkritjem UI -> klicatelj govori -> premor ->
 * prepis -> obstoječi obrat klica (zapis, pravila, varovalke) -> glas. Govor zazna Koncevalnik (prag nad šumom linije). Klicatelj lahko
 * Linin odgovor prekine z govorom; kar pove med razmišljanjem, se obdela po odgovoru. Pozdrav z razkritjem UI in slovo se ne prekineta.
 * shortcut: odmeva Lininega glasu v zvoku klica ne odšteva; če ga prava naprava pokaže, je potreben odštevalnik odmeva.
 */
import { randomBytes } from "node:crypto";
import type { PrikljucekTelefona, VrataTelefona } from "../glas-telefon.server.ts";
import { Koncevalnik } from "../glas-tok.ts";
import { razkrijeUI, razrezi16 } from "./pozdrav-telefon.ts";

const PREMOR_MS = 900;
const NAJMANJ_GOVORA_MS = 300;
/** Toliko govora brez premora PREKINITEV_PREMOR_MS prekine Linin odgovor; pokašljevanje in kratek »mhm« ga ne. */
const PREKINITEV_MS = 350;
const PREKINITEV_PREMOR_MS = 200;
/** Zvok pred zaznanim začetkom govora, da prva beseda ni odrezana. */
const PREDTEK_OKVIRJEV = 10;
const NAJDALJSI_IZREK_MS = 15_000;
export const NAJDALJSI_KLIC_MS = 5 * 60_000;
const BAJTOV_NA_MS = 32;
const OKVIR_MS = 20;
const OKVIR_BAJTOV = OKVIR_MS * BAJTOV_NA_MS;
const VMESNI_PO_MS = 2_500;

export type OdvisnostiLokalnega = {
  prepisi(pcm: Buffer): Promise<string>;
  govori(besedilo: string): Promise<Buffer>;
  pozdrav(): Promise<string>;
  zacetek(sid: string, od: string, pozdrav: string): Promise<unknown>;
  obrat(sid: string, od: string, besedilo: string): Promise<{ odgovor: string; koncano: boolean }>;
  konec(sid: string): Promise<unknown>;
  sprejem(sid: string, od?: string): Promise<string | null>;
  sprosti(sid: string): void;
  dnevnik?: (koda: string) => void;
};

type Klic = {
  sid: string;
  od: string;
  vrata: VrataTelefona;
  /** pozdrav: vhod ne šteje; poslusa: zbira izrek; razmislja: zbira za po odgovoru; govori: govor klicatelja prekine odgovor. */
  stanje: "pozdrav" | "poslusa" | "razmislja" | "govori";
  vad: Koncevalnik;
  /** Okvirji trenutnega izreka (pred govorom samo zadnjih PREDTEK_OKVIRJEV). */
  kosi: Buffer[];
  /** Govor med razmišljanjem, ki čaka na konec odgovora. */
  cakajoce: Buffer[];
  /** Konča čakanje na predvajanje v povej(). */
  prekini: (() => void) | null;
  zapisan: boolean;
  konec: boolean;
  casovniki: Set<ReturnType<typeof setTimeout>>;
};

export function prikljucekLokalni(o: OdvisnostiLokalnega): PrikljucekTelefona {
  let tekoci: Klic | null = null;
  const dnevnik = (koda: string) => o.dnevnik?.(koda);

  function koncaj(k: Klic, zapri: boolean): void {
    if (k.konec) return;
    k.konec = true;
    for (const c of k.casovniki) clearTimeout(c);
    if (tekoci === k) tekoci = null;
    if (k.zapisan) void o.konec(k.sid).catch(() => dnevnik("lokalni-konec-napaka"));
    o.sprosti(k.sid);
    if (zapri) {
      try {
        k.vrata.zapri();
      } catch {
        /* že zaprto */
      }
    }
  }

  const caso = (k: Klic, ms: number, f: () => void) => {
    const c = setTimeout(() => {
      k.casovniki.delete(c);
      f();
    }, ms);
    c.unref?.();
    k.casovniki.add(c);
  };

  /** Kar je klicatelj povedal med razmišljanjem, gre v čakajoče; zaznava začne nov izrek. */
  function shraniGovor(k: Klic): void {
    if (k.vad.stanje().govorMs >= NAJMANJ_GOVORA_MS) k.cakajoce = [...k.cakajoce, ...k.kosi].slice(-NAJDALJSI_IZREK_MS / OKVIR_MS);
    k.kosi = [];
    k.vad.novIzrek();
  }

  /** Pošlje glas in vrne, ko je po oceni predvajan ali ga je klicatelj prekinil (true). */
  async function povej(k: Klic, besedilo: string, prekinljivo = false): Promise<boolean> {
    const pcm = await o.govori(besedilo);
    if (k.konec) return false;
    if (prekinljivo) {
      shraniGovor(k);
      k.stanje = "govori";
    }
    for (const okvir of razrezi16(pcm)) k.vrata.posljiZvok(Buffer.from(okvir));
    // casovnik zunaj k.casovniki: koncaj() ga ne preklice, zato obljuba ne ostane viseti (pregled 12. 12., 2.9); traja najvec dolzino govora
    return new Promise<boolean>((resi) => {
      const c = setTimeout(() => { k.prekini = null; resi(false); }, pcm.length / BAJTOV_NA_MS);
      c.unref?.();
      if (prekinljivo) k.prekini = () => { clearTimeout(c); k.prekini = null; resi(true); };
    });
  }

  async function obdelaj(k: Klic, pcm: Buffer): Promise<void> {
    k.stanje = "razmislja";
    let prekinjen = false;
    try {
      const besedilo = (await o.prepisi(pcm)).trim();
      if (!besedilo || k.konec) return;
      const delo = o.obrat(k.sid, k.od, besedilo);
      let casovnik: ReturnType<typeof setTimeout> | undefined;
      const pocasi = await Promise.race([
        delo.then(() => false, () => false),
        new Promise<boolean>((resi) => { casovnik = setTimeout(() => resi(true), VMESNI_PO_MS); }),
      ]);
      clearTimeout(casovnik);
      // klicatelj ne sme misliti, da je zveza prekinjena
      if (pocasi && !k.konec) await povej(k, "Trenutek, prosim.").catch(() => dnevnik("lokalni-vmesni-napaka"));
      const r = await delo;
      if (k.konec) return;
      if (r.odgovor) prekinjen = await povej(k, r.odgovor, !r.koncano);
      if (r.koncano) koncaj(k, true);
    } catch {
      dnevnik("lokalni-obrat-napaka");
      // klicatelj ne sme slišati tišine; če odpove tudi glas, klic končamo
      prekinjen = await povej(k, "Oprostite, ta trenutek vas ne razumem. Prosim, ponovite.", true).catch(() => (koncaj(k, true), false));
    } finally {
      // ob prekinitvi zvok() že zbira nov izrek
      if (!prekinjen && !k.konec) poslusaj(k);
    }
  }

  /** Po odgovoru: govor, ki je čakal, se obdela; sicer Lina posluša (izrek, ki se je že začel, teče naprej). */
  function poslusaj(k: Klic): void {
    k.stanje = "poslusa";
    if (!k.cakajoce.length) return;
    if (k.vad.stanje().govor) {
      k.kosi = [...k.cakajoce, ...k.kosi];
      k.cakajoce = [];
      return;
    }
    const izrek = Buffer.concat(k.cakajoce);
    k.cakajoce = [];
    void obdelaj(k, izrek);
  }

  function okvir(k: Klic, b: Buffer): void {
    const s = k.vad.dodaj(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))));
    if (k.stanje === "pozdrav") {
      if (s.konec) k.vad.novIzrek();
      return;
    }
    k.kosi.push(b);
    if (!s.govor) {
      k.kosi = k.kosi.slice(-PREDTEK_OKVIRJEV);
      // ura izreka ne teče med tišino (Koncevalnik se po NAJDALJE_MS sicer ustavi)
      if (s.tihoMs > 0) k.vad.novIzrek();
      return;
    }
    if (k.stanje === "govori") {
      if (s.tihoMs >= PREKINITEV_PREMOR_MS) {
        k.kosi = k.kosi.slice(-PREDTEK_OKVIRJEV);
        k.vad.novIzrek();
      } else if (s.govorMs >= PREKINITEV_MS) {
        k.vrata.posljiClear();
        k.kosi = [...k.cakajoce, ...k.kosi];
        k.cakajoce = [];
        k.stanje = "poslusa";
        k.prekini?.();
      }
      return;
    }
    if (s.tihoMs < PREMOR_MS && k.kosi.length * OKVIR_MS < NAJDALJSI_IZREK_MS) return;
    if (k.stanje === "razmislja") return shraniGovor(k);
    const izrek = Buffer.concat(k.kosi);
    k.kosi = [];
    k.vad.novIzrek();
    if (s.govorMs >= NAJMANJ_GOVORA_MS) void obdelaj(k, izrek);
  }

  return {
    zacni(klic, vrata) {
      if (tekoci) {
        dnevnik("lokalni-dvojni-klic");
        vrata.zapri();
        return;
      }
      const k: Klic = { sid: `tel-${randomBytes(8).toString("hex")}`, od: klic.remoteNumber, vrata, stanje: "pozdrav", vad: new Koncevalnik(0), kosi: [], cakajoce: [], prekini: null, zapisan: false, konec: false, casovniki: new Set() };
      tekoci = k;
      void (async () => {
        if ((await o.sprejem(k.sid, k.od)) !== null) return koncaj(k, true);
        if (k.konec) return o.sprosti(k.sid);
        const pozdrav = await o.pozdrav();
        if (k.konec) return; // prekinitev med pripravo pozdrava: klica ne zapisemo
        // brez razkritja, da govori umetna inteligenca, klica ni
        if (!razkrijeUI(pozdrav)) return koncaj(k, true);
        caso(k, NAJDALJSI_KLIC_MS, () => koncaj(k, true));
        await o.zacetek(k.sid, k.od, pozdrav);
        k.zapisan = true;
        // odlozitev med zapisovanjem zacetka: koncaj() je tekel, ko zapisa se ni bilo, zato ga zakljucimo tu
        if (k.konec) return void o.konec(k.sid).catch(() => dnevnik("lokalni-konec-napaka"));
        await povej(k, pozdrav);
        k.vad.novIzrek();
        k.stanje = "poslusa";
      })().catch(() => {
        dnevnik("lokalni-zacetek-napaka");
        koncaj(k, true);
      });
    },
    zvok(pcm) {
      for (let i = 0; i < pcm.length; i += OKVIR_BAJTOV) {
        const k = tekoci;
        if (!k || k.konec) return;
        okvir(k, Buffer.from(pcm.subarray(i, i + OKVIR_BAJTOV)));
      }
    },
    ustavi() {
      if (tekoci) koncaj(tekoci, false);
    },
  };
}
