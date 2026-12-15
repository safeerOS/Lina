/** 0.2.46 narek v tuje polje: lupina (main.js) klice te funkcije z executeJavaScript; besedilo prilepi lupina sama. */
import { narekFn, urediOznacenoFn } from "@/lib/lina/functions.ts";
import { kodiraj, odpriMikrofon } from "./pogovor.tsx";

type Okno = Window & { __linaUrediOznaceno?: (ukaz: string, oznaceno: string) => Promise<unknown>; __linaNarekZacni?: () => Promise<boolean>; __linaNarekKoncaj?: () => Promise<unknown>; __linaNarekZavrzi?: () => void };

export function namestiMostNareka(): () => void {
  const w = window as Okno;
  let snemalnik: MediaRecorder | null = null;
  let kosi: Blob[] = [];
  const zapri = () => {
    clearTimeout(rok);
    snemalnik?.stream.getTracks().forEach((s) => s.stop());
    snemalnik = null;
    kosi = [];
  };
  let odpiram = false;
  // pozabljen narek: mikrofon se sam zapre (lupina ima svoj rok in uporabnika obvesti)
  const NAJDALJSI_NAREK_MS = 60_000;
  let rok: ReturnType<typeof setTimeout> | undefined;
  w.__linaNarekZacni = async () => {
    if (snemalnik || odpiram) return Boolean(snemalnik);
    odpiram = true;
    let tok: MediaStream | null = null;
    try {
      tok = await odpriMikrofon();
      if (!odpiram) {
        // zavrzeno med odpiranjem: mikrofon takoj zapri
        tok.getTracks().forEach((s) => s.stop());
        return false;
      }
      snemalnik = new MediaRecorder(tok);
      kosi = [];
      snemalnik.ondataavailable = (e) => kosi.push(e.data);
      snemalnik.start();
      rok = setTimeout(() => w.__linaNarekZavrzi?.(), NAJDALJSI_NAREK_MS + 5_000);
      return true;
    } catch {
      tok?.getTracks().forEach((s) => s.stop());
      zapri();
      return false;
    } finally {
      odpiram = false;
    }
  };
  w.__linaNarekKoncaj = async () => {
    const r = snemalnik;
    if (!r) return { ok: false, sporocilo: "Narek ni tekel." };
    let blob: Blob;
    try {
      const konec = new Promise((v) => (r.onstop = v));
      r.stop();
      await konec;
      blob = new Blob(kosi, { type: r.mimeType });
    } catch {
      return { ok: false, sporocilo: "Narek ni uspel." };
    } finally {
      zapri();
    }
    try {
      return await narekFn({ data: { zvok: await kodiraj(blob), mime: blob.type } });
    } catch {
      return { ok: false, sporocilo: "Narek ni uspel." };
    }
  };
  w.__linaUrediOznaceno = (ukaz, oznaceno) => urediOznacenoFn({ data: { ukaz, oznaceno } }).catch(() => ({ ok: false, sporocilo: "Urejanje ni uspelo." }));
  w.__linaNarekZavrzi = () => {
    odpiram = false;
    if (snemalnik?.state === "recording") snemalnik.stop();
    zapri();
  };
  return () => {
    w.__linaNarekZavrzi?.();
    delete w.__linaNarekZacni;
    delete w.__linaNarekKoncaj;
    delete w.__linaNarekZavrzi;
    delete w.__linaUrediOznaceno;
  };
}
