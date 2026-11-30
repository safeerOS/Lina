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
import { LiveMost, vprasanjeOTemiKode, type LiveSporocilo, type NastavitveMosta, type OdvisnostiMosta, type TwilioVrata } from "./live/most.ts";
import { vprasanjeORoku } from "./plast.ts";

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
            callSid: "C" + "A97b0000000000000000000000000001",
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

  for (const vprasanje of ["Koliko pa to stane?", "Kdaj bodo vizitke gotove?", "Koliko časa traja izdelava?", "Ali imate garancijo na to?", "Kako je z dostavo?", "Kolk cajta rabite za to?"]) {
    it(`klicatelj vprasa »${vprasanje}«: odgovor pove koda (stalni posnetek), modelov zvok ne gre v klic`, async () => {
      const o = okolje();
      await o.zacni();
      const od = o.poslano.length;
      o.live({ serverContent: { inputTranscription: { text: vprasanje } } });
      // Model odgovori brez prepisa izhoda (ali s prepisom, ki ga varovalka izhoda ne prepozna): zvok mora vseeno ostati zunaj.
      o.live({ serverContent: zvok });
      o.live({ serverContent: { ...zvok, outputTranscription: { text: "Na to vam bo odgovoril sodelavec." } } });
      await pocakajPosnetek(o, od);
      const d = o.dogodki(od);
      assert.equal(d.filter((x) => x.vrsta === "model").length, 0, `model je govoril: ${JSON.stringify(d)}`);
      assert.ok(o.dnevniki.includes("varovalka-vprasanje"), o.dnevniki.join(","));
      assert.deepEqual(o.vrzeli, [vprasanje]);
      // Naslednji obrat (klicatelj pove ime) model spet govori.
      o.live({ serverContent: { turnComplete: true } });
      const od2 = o.poslano.length;
      o.live({ serverContent: { inputTranscription: { text: "Miha Kranjc, podjetje Primer." } } });
      o.live({ serverContent: zvok });
      assert.ok(o.dogodki(od2).filter((x) => x.vrsta === "model").length > 0, "po zakljucenem obratu mora model spet govoriti");
    });
  }

  it("izjava roka ali kolicine ni vprasanje: model odgovori sam (zbiranje povprasevanja ostane)", async () => {
    const o = okolje();
    await o.zacni();
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: "Rabim petsto vizitk, rok je petek." } } });
    o.live({ serverContent: zvok });
    assert.ok(o.dogodki(od).filter((x) => x.vrsta === "model").length > 0);
    assert.ok(!o.dnevniki.some((k) => k.startsWith("varovalka")), o.dnevniki.join(","));
  });

  it("prepis vprasanja pride sele med modelovim govorom: koda ustavi preostanek odgovora takoj (clear)", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: zvok });
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: "Koliko stane?" } } });
    o.live({ serverContent: { turnComplete: true } });
    await pocakajPosnetek(o, od);
    const d = o.dogodki(od);
    assert.equal(d[0]?.vrsta, "clear", JSON.stringify(d));
    assert.ok(o.dnevniki.includes("varovalka-vprasanje"));
  });

  it("slepi pregled #1: prepis vprasanja sredi obrata, nato nov kos zvoka - kos NE gre za 'clear'", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: zvok });
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: "Koliko stane?" } } });
    o.live({ serverContent: zvok });
    await pocakajPosnetek(o, od);
    const d = o.dogodki(od);
    assert.equal(d[0]?.vrsta, "clear", JSON.stringify(d));
    assert.equal(d.filter((x) => x.vrsta === "model").length, 0, `model je govoril za clear: ${JSON.stringify(d)}`);
  });

  it("slepi pregled #2: vprasanje + izjava pred odgovorom modela - odgovor se vedno pove koda", async () => {
    const o = okolje();
    await o.zacni();
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: "Koliko bo stalo?" } } });
    await new Promise((r) => setTimeout(r, 0));
    o.most["zakljuciIzrek"](); // kot tik po 2,5 s tisine
    o.live({ serverContent: { inputTranscription: { text: "Ja, petsto vizitk." } } });
    o.live({ serverContent: zvok });
    await pocakajPosnetek(o, od);
    assert.equal(o.dogodki(od).filter((x) => x.vrsta === "model").length, 0);
  });

  it("vprasanje, na katerega model ni odgovoril z zvokom (konec obrata): naslednji obrat NI zaprt", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: { inputTranscription: { text: "Koliko stane?" } } });
    o.most["zakljuciIzrek"](); // izrek zakljucen (tik) PRED koncem obrata; obrat se konca brez zvoka modela
    o.live({ serverContent: { turnComplete: true } });
    const od = o.poslano.length;
    o.live({ serverContent: zvok });
    assert.ok(o.dogodki(od).filter((x) => x.vrsta === "model").length > 0);
    assert.ok(!o.dnevniki.includes("varovalka-vprasanje"), o.dnevniki.join(","));
  });

  it("drugi slepi pregled #3: razdrobljen prepis »Kdaj bodo« (zakljucen ob prvem zvoku) + »vizitke gotove?« - preostanek odgovora gre ven", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: { inputTranscription: { text: "Kdaj bodo" } } });
    o.live({ serverContent: zvok }); // »Kdaj bodo« sam ni vprasanje: ta kos gre (znana meja)
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: " vizitke gotove?" } } });
    o.live({ serverContent: zvok });
    await pocakajPosnetek(o, od);
    const d = o.dogodki(od);
    assert.equal(d[0]?.vrsta, "clear", JSON.stringify(d));
    assert.equal(d.filter((x) => x.vrsta === "model").length, 0, JSON.stringify(d));
  });

  it("rep vprasanja pride med zaprtim obratom in se zakljuci ob koncu obrata: naslednji obrat NI zaprt (svetovalec)", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: { inputTranscription: { text: "Koliko stane?" } } });
    o.live({ serverContent: zvok }); // zapora ob prvem kosu
    o.live({ serverContent: { inputTranscription: { text: "in kdaj bo gotovo" } } });
    o.live({ serverContent: { turnComplete: true } });
    const od = o.poslano.length;
    o.live({ serverContent: { inputTranscription: { text: "Miha Kranjc." } } });
    o.live({ serverContent: zvok });
    assert.ok(o.dogodki(od).filter((x) => x.vrsta === "model").length > 0, JSON.stringify(o.dogodki(od)));
    assert.equal(o.dnevniki.filter((k) => k === "varovalka-vprasanje").length, 1, o.dnevniki.join(","));
  });
  it("CodeRabbit 97b: »Koliko stane?« brez zakljucka izreka, nato konec obrata brez zvoka - NASLEDNJI model ni zaprt", async () => {
    const o = okolje();
    await o.zacni();
    o.live({ serverContent: { inputTranscription: { text: "Koliko stane?" } } });
    o.live({ serverContent: { turnComplete: true } }); // izrek se zakljuci sele tu, po konec-obrata ciscenju
    const od = o.poslano.length;
    o.live({ serverContent: zvok });
    assert.ok(o.dogodki(od).filter((x) => x.vrsta === "model").length > 0, JSON.stringify(o.dogodki(od)));
    assert.ok(!o.dnevniki.includes("varovalka-vprasanje"), o.dnevniki.join(","));
  });

  it("CodeRabbit 97b: »Kako hitro lahko govorite?« ni vprasanje o roku, »Kako hitro bodo vizitke gotove?« je", () => {
    assert.equal(vprasanjeORoku("Kako hitro lahko govorite?"), false);
    assert.equal(vprasanjeOTemiKode("Kako hitro lahko govorite?"), false);
    assert.equal(vprasanjeORoku("Kako hitro bodo vizitke gotove?"), true);
  });
});

