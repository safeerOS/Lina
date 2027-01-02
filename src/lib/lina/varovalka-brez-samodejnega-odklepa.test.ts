/**
 * 3/2 (celotni pregled 2027-01-01): varovalka mostu se po 20 s NI VEč sama odklene sredi obrata — časovnik
 * ROK_ZAPORE_VAROVALKE_MS je odstranjen; blokada traja do turnComplete (naKonecObrata) ali prekinitve (naPrekinitev).
 * Brez popravka časovnik odklene po 20 s in ostanek prepovedanega odgovora (cena/rok/obljuba) pride do klicatelja.
 * Enako okolje kot naloga-97b: lazen Twilio in lazna seja Live; vsi podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { t } from "./besedila.ts";
import { formaCatalog } from "./catalog.ts";
import { LiveMost, type LiveSporocilo, type NastavitveMosta, type OdvisnostiMosta, type TwilioVrata } from "./live/most.ts";

const BAJT_POSNETKA = 0x55;
const MODEL_ZVOK = Buffer.alloc(19_200).toString("base64"); // 400 ms PCM 24 kHz

function okolje() {
  const poslano: string[] = [];
  const dnevniki: string[] = [];
  let naLive: ((m: LiveSporocilo) => void) | null = null;
  const twilio: TwilioVrata = { poslji: (b) => void poslano.push(b), zapri: () => undefined };
  const nast: NastavitveMosta = {
    setup: { setup: { model: "test" } },
    katalog: formaCatalog(),
    pozdrav: "Dober dan, tukaj Lina, pomocnica z umetno inteligenco.",
    temaOdgovor: t("temaPrivzeto"),
    oprostilo: t("oprostiteSlovo"),
    najdaljsiMinut: null,
  };
  const odv: OdvisnostiMosta = {
    porabiZeton: () => ({ izid: "ok", from: "+38640000097" }),
    nalozi: async () => nast,
    odpriLive: async (p) => {
      naLive = p.onSporocilo;
      return { poslji: () => undefined, zapri: () => undefined };
    },
    zapisnik: {
      zacni: async () => undefined,
      izrek: async () => undefined,
      odgovor: async () => undefined,
      vrzel: async () => undefined,
      cas: async () => null,
      povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }),
      zakljuci: async () => undefined,
    },
    zasedenost: { osvezi: () => undefined, sprosti: () => undefined },
    posnetek: async () => new Uint8Array(800).fill(BAJT_POSNETKA),
    tikMs: 10_000,
    dnevnik: (k) => void dnevniki.push(k),
  };
  const most = new LiveMost(twilio, odv);
  const dogodki = (od: number): ("model" | "posnetek" | "clear" | "mark" | "drugo")[] =>
    poslano.slice(od).map((s) => {
      const m = JSON.parse(s) as { event: string; media?: { payload: string } };
      if (m.event === "media") return Buffer.from(m.media!.payload, "base64")[0] === BAJT_POSNETKA ? "posnetek" : "model";
      if (m.event === "clear" || m.event === "mark") return m.event;
      return "drugo";
    });
  return {
    most,
    poslano,
    dnevniki,
    dogodki,
    live: (m: LiveSporocilo) => naLive?.(m),
    async zacni(): Promise<void> {
      most.naSporocilo(JSON.stringify({ event: "connected" }));
      most.naSporocilo(
        JSON.stringify({
          event: "start",
          start: {
            streamSid: "MZ320000000000000000000000000001",
            callSid: "C" + "A32000000000000000000000000001",
            mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 },
            customParameters: { zeton: "z" },
          },
        }),
      );
      const rok = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
      while (!naLive) {
        if (Date.now() > rok) throw new Error("Live se ni odprl");
        await new Promise((r) => setTimeout(r, 5));
      }
      naLive!({ setupComplete: {} });
    },
  };
}

const zvok = { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: MODEL_ZVOK } }] } };
const pocakajPosnetek = async (o: ReturnType<typeof okolje>, od: number) => {
  const rok = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
  while (!o.dogodki(od).includes("posnetek")) {
    if (Date.now() > rok) throw new Error("stalni posnetek ni prisel");
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe("3/2: varovalka brez samodejnega odklepa", () => {
  it("blokada po varovalki trze tudi po starih 20 s; odpre jo samo konec obrata", async () => {
    const o = okolje();
    await o.zacni();
    const od = o.poslano.length;
    // Prepovedan izhod (rok) v istem sporočilu: prepis se preverja pred zvokom, varovalka takoj.
    o.live({ serverContent: { ...zvok, outputTranscription: { text: "Vizitke bodo gotove v treh dneh." } } });
    await pocakajPosnetek(o, od);
    assert.ok(o.dnevniki.includes("varovalka-rok"), o.dnevniki.join(","));
    // Obrat se ne konca (turnComplete manjka) in klicatelj ne prekine: blokada mora ostati, tudi po 20 s.
    await new Promise((r) => setTimeout(r, 21_000));
    const od2 = o.poslano.length;
    o.live({ serverContent: zvok });
    assert.equal(o.dogodki(od2).filter((x) => x === "model").length, 0, "ostanek prepovedanega odgovora je ušel do klicatelja");
    // Konec obrata odpre varovalko: naslednji obrat se ponovno govori.
    o.live({ serverContent: { turnComplete: true } });
    const od3 = o.poslano.length;
    o.live({ serverContent: zvok });
    assert.ok(o.dogodki(od3).filter((x) => x === "model").length > 0, "po koncu obrata model spet govori");
  });
});