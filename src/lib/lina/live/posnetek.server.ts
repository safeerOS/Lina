import { preberiWavPosnetka, preberiWavPosnetka16, pripravljeniKljuci, zvokZaBesedilo } from "../glas.server.ts";
import { IZHODNA_FREKVENCA, IZHODNA_FREKVENCA_TELEFON } from "../glas.ts";
import { Prevzorcevalnik, pcmVBajte, pcmVMulaw, wavVPcm } from "./zvok.ts";

/** Rok sinteze stalnega stavka, ce posnetka se ni: pozdrav ob prvem klicu ne sme viseti (sinteza brez pretoka 3-9 s). */
export const ROK_SINTEZE_POSNETKA_MS = 8_000;

/**
 * Stalni stavek (pozdrav, odgovor varovalke, slovo ...) kot mu-law 8 kHz za Twilio. Vzame ze pripravljene stalne posnetke
 * Line (isti kot pot Gather, isti glas Kore); ce jih ni, jih poskusi sintetizirati. Null: posnetka ni (glas ni na voljo).
 */
export function posnetekMulaw(root: string): (besedilo: string) => Promise<Uint8Array | null> {
  return async (besedilo) => {
    const deli = await deliPosnetka(root, besedilo);
    if (!deli) return null;
    return zlepi(deli.map((pcm) => pcmVMulaw(pcm)));
  };
}

/**
 * Isti stalni posnetek kot PCM 16-bit little-endian 16 kHz za pot telefona (surov PCM, odlocitev L1 15. 11. 2026): brez mu-law
 * (ta ni potreben). Posnetki se shranjujejo pri 16 kHz za boljšo kakovost (ne 8 kHz -> 16 kHz upscale); ce 16-kHz
 * razlicice ni (star posnetek), se 8 kHz prevzorci na 16 kHz. Null: posnetka ni (potem Live ne sme zaceti).
 */
export function posnetekPcm16(root: string): (besedilo: string) => Promise<Uint8Array | null> {
  return async (besedilo) => {
    const deli = await deliPosnetka(root, besedilo, IZHODNA_FREKVENCA_TELEFON);
    if (!deli) return null;
    return zlepi(deli.map((pcm) => pcmVBajte(pcm)));
  };
}

function zlepi(deli: Uint8Array[]): Uint8Array {
  const skupaj = new Uint8Array(deli.reduce((vsota, d) => vsota + d.length, 0));
  let od = 0;
  for (const d of deli) {
    skupaj.set(d, od);
    od += d.length;
  }
  return skupaj;
}

/** Deli stalnega posnetka kot PCM na ciljni frekvenci (8 kHz za Twilio, 16 kHz za telefon; isti kljuci in sinteza z rokom za obe poti). */
async function deliPosnetka(root: string, besedilo: string, ciljnaFrekvenca = IZHODNA_FREKVENCA): Promise<Int16Array[] | null> {
  let kljuci = await pripravljeniKljuci(besedilo, root);
  if (!kljuci) {
    let casovnik: ReturnType<typeof setTimeout> | undefined;
    const rok = new Promise<null>((resolve) => {
      casovnik = setTimeout(() => resolve(null), ROK_SINTEZE_POSNETKA_MS);
    });
    try {
      const izid = await Promise.race([zvokZaBesedilo(besedilo, root), rok]);
      kljuci = izid && "kljuci" in izid ? izid.kljuci : null;
    } catch {
      kljuci = null;
    } finally {
      if (casovnik) clearTimeout(casovnik);
    }
  }
  if (!kljuci || kljuci.length === 0) return null;
  const deli: Int16Array[] = [];
  for (const kljuc of kljuci) {
    // Pot telefona najprej bere 16-kHz razlicico; ce ni (star posnetek), pade na 8 kHz in prevzorci.
    const wav =
      ciljnaFrekvenca === IZHODNA_FREKVENCA_TELEFON
        ? ((await preberiWavPosnetka16(root, kljuc)) ?? (await preberiWavPosnetka(root, kljuc)))
        : await preberiWavPosnetka(root, kljuc);
    const pcm = wav ? wavVPcm(wav) : null;
    if (!pcm) return null;
    if (pcm.frekvenca === ciljnaFrekvenca) {
      deli.push(pcm.pcm);
    } else if (ciljnaFrekvenca === IZHODNA_FREKVENCA_TELEFON && pcm.frekvenca === IZHODNA_FREKVENCA) {
      deli.push(new Prevzorcevalnik(IZHODNA_FREKVENCA, IZHODNA_FREKVENCA_TELEFON).process(pcm.pcm));
    } else {
      return null;
    }
  }
  return deli;
}
