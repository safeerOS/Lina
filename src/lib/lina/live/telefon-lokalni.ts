/**
 * Pot telefona z govorom na tem računalniku (lastnik 11. 12. 2026): pozdrav z razkritjem UI -> klicatelj govori -> premor ->
 * prepis -> obstoječi obrat klica (zapis, pravila, varovalke) -> glas. Medtem ko Lina govori ali razmišlja, vhod ne šteje.
 * shortcut: konec govora po fiksnem pragu glasnosti; ob hrupni liniji zamenjati z zaznavo govora (VAD).
 */
import { randomBytes } from "node:crypto";
import type { PrikljucekTelefona, VrataTelefona } from "../glas-telefon.server.ts";
import { razkrijeUI, razrezi16 } from "./pozdrav-telefon.ts";

const PRAG = 500;
const PREMOR_MS = 900;
const NAJMANJ_GOVORA_MS = 300;
const NAJDALJSI_IZREK_MS = 15_000;
export const NAJDALJSI_KLIC_MS = 5 * 60_000;
const BAJTOV_NA_MS = 32;
const VMESNI_PO_MS = 2_500;

export type OdvisnostiLokalnega = {
  prepisi(pcm: Buffer): Promise<string>;
  govori(besedilo: string): Promise<Buffer>;
  pozdrav(): Promise<string>;
  zacetek(sid: string, od: string, pozdrav: string): Promise<unknown>;
  obrat(sid: string, od: string, besedilo: string): Promise<{ odgovor: string; koncano: boolean }>;
  konec(sid: string): Promise<unknown>;
  sprejem(sid: string): Promise<string | null>;
  sprosti(sid: string): void;
  dnevnik?: (koda: string) => void;
};

type Klic = {
  sid: string;
  od: string;
  vrata: VrataTelefona;
  kosi: Buffer[];
  govorMs: number;
  tisinaMs: number;
  zaseden: boolean;
  zapisan: boolean;
  konec: boolean;
  casovniki: Set<ReturnType<typeof setTimeout>>;
};

function glasnost(pcm: Buffer): number {
  const n = pcm.length >> 1;
  let s = 0;
  for (let i = 0; i < n; i++) s += pcm.readInt16LE(i * 2) ** 2;
  return n ? Math.sqrt(s / n) : 0;
}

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

  /** Pošlje glas in vrne, ko je po oceni predvajan. */
  async function povej(k: Klic, besedilo: string): Promise<void> {
    const pcm = await o.govori(besedilo);
    if (k.konec) return;
    for (const okvir of razrezi16(pcm)) k.vrata.posljiZvok(Buffer.from(okvir));
    // casovnik zunaj k.casovniki: koncaj() ga ne preklice, zato obljuba ne ostane viseti (pregled 12. 12., 2.9); traja najvec dolzino govora
    await new Promise<void>((resi) => { const c = setTimeout(resi, pcm.length / BAJTOV_NA_MS); c.unref?.(); });
  }

  async function obdelaj(k: Klic, pcm: Buffer): Promise<void> {
    k.zaseden = true;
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
      if (r.odgovor) await povej(k, r.odgovor);
      if (r.koncano) koncaj(k, true);
    } catch {
      dnevnik("lokalni-obrat-napaka");
      // klicatelj ne sme slišati tišine; če odpove tudi glas, klic končamo
      await povej(k, "Oprostite, ta trenutek vas ne razumem. Prosim, ponovite.").catch(() => koncaj(k, true));
    } finally {
      k.zaseden = false;
    }
  }

  return {
    zacni(klic, vrata) {
      if (tekoci) {
        dnevnik("lokalni-dvojni-klic");
        vrata.zapri();
        return;
      }
      const k: Klic = { sid: `tel-${randomBytes(8).toString("hex")}`, od: klic.remoteNumber, vrata, kosi: [], govorMs: 0, tisinaMs: 0, zaseden: true, zapisan: false, konec: false, casovniki: new Set() };
      tekoci = k;
      void (async () => {
        if ((await o.sprejem(k.sid)) !== null) return koncaj(k, true);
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
        k.zaseden = false;
      })().catch(() => {
        dnevnik("lokalni-zacetek-napaka");
        koncaj(k, true);
      });
    },
    zvok(pcm) {
      const k = tekoci;
      if (!k || k.konec || k.zaseden) return;
      const ms = pcm.length / BAJTOV_NA_MS;
      const glasno = glasnost(pcm) > PRAG;
      if (!glasno && !k.kosi.length) return;
      k.kosi.push(Buffer.from(pcm));
      if (glasno) {
        k.govorMs += ms;
        k.tisinaMs = 0;
      } else k.tisinaMs += ms;
      const dolzina = k.govorMs + k.tisinaMs;
      if (k.tisinaMs < PREMOR_MS && dolzina < NAJDALJSI_IZREK_MS) return;
      const izrek = Buffer.concat(k.kosi);
      const govora = k.govorMs;
      k.kosi = [];
      k.govorMs = 0;
      k.tisinaMs = 0;
      if (govora >= NAJMANJ_GOVORA_MS) void obdelaj(k, izrek);
    },
    ustavi() {
      if (tekoci) koncaj(tekoci, false);
    },
  };
}
