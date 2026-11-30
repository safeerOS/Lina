/**
 * NALOGA-97b (zunanji pregled, tocka 1): v zivi poti (Gemini Live) model govori naravnost v klic; prepis izhoda koda preveri sele,
 * ko pride, nato Twilio 'clear'. Ti preizkusi merijo, KOLIKO modelovega zvoka gre v klic, preden koda ustavi odgovor o ceni,
 * roku, garanciji ali dostavi. Brez omrezja: lazni Twilio in lazna seja Live; vsi podatki so izmisljeni. Komentarji brez sumnikov.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "./besedila.ts";
import { formaCatalog } from "./catalog.ts";
import { LiveMost, type LiveSporocilo, type NastavitveMosta, type OdvisnostiMosta, type TwilioVrata } from "./live/most.ts";

/** Stalni posnetek (koda) ima vse bajte 0x55; zvok modela (PCM tisina) postane mu-law 0xFF - tako locimo, kdo govori. */
const BAJT_POSNETKA = 0x55;
const MODEL_ZVOK = Buffer.alloc(19_200).toString("base64"); // 400 ms PCM 24 kHz

type Dogodek = { vrsta: "model" | "posnetek" | "clear" | "mark" | "drugo" };

function okolje() {
  const poslano: string[] = [];
  const dnevniki: string[] = [];
  const odgovori: string[] = [];
  const vrzeli: string[] = [];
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
      odgovor: async (_sid, b) => void odgovori.push(b),
      vrzel: async (v) => void vrzeli.push(v),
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
  const dogodki = (od: number): Dogodek[] =>
    poslano.slice(od).map((s) => {
      const m = JSON.parse(s) as { event: string; media?: { payload: string } };
      if (m.event === "media") return { vrsta: Buffer.from(m.media!.payload, "base64")[0] === BAJT_POSNETKA ? "posnetek" : "model" };
      if (m.event === "clear" || m.event === "mark") return { vrsta: m.event };
      return { vrsta: "drugo" };
    });
  return {
    most,
    poslano,
    dnevniki,
    odgovori,
    vrzeli,
    dogodki,
    live: (m: LiveSporocilo) => naLive?.(m),
    async zacni(): Promise<void> {
      most.naSporocilo(JSON.stringify({ event: "connected" }));
      most.naSporocilo(
        JSON.stringify({
          event: "start",
          start: {
            streamSid: "MZ970000000000000000000000000001",
            callSid: "CA97b0000000000000000000000000001",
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
/** Zvok modela, preden je bil izdan kakrsenkoli 'clear' (to klicatelj lahko slisi). */
const modelPredClear = (d: Dogodek[]): number => {
  const i = d.findIndex((x) => x.vrsta === "clear");
  return d.slice(0, i < 0 ? d.length : i).filter((x) => x.vrsta === "model").length;
};
const pocakajPosnetek = async (o: ReturnType<typeof okolje>, od: number) => {
  const rok = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
  while (!o.dogodki(od).some((x) => x.vrsta === "posnetek")) {
    if (Date.now() > rok) throw new Error("stalni posnetek ni prisel");
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe("NALOGA-97b: ziva pot - koliko modelovega govora o ceni/roku uide v klic", () => {
  it("znana meja (dokaz tocke 1): zvok, ki pride PRED prepisom v locenem sporocilu, gre v klic pred 'clear'", async () => {
    const o = okolje();
    await o.zacni();
    const od = o.poslano.length;
    o.live({ serverContent: zvok });
    o.live({ serverContent: { outputTranscription: { text: "Izdelava stane 120 evrov." } } });
    const d = o.dogodki(od);
    // Most posreduje zvok takoj (zvok.ts, naIzhodZvok); preverba je mogoca sele ob prepisu. Koliko od tega klicatelj slisi, je
    // odvisno od zamika prepisa pri pravem modelu (NI IZMERJENO) in od medpomnilnika Twilio.
    assert.ok(modelPredClear(d) > 0, "pricakovan je zvok modela pred clear (meja ostane, dokler zvok ni zadrzan)");
    assert.ok(o.dnevniki.includes("varovalka-znesek"));
  });

  it("isto sporocilo z zvokom in prepovedanim prepisom: NIC modelovega zvoka ne gre v klic (prepis se preveri pred zvokom)", async () => {
    const o = okolje();
    await o.zacni();
    const od = o.poslano.length;
    o.live({ serverContent: { ...zvok, outputTranscription: { text: "Vizitke bodo gotove v treh dneh." } } });
    await pocakajPosnetek(o, od);
    const d = o.dogodki(od);
    assert.equal(d.filter((x) => x.vrsta === "model").length, 0, `model je govoril: ${JSON.stringify(d)}`);
    assert.ok(o.dnevniki.includes("varovalka-rok"));
  });

});