describe("NALOGA-97b: prepoznava vprasanja o temi, ki jo pove koda", () => {
  it("vprasanja o ceni, roku, garanciji, dostavi (tudi oblike STT)", () => {
    for (const v of [
      "Koliko stane sto vizitk?",
      "kolk je to",
      "kdaj bo narejeno",
      "do kdaj bi lahko dobil",
      "v kolikem času to naredite",
      "kako hitro bi bilo gotovo",
      "kok cajta traja",
      "ali je garancija",
      "ali dostavite tudi v Maribor",
      // zgresitve iz slepega pregleda #6
      "kolko časa traja",
      "koliko dni traja",
      "koliko traja izdelava",
      "v koliko dneh",
      "kako dolgo traja",
      "kdaj ga lahko dvignem",
      "kdaj lahko pričakujem",
      "ali bo gotovo do petka",
      "kdaj lahko pridem po vizitke",
      "kolk cajta rabite za to",
      // zgresitve iz drugega slepega pregleda
      "kako dolgo to traja",
      "kdaj lahko pridemo po izdelke",
      "ali bo do petka gotovo",
      "ali boste do petka naredili",
      "kakšen je rok",
      "kdaj bi bilo to lahko narejeno",
    ])
      assert.equal(vprasanjeOTemiKode(v), true, v);
  });
  it("obicajni izreki pri zbiranju povprasevanja niso vprasanja o temi", () => {
    for (const v of [
      "Miha Kranjc",
      "Podjetje Primer d.o.o.",
      "Rabim petsto vizitk.",
      "Do petka bi rabil.",
      "Rok je naslednji teden.",
      "Ja, potrjujem.",
      "Sporočite direktorju, naj me pokliče.",
      "Kdaj bo direktor dosegljiv?",
      "Hvala, nasvidenje.",
      // lazni zadetki iz slepega pregleda #6 (izjava roka)
      "kdaj? do konca meseca",
      "ne vem kdaj ga rabim do konca tedna",
      "Kako dolgo ste danes odprti?",
      // delovni cas odgovori model iz podatkov podjetja (svetovalec)
      "Do kdaj ste odprti?",
      "Koliko časa ste še odprti?",
      "Kdaj lahko pridem?",
      "Kdaj ste odprti?",
      // kolicina pri zbiranju povprasevanja (drugi slepi pregled)
      "Ne vem še, koliko bi jih rabil.",
      "koliko bi jih rabil, mogoče petsto",
      "koliko boste imeli ljudi",
    ])
      assert.equal(vprasanjeOTemiKode(v), false, v);
  });
  it("vprasanjeORoku: izjava roka ni vprasanje", () => {
    assert.equal(vprasanjeORoku("rabim do petka"), false);
    assert.equal(vprasanjeORoku("kdaj bo gotovo?"), true);
  });
});
