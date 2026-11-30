// NALOGA-111 (2b): tajnica, pot Live na lokalnem laznem klicu (brez Twilia, brez pravih klicateljev). Linin LiveMost s PRAVIMI
// odvisnostmi (pravaOdvisnost: Vertex Live, Linin glas za pozdrav), na strani Twilio lazen odjemalec: zvok klicatelja (stavek, ki ga
// sintetizira Linin glas, mu-law 8 kHz) gre v okvirjih po 20 ms v realnem casu, nato tisina; oznake (mark) vrne po predvajanju.
// TTFT = od zadnjega okvirja govora do prvega okvirja Lininega odgovora. Twilio (omrezje, kodek) in prepoznava niso zajeti.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { MAPA, pripravi, skrij, zahteve, zapisi } from "./skupno.mts";
import { pravaOdvisnost } from "../src/lib/lina/live/vstop.server.ts";
import { LiveMost } from "../src/lib/lina/live/most.ts";
import { izdajZetonLive } from "../src/lib/lina/live/zeton.ts";
import { posnetekMulaw } from "../src/lib/lina/live/posnetek.server.ts";

const IZID = process.env.N111_IZID ?? "";
if (!IZID) throw new Error("manjka N111_IZID");
const N = Number(process.env.N111_PONOVITEV ?? 20);
import { STAVEK } from "./live-stavek.mts";
const OKVIR = 160; // 20 ms mu-law 8 kHz
const TISINA = new Uint8Array(OKVIR).fill(0xff);
const spi = (ms: number) => new Promise((r) => setTimeout(r, ms));

await pripravi();
mkdirSync(MAPA, { recursive: true });
const govor = await posnetekMulaw(MAPA)(STAVEK);
if (!govor) throw new Error("sinteza stavka klicatelja ni uspela (glas Vertex)");
console.log(`stavek klicatelja: ${govor.length} B = ${Math.round(govor.length / 8)} ms`);

async function klic(ponovitev: number): Promise<void> {
  const dnevnik: string[] = [];
  let konecVrste = 0; // kdaj lazni Twilio konca predvajati, kar je ze dobil
  let prviOdgovor = 0, zadnjiOdgovor = 0, okvirjevOdgovora = 0, okvirjevPozdrava = 0;
  let konecGovora = 0;
  let zaprto = "";
  const posljiMost: Array<(s: string) => void> = [];
  /** Bajti izhoda Line po polsekundnih oknih od zacetka klica (za pregled, kaj je pozdrav in kaj odgovor). */
  const casovnica = new Map<number, number>();
  const tZacetek = performance.now();
  const vrata = {
    poslji(besedilo: string) {
      const d = JSON.parse(besedilo) as { event: string; media?: { payload: string }; mark?: { name: string } };
      const zdaj = performance.now();
      if (d.event === "media") {
        const n = Buffer.from(d.media!.payload, "base64").length;
        const k = Math.floor((zdaj - tZacetek) / 500) * 500;
        casovnica.set(k, (casovnica.get(k) ?? 0) + n);
        konecVrste = Math.max(konecVrste, zdaj) + n / 8;
        if (konecGovora && zdaj > konecGovora) {
          if (!prviOdgovor) prviOdgovor = zdaj;
          zadnjiOdgovor = zdaj;
          okvirjevOdgovora++;
        } else okvirjevPozdrava++;
      } else if (d.event === "mark") {
        const ime = d.mark!.name;
        setTimeout(() => posljiMost[0]?.(JSON.stringify({ event: "mark", streamSid: "MZmeritev111", mark: { name: ime } })), Math.max(0, konecVrste - zdaj));
      } else if (d.event === "clear") konecVrste = zdaj;
    },
    zapri(koda?: number, razlog?: string) { zaprto = `${koda ?? ""} ${razlog ?? ""}`; },
  };
  const odv = pravaOdvisnost(MAPA, { osvezi() {}, sprosti() {} }, (k) => dnevnik.push(k));
  const most = new LiveMost(vrata, odv, "clientContent");
  posljiMost[0] = (s) => most.naSporocilo(s);
  const sid = `CAmeritev111${ponovitev}x${Date.now()}`;
  const zeton = izdajZetonLive(sid, Date.now(), "+38640000000");
  most.cakajStart();
  most.naSporocilo(JSON.stringify({ event: "connected", protocol: "Call", version: "1.0.0" }));
  most.naSporocilo(JSON.stringify({ event: "start", streamSid: "MZmeritev111", start: { streamSid: "MZmeritev111", callSid: sid, mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton } } }));
  const media = (okvir: Uint8Array, i: number) => most.naSporocilo(JSON.stringify({ event: "media", streamSid: "MZmeritev111", media: { track: "inbound", chunk: String(i), payload: Buffer.from(okvir).toString("base64") } }));
  // okvirji v realnem casu (cilj na absolutno uro, brez lezenja setInterval)
  let i = 0;
  const t0 = performance.now();
  const naslednji = async () => { i++; const cilj = t0 + i * 20; const z = cilj - performance.now(); if (z > 0) await spi(z); };
  // 1) tisina, dokler pozdrav ni odigran (najvec 20 s): prvi okvir pozdrava + vrsta izpraznjena + 600 ms
  while (performance.now() - t0 < 30_000 && !zaprto) {
    media(TISINA, i);
    await naslednji();
    const izhodZadnji = Math.max(0, ...[...casovnica.keys()]) + tZacetek + 500;
    if (okvirjevPozdrava > 0 && performance.now() > konecVrste + 600 && performance.now() - izhodZadnji > 1500) break;
  }
  const pozdravMs = Math.round(performance.now() - t0);
  // 2) govor klicatelja
  for (let o = 0; o + OKVIR <= govor.length && !zaprto; o += OKVIR) { media(govor.subarray(o, o + OKVIR), i); await naslednji(); }
  konecGovora = performance.now();
  // 3) tisina do odgovora + 3 s mirovanja (najvec 15 s)
  while (!zaprto && performance.now() - konecGovora < 15_000) {
    media(TISINA, i);
    await naslednji();
    if (prviOdgovor && performance.now() > konecVrste + 800 && performance.now() - zadnjiOdgovor > 3000) break;
  }
  most.naSporocilo(JSON.stringify({ event: "stop", streamSid: "MZmeritev111", stop: { callSid: sid } }));
  await spi(500);
  most.naOdklop();
  const ttft = prviOdgovor ? Math.round(prviOdgovor - konecGovora) : null;
  zapisi(IZID, { rok: "Live", ponovitev, ok: ttft !== null, ms: ttft, odgovorMs: Math.round(okvirjevOdgovora * 20), pozdravMs, okvirjevPozdrava, zaprto, dnevnik: dnevnik.slice(0, 40), konecGovoraMs: Math.round(konecGovora - tZacetek), casovnica: [...casovnica.entries()] });
  console.log(skrij(`Live ${ponovitev} ttft=${ttft}ms odgovor=${okvirjevOdgovora * 20}ms pozdrav=${pozdravMs}ms zaprto=${zaprto} dn=${dnevnik.slice(0, 12).join(",")}`));
}

for (let p = 0; p <= N; p++) await klic(p); // p = 0 je ogrevanje
console.log(`LIVE-KONEC zahtev=${zahteve.length}`);
void path;
