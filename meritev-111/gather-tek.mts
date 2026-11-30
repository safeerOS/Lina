// NALOGA-111 (2b): tajnica, pot Gather na lokalnem laznem klicu (brez Twilia): podpisane zahteve, kot jih poslje Twilio, gredo
// v Linin handleVoiceRequest v istem procesu (zeton podpisa nakljucen, samo za ta tek). Po logiki orodja lina-g4k-meritev.py:
// cas od zahteve s SpeechResult do PRVE VSEBINE (odgovor z <Gather>/<Hangup> ali preusmeritev z od>0; vmesni »trenutek« je cakanje).
// Niso zajeti: Twiliova prepoznava govora in speechTimeout (tisina po govoru, ki jo Twilio pocaka PRED zahtevo), predvajanje.
import { randomBytes } from "node:crypto";
import { MAPA, pripravi, skrij, zahteve, zapisi } from "./skupno.mts";
import { handleVoiceRequest } from "../src/lib/lina/voice.server.ts";
import { twilioSignature } from "../src/lib/lina/twilio.server.ts";
import { loadLine, publishLine } from "../src/lib/lina/service.server.ts";
import { STAVEK } from "./live-stavek.mts";

const IZID = process.env.N111_IZID ?? "";
if (!IZID) throw new Error("manjka N111_IZID");
const N = Number(process.env.N111_PONOVITEV ?? 20);
const ZETON = randomBytes(16).toString("hex");
process.env.TWILIO_AUTH_TOKEN = ZETON;
const IZVOR = "http://127.0.0.1:8090";
const spi = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poslji(pot: string, polja: Record<string, string>): Promise<{ status: number; telo: string }> {
  const url = IZVOR + pot;
  const r = await handleVoiceRequest(
    new Request(url, { method: "POST", body: new URLSearchParams(polja), headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature(ZETON, url, polja) } }),
    MAPA,
  );
  return { status: r.status, telo: await r.text() };
}
const odXml = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
const poPoti = (u: string) => { const x = new URL(odXml(u.trim()), IZVOR); return x.pathname + x.search; };

const token = await pripravi();
// linija odprta kot pri lastniku: Lina jo odpre sele, ko so stalni stavki pripravljeni (glas Vertex); cakamo najvec 10 min
await publishLine({ open: true }, { token }, MAPA);
const tOdpri = performance.now();
while (!(await loadLine(MAPA)).open) {
  if (performance.now() - tOdpri > Number(process.env.N111_ROK_ODPRTJA_MS ?? 600_000)) throw new Error("linija se v roku ni odprla (priprava glasu)");
  await spi(2000);
}
console.log(skrij(`linija odprta po ${Math.round(performance.now() - tOdpri)} ms, zahtev med pripravo ${zahteve.length} (${[...new Set(zahteve.map((z) => z.status))].join(",")})`));

async function klic(ponovitev: number): Promise<void> {
  const osnova = { CallSid: `CAmeritev111g${ponovitev}x${Date.now()}`, From: "+38640000000", To: "+38615550900" };
  // 1) prihod klica: sledimo preusmeritvam do <Gather> (pozdrav)
  let pot = "/api/voice/incoming";
  let polja: Record<string, string> = { ...osnova };
  let telo = "";
  for (let s = 0; s < 12; s++) {
    const r = await poslji(pot, polja);
    telo = r.telo;
    if (r.status !== 200) { zapisi(IZID, { rok: "Gather", ponovitev, ok: false, napaka: `prihod ${r.status}`, telo: telo.slice(0, 300) }); return; }
    const red = /<Redirect[^>]*>([\s\S]*?)<\/Redirect>/.exec(telo);
    if (/<Gather/.test(telo) || !red) break;
    pot = poPoti(red[1]!); polja = { ...osnova };
    await spi(300);
  }
  const akcija = /<Gather[^>]*action="([^"]+)"/.exec(telo);
  if (!akcija) { zapisi(IZID, { rok: "Gather", ponovitev, ok: false, napaka: "ni Gather po prihodu", telo: telo.slice(0, 400) }); console.log(skrij(`Gather ${ponovitev} brez Gather: ${telo.slice(0, 200)}`)); return; }
  await spi(1500); // predpriprava tece v ozadju, kot v g4k (klicatelj poslusa pozdrav)
  // 2) obrat klicatelja
  pot = poPoti(akcija[1]!);
  polja = { ...osnova, SpeechResult: STAVEK, Confidence: "0.9" };
  const n0 = zahteve.length;
  const t0 = performance.now();
  let prva: number | null = null, skokov = 0, plays = 0, says = 0;
  for (;;) {
    const r = await poslji(pot, polja);
    telo = r.telo;
    if (r.status !== 200) { zapisi(IZID, { rok: "Gather", ponovitev, ok: false, napaka: `obrat ${r.status}` }); return; }
    plays += (telo.match(/<Play/g) ?? []).length;
    says += (telo.match(/<Say/g) ?? []).length; // <Say> = rezerva brez Lininega glasu (npr. po 429 sinteze)
    const red = /<Redirect[^>]*>([\s\S]*?)<\/Redirect>/.exec(telo);
    const od = red ? Number(new URL(odXml(red[1]!.trim()), IZVOR).searchParams.get("od") ?? 0) : 0;
    const vsebina = /<Gather|<Hangup/.test(telo) || (red !== null && od > 0);
    if (prva === null && vsebina) prva = performance.now() - t0;
    if (red && !/<Gather|<Hangup/.test(telo)) {
      if (++skokov > 10) break;
      pot = poPoti(red[1]!); polja = { ...osnova };
      continue;
    }
    break;
  }
  const polno = performance.now() - t0;
  zapisi(IZID, { rok: says ? "Gather-Say" : "Gather", ponovitev, ok: prva !== null, ms: prva === null ? null : Math.round(prva), polnoMs: Math.round(polno), skokov, plays, says, zahteve: zahteve.slice(n0).map((x) => `${x.gostitelj}:${x.status}:${Math.round(x.ms)}`), telo: telo.slice(0, 200) });
  console.log(skrij(`Gather ${ponovitev} prva=${prva === null ? "-" : Math.round(prva)}ms polno=${Math.round(polno)}ms skokov=${skokov} play=${plays}`));
  await poslji("/api/voice/status", { ...osnova, CallStatus: "completed" }).catch(() => null);
  // premor med klici (N111_PREMOR_KLICA ms): sinteza Gemini TTS ima mejo zahtev na minuto (429 -> rezerva <Say>)
  await spi(Number(process.env.N111_PREMOR_KLICA ?? 1000));
}

for (let p = 0; p <= N; p++) await klic(p); // p = 0 je ogrevanje
console.log("GATHER-KONEC");
// casovniki Line (ciscenje opravil, ogrevanje) drzijo proces odprt; meritev je koncana in zapisana
process.exit(0);
