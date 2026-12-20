/**
 * Lina v hrupni tiskarni (naloga 24. 11. 2026, meritev zvok-hrup-1510): konec govora asistentke v hrupu, nizja obcutljivost zacetka govora v Live, mikrofon ohrani NS/AEC tudi na rezervni poti.
 * Signali so sinteticni (zvok-sinteticno.ts + udarci tiskarne); to NI pravi govor. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { brnenje, nakljucni, sinteticniGovor, ventilator } from "./zvok-sinteticno.ts";
import { PRAG_GOVORA_RMS, ZaznavaGovora, omejitveMikrofona, smePoslusatiNaprej, krogZanke, NAJVEC_PRAZNIH_KROGOV } from "./zvok-mikrofon.ts";
import { setupLive } from "./live/navodilo.ts";

const FS = 8000;
const TISINA_MS = 1_600;

/** Udarci tiskarne: kratki izbruhi suma (30 ms, upad 6 ms) vsakih ~0,4 s, vsak deseti glasnejsi. */
function udarci(n: number, seme = 5): Float64Array {
  const r = nakljucni(seme);
  const x = new Float64Array(n);
  for (let t = 0.2; t * FS < n; t += 0.35 + 0.1 * r()) {
    const i = Math.floor(t * FS);
    const a = r() < 0.1 ? 6 : 2.5;
    for (let k = 0; k < 0.03 * FS && i + k < n; k++) x[i + k] = a * (r() * 2 - 1) * Math.exp(-k / (0.006 * FS));
  }
  return x;
}

/** 0,5 s hruma, 2 s govora, 6 s hruma; hrup (brnenje + ventilator + udarci) zmesan na dani SNR glede na govor. Vrne float -1..1. */
function posnetek(snrDb: number | null, sekundGovora = 2): { x: Float32Array; konecGovoraS: number } {
  const pred = FS / 2;
  const dolzinaGovora = FS * sekundGovora;
  const n = pred + dolzinaGovora + FS * 6;
  const g = new Float64Array(n);
  const sg = sinteticniGovor(dolzinaGovora);
  for (let i = 0; i < dolzinaGovora; i++) g[pred + i] = (sg[i] as number) / 32768;
  let zadnji = pred;
  for (let i = pred; i < pred + dolzinaGovora; i++) if (Math.abs(g[i] as number) > 1e-4) zadnji = i;
  const konecGovoraS = (zadnji + 1) / FS;
  const x = new Float32Array(n);
  if (snrDb === null) {
    // "cisto" = tihi prostor (-70 dBFS): pravi mikrofon sredi govora ne da samih nicel
    const r = nakljucni(9);
    for (let i = 0; i < n; i++) x[i] = (g[i] as number) + (r() * 2 - 1) * 5.5e-4;
    return { x, konecGovoraS };
  }
  const b = brnenje(n);
  const v = ventilator(n);
  const u = udarci(n);
  const h = new Float64Array(n);
  const rms = (a: ArrayLike<number>, od = 0, do_ = a.length) => {
    let s = 0;
    for (let i = od; i < do_; i++) s += (a[i] as number) ** 2;
    return Math.sqrt(s / (do_ - od));
  };
  const rb = rms(b), rv = rms(v), ru = rms(u);
  for (let i = 0; i < n; i++) h[i] = (b[i] as number) / rb + (v[i] as number) / rv + (u[i] as number) / ru;
  const k = (rms(g, pred, pred + dolzinaGovora) / rms(h)) * 10 ** (-snrDb / 20);
  for (let i = 0; i < n; i++) x[i] = Math.max(-1, Math.min(1, (g[i] as number) + (h[i] as number) * k));
  return { x, konecGovoraS };
}

/** Kot pogovor.tsx: okno 32 ms vsakih ~16,7 ms, pravilo »1,6 s tisine po prvem govoru«; vrne cas konca v s ali null. */
function konec(x: Float32Array, jeGovor: (okno: Float32Array, casMs: number) => boolean, hz = 60): number | null {
  const okno = 256;
  let govoril = false;
  let tihoOd = -1;
  for (let i = okno; i <= x.length; i += Math.round(FS / hz)) {
    const casMs = (i / FS) * 1000;
    if (jeGovor(x.subarray(i - okno, i), casMs)) {
      govoril = true;
      tihoOd = -1;
    } else if (govoril) {
      if (tihoOd < 0) tihoOd = casMs;
      if (casMs - tihoOd > TISINA_MS) return casMs / 1000;
    }
  }
  return null;
}

const staroPravilo = (o: Float32Array) => Math.sqrt(o.reduce((s, v) => s + v * v, 0) / o.length) > PRAG_GOVORA_RMS;

describe("konec govora asistentke v hrupu tiskarne", () => {
  it("negativni dokaz: stalni prag RMS se pri 0 dB v 6 s ne konca", () => {
    const { x } = posnetek(0);
    assert.equal(konec(x, staroPravilo), null);
  });

  for (const snr of [null, 10, 5, 0]) {
    it(`nova zaznava konca: ${snr === null ? "cisto" : `${snr} dB`} - konec 1,6 do 2,6 s po koncu govora, nikoli prej`, () => {
      const { x, konecGovoraS } = posnetek(snr);
      const z = new ZaznavaGovora(FS);
      const k = konec(x, (o, t) => z.okvir(o, t));
      assert.ok(k !== null, "brez konca");
      assert.ok(k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
    });
  }

  // ZNANA OMEJITEV (24. 11. 2026): pri 0 dB se dolg neprekinjen stavek lahko prekine (Linini stavki pri 0 dB in 30 Hz: 4 od 20; Silero 0).
  it("dolg stavek (8 s) pri 0 dB: konec sele po govoru", { todo: "znana omejitev zaznave brez modela pri 0 dB; glej POROCILO.md" }, () => {
    const { x, konecGovoraS } = posnetek(0, 8);
    const z = new ZaznavaGovora(FS);
    const k = konec(x, (o, t) => z.okvir(o, t));
    assert.ok(k !== null && k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
  });

  it("samo hrup (udarci, brnenje, ventilator) ni govor", () => {
    const { x } = posnetek(0);
    const z = new ZaznavaGovora(FS);
    let govora = 0;
    // prvih 0,5 s je samo hrup; nato preskocimo govor in gledamo zadnje 4 s
    for (let i = 256; i <= x.length; i += 133) {
      const govor = z.okvir(x.subarray(i - 256, i), (i / FS) * 1000);
      if (govor && (i < FS / 2 || i > x.length - FS * 4)) govora += 1;
    }
    assert.equal(govora, 0);
  });

  it("digitalne nicle na zacetku toka ne postavijo suma na 0: sobni sum po njih ni govor", () => {
    const z = new ZaznavaGovora(48000);
    const r = nakljucni(3);
    let govora = 0;
    for (let t = 0; t < 3000; t += 17) {
      const o = new Float32Array(1024);
      // nicle, nato 100 ms postopnega vklopa (RMS -95 do -82 dBFS, kot posnetki meritve), nato sobni sum -40 dBFS
      const a = t < 400 ? 0 : t < 500 ? 10 ** ((-90 + ((t - 400) / 100) * 13) / 20) : 0.02;
      for (let i = 0; i < o.length; i++) o[i] = (r() * 2 - 1) * a;
      if (z.okvir(o, t)) govora += 1;
    }
    assert.equal(govora, 0);
  });

  it("digitalna tisina in prazen okvir nista govor (brez deljenja z 0)", () => {
    const z = new ZaznavaGovora(48000);
    for (let t = 0; t < 2000; t += 17) assert.equal(z.okvir(new Float32Array(1024), t), false);
    assert.equal(z.okvir(new Float32Array(0), 2100), false);
  });
});

/**
 * Glasba v ozadju (lastnik 20. 12. 2026: »lociti mora med glasbo v ozadju in tem, kar pove uporabnik«). Sinteticna glasba: akordi, ki
 * se menjajo vsakih 0,5 s, z udarci (ovojnica) in posteljo suma; govor je dano stevilo dB nad glasbo. To NI prava glasba.
 */
function glasba(n: number, seme = 21): Float64Array {
  const r = nakljucni(seme);
  const akordi = [[262, 330, 392, 523], [294, 370, 440, 587], [220, 277, 330, 440], [349, 440, 523, 698]];
  const sum = ventilator(n, seme + 1);
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    const akord = akordi[Math.floor(t / 0.5) % akordi.length] as number[];
    const udarec = 0.55 + 0.45 * Math.exp(-(t % 0.5) / 0.12); // udarec na zacetku vsake dobe
    let v = 0;
    for (const f of akord) v += Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * 2 * f * t) + 0.25 * Math.sin(2 * Math.PI * 3 * f * t);
    x[i] = v * udarec + (sum[i] as number) * 1.5 + (r() * 2 - 1) * 0.3;
  }
  return x;
}

/** sekundPred glasbe, 2 s govora nadDb nad glasbo, 6 s glasbe; glasba na ravenGlasbe (RMS). Brez govora: nadDb = null. */
function zGlasbo(nadDb: number | null, ravenGlasbe = 0.05, sekundPred = 1, sekundGovora = 2): { x: Float32Array; konecGovoraS: number } {
  const pred = FS * sekundPred;
  const dolzinaGovora = FS * sekundGovora;
  const n = pred + dolzinaGovora + FS * 6;
  const m = glasba(n);
  let sm = 0;
  for (const v of m) sm += v * v;
  const km = ravenGlasbe / Math.sqrt(sm / n);
  const sg = sinteticniGovor(dolzinaGovora);
  let ss = 0;
  for (const v of sg) ss += v * v;
  const kg = nadDb === null ? 0 : (ravenGlasbe * 10 ** (nadDb / 20)) / Math.sqrt(ss / dolzinaGovora);
  const x = new Float32Array(n);
  let zadnji = pred;
  for (let i = 0; i < n; i++) {
    const g = i >= pred && i < pred + dolzinaGovora ? (sg[i - pred] as number) * kg : 0;
    if (Math.abs(g) > 1e-4) zadnji = i;
    x[i] = Math.max(-1, Math.min(1, (m[i] as number) * km + g));
  }
  return { x, konecGovoraS: (zadnji + 1) / FS };
}

describe("konec govora ob glasbi v ozadju", () => {
  for (const raven of [0.02, 0.05, 0.12]) {
    it(`sama glasba (RMS ${raven}) ni govor: posnetek pade na obstojeco mejo »brez govora«`, () => {
      const { x } = zGlasbo(null, raven);
      const z = new ZaznavaGovora(FS);
      let govora = 0;
      for (let i = 256; i <= x.length; i += 133) if (z.okvir(x.subarray(i - 256, i), (i / FS) * 1000)) govora += 1;
      assert.equal(govora, 0);
    });
  }
  for (const [nadDb, raven] of [[12, 0.05], [15, 0.05], [12, 0.12], [15, 0.02]] as const) {
    it(`govor ${nadDb} dB nad glasbo (RMS ${raven}): konec 1,6 do 2,6 s po koncu govora, glasba ga ne zadrzi`, () => {
      const { x, konecGovoraS } = zGlasbo(nadDb, raven);
      const z = new ZaznavaGovora(FS);
      const k = konec(x, (o, t) => z.okvir(o, t));
      assert.ok(k !== null, "brez konca");
      assert.ok(k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
    });
  }
  // pregled 2 (20. 12. 2026): govor v PRVEM odseku ne sme postati strop ozadja (lastnik zacne govoriti takoj ob kliku)
  it("tihi prostor, govor od t=0: se vedno govor in konec 1,6 do 2,6 s po koncu govora", () => {
    const { x, konecGovoraS } = posnetek(null);
    const odZacetka = x.subarray(FS / 2 - 80); // posnetek se zacne 10 ms pred prvim zlogom
    const z = new ZaznavaGovora(FS);
    const k = konec(odZacetka, (o, t) => z.okvir(o, t));
    const konecG = konecGovoraS - (FS / 2 - 80) / FS;
    assert.ok(k !== null && k > konecG + 1.5 && k < konecG + 2.6, `konec ${k} s, govor do ${konecG} s`);
  });
  it("govor takoj po vklopu (0,35 s glasbe pred njim): ozadje iz prvega odseka zadosca", () => {
    const { x, konecGovoraS } = zGlasbo(15, 0.05, 0.35);
    const z = new ZaznavaGovora(FS);
    const k = konec(x, (o, t) => z.okvir(o, t));
    assert.ok(k !== null && k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
  });
});

/** Sama glasba 20 s (RMS 0,05) brez govora: do casa odS je utisana na predDb (null = tihi prostor -70 dBFS), nato polna. */
function glasbaSSkokom(predDb: number | null, odS: number): Float32Array {
  const n = FS * 20;
  const m = glasba(n);
  let sm = 0;
  for (const v of m) sm += v * v;
  const km = 0.05 / Math.sqrt(sm / n);
  const r = nakljucni(9);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i >= odS * FS ? 1 : predDb === null ? 0 : 10 ** (predDb / 20);
    x[i] = (m[i] as number) * km * k + (r() * 2 - 1) * 5.5e-4;
  }
  return x;
}

/** Sam hrup tiskarne (brnenje + ventilator + udarci, vsak z RMS 1, vsota na dani RMS), brez govora. */
function hrupTiskarne(sekund: number, raven: number): Float32Array {
  const n = FS * sekund;
  const deli = [brnenje(n), ventilator(n), udarci(n)].map((a) => {
    let s = 0;
    for (const v of a) s += v * v;
    return { a, k: 1 / Math.sqrt(s / n) };
  });
  const h = new Float64Array(n);
  let s = 0;
  for (let i = 0; i < n; i++) {
    for (const d of deli) h[i] = (h[i] as number) + (d.a[i] as number) * d.k;
    s += (h[i] as number) ** 2;
  }
  const k = raven / Math.sqrt(s / n);
  return Float32Array.from(h, (v) => Math.max(-1, Math.min(1, v * k)));
}

/** Okvirji, ki jih zaznava oznaci za govor (casi v s), pri dani hitrosti izrisa. */
function govorniOkvirji(x: Float32Array, hz = 60): number[] {
  const z = new ZaznavaGovora(FS);
  const casi: number[] = [];
  for (let i = 256; i <= x.length; i += Math.round(FS / hz)) if (z.okvir(x.subarray(i - 256, i), (i / FS) * 1000)) casi.push(i / FS);
  return casi;
}

describe("pregled 3 (20. 12. 2026): prvi odsek, skok glasbe, govor malo nad glasbo, hitrost izrisa", () => {
  // posnetek se zacne SREDI govora (prekinjanje z govorom): govor v prvem odseku ne sme ostati strop ozadja
  for (const zamikS of [0, 0.8, 1.2, 2.0]) {
    it(`tihi prostor, 10 s govora, posnetek se zacne ${zamikS} s v govor: konec 1,6 do 2,6 s po koncu govora`, () => {
      const { x, konecGovoraS } = posnetek(null, 10);
      const od = FS / 2 + zamikS * FS;
      const z = new ZaznavaGovora(FS);
      const k = konec(x.subarray(od), (o, t) => z.okvir(o, t));
      const konecG = konecGovoraS - od / FS;
      assert.ok(k !== null && k > konecG + 1.5 && k < konecG + 2.6, `konec ${k} s, govor do ${konecG} s`);
    });
  }
  for (const sekund of [2, 10]) {
    it(`tiskarna 10 dB, ${sekund} s govora od t=0: govor je zaznan in konec je 1,6 do 2,6 s po koncu govora`, () => {
      const { x, konecGovoraS } = posnetek(10, sekund);
      const z = new ZaznavaGovora(FS);
      const k = konec(x.subarray(FS / 2), (o, t) => z.okvir(o, t));
      const konecG = konecGovoraS - 0.5;
      assert.ok(k !== null && k > konecG + 1.5 && k < konecG + 2.6, `konec ${k} s, govor do ${konecG} s`);
    });
  }
  // NI POPRAVLJENO v zaznavi (pregled 3; poskusa sta opisana v glavi zvok-mikrofon.ts): skok je v tem posnetku »govor«
  const NAJDLJE_SKOK_S = 2;
  const todoSkok = { todo: "znana omejitev: glasba, ki naraste ali se zacne med posnetkom, je do konca posnetka »govor«" };
  for (const [ime, predDb, odS] of [["+6 dB pri 6 s", -6, 6], ["+10 dB pri 6 s", -10, 6], ["zacetek v tihem prostoru pri 3 s", null, 3]] as const) {
    it(`sama glasba, ${ime}: govor najvec ${NAJDLJE_SKOK_S} s po skoku, potem nikoli vec`, todoSkok, () => {
      const casi = govorniOkvirji(glasbaSSkokom(predDb, odS));
      const pred = casi.filter((t) => t < odS);
      const pozni = casi.filter((t) => t > odS + NAJDLJE_SKOK_S);
      assert.deepEqual([pred.length, pozni.length], [0, 0], `govor pred skokom ${pred.length}, pozneje ${pozni.length} (prvi ${pozni[0]} s, zadnji ${pozni.at(-1)} s)`);
    });
  }
  // +6 dB NI POPRAVLJENO: popravek (odseki 1,6 s po govoru niso ozadje) je pri sami glasbi s skokom +3 dB dal 24 govornih okvirjev namesto 1
  for (const nadDb of [6, 9]) {
    it(`12 s govora ${nadDb} dB nad glasbo: govor si ne dvigne stropa, konec 1,6 do 2,6 s po koncu govora`, nadDb < 9 ? { todo: "znana omejitev: govor manj kot 9 dB nad glasbo si sam dviga strop" } : {}, () => {
      const { x, konecGovoraS } = zGlasbo(nadDb, 0.05, 1, 12);
      const z = new ZaznavaGovora(FS);
      const k = konec(x, (o, t) => z.okvir(o, t));
      assert.ok(k !== null && k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
    });
  }
  for (const hz of [30, 75, 100, 120, 144, 165]) {
    it(`sam hrup tiskarne 20 s (RMS 0,05) pri ${hz} Hz izrisa ni govor`, () => {
      assert.deepEqual(govorniOkvirji(hrupTiskarne(20, 0.05), hz), []);
    });
    it(`sama glasba pri ${hz} Hz izrisa ni govor`, () => {
      assert.deepEqual(govorniOkvirji(zGlasbo(null).x, hz), []);
    });
  }
  for (const hz of [30, 120, 144]) {
    for (const snr of [null, 10]) {
      it(`konec govora pri ${hz} Hz izrisa (${snr === null ? "cisto" : `${snr} dB`}): 1,6 do 2,6 s po koncu govora`, () => {
        const { x, konecGovoraS } = posnetek(snr);
        const z = new ZaznavaGovora(FS);
        const k = konec(x, (o, t) => z.okvir(o, t), hz);
        assert.ok(k !== null && k > konecGovoraS + 1.5 && k < konecGovoraS + 2.6, `konec ${k} s, govor do ${konecGovoraS} s`);
      });
    }
  }
  it("okvir prej kot 15 ms po prejsnjem vrne zadnji izid in ne spremeni stanja", () => {
    const { x } = posnetek(null);
    const a = new ZaznavaGovora(FS);
    const b = new ZaznavaGovora(FS);
    for (let i = 256; i <= x.length; i += 133) {
      const t = (i / FS) * 1000;
      const izid = a.okvir(x.subarray(i - 256, i), t);
      assert.equal(b.okvir(x.subarray(i - 256, i), t), izid);
      // vmesni klic (120 Hz) s cisto drugim zvokom: izid enak, stanje nedotaknjeno
      assert.equal(b.okvir(new Float32Array(256).fill(0.9), t + 8), izid);
    }
  });
});

/**
 * Posnetki po dolzinaS z zacetkom vsakih 0,37 s (2960 vzorcev, ni veckratnik koraka okvirjev: spreminja se tudi faza okvirjev) iz
 * enega dolgega signala BREZ govora; vsak ima novo zaznavo in cas od 0, kot posnetek v zanki. Vrne, v koliko posnetkih je »govor«.
 */
function lazniPosnetki(x: Float32Array, hz: number, dolzinaS = 8): { lazni: number; vseh: number; najvecOkvirjev: number; prvi: string } {
  const izid = { lazni: 0, vseh: 0, najvecOkvirjev: 0, prvi: "" };
  for (let od = 0; od + dolzinaS * FS <= x.length; od += Math.round(0.37 * FS)) {
    const g = govorniOkvirji(x.subarray(od, od + dolzinaS * FS), hz).length;
    izid.vseh += 1;
    if (g === 0) continue;
    izid.lazni += 1;
    izid.najvecOkvirjev = Math.max(izid.najvecOkvirjev, g);
    izid.prvi ||= `zacetek ${(od / FS).toFixed(2)} s = ${g} okvirjev`;
  }
  return izid;
}

/** Glasba s premori (staccato, bobni, govorjeni radio): akord 0,2 s, premor 0,3 s do suma sobe (-70 dBFS); RMS 0,05. Sinteticno. */
function glasbaSPremori(sekund: number): Float32Array {
  const n = FS * sekund;
  const m = glasba(n);
  let s = 0;
  for (let i = 0; i < n; i++) {
    if ((i / FS) % 0.5 >= 0.2) m[i] = 0;
    s += (m[i] as number) ** 2;
  }
  const k = 0.05 / Math.sqrt(s / n);
  const r = nakljucni(9);
  return Float32Array.from(m, (v) => v * k + (r() * 2 - 1) * 5.5e-4);
}

describe("pregled delte 2 (20. 12. 2026): zacetek posnetka kjerkoli v signalu, ne samo pri t=0", () => {
  const opis = (i: ReturnType<typeof lazniPosnetki>) => `»govor« v ${i.lazni} od ${i.vseh} posnetkov, najvec ${i.najvecOkvirjev} okvirjev (${i.prvi})`;
  for (const hz of [60, 30]) {
    // NI POPRAVLJENO v zaznavi: NEPREKINJENO_MS 110 da tu 0, a odreze kratek zlog v tihem prostoru (preizkus spodaj, glava zvok-mikrofon.ts)
    it(`sam hrup tiskarne (RMS 0,05), 8-s posnetki z zacetkom vsakih 0,37 s, ${hz} Hz: v nobenem ni govora`, { todo: "znana omejitev: glasnejsi udarec tiskarne da v delu posnetkov 1 do 2 govorna okvirja" }, () => {
      const i = lazniPosnetki(hrupTiskarne(60, 0.05), hz);
      assert.equal(i.lazni, 0, opis(i));
    });
    // NI POPRAVLJENO (glava zvok-mikrofon.ts): prvi 2 s ima strop ozadja samo del akordov, nov akord je nad njim
    it(`sama glasba (RMS 0,05), 8-s posnetki z zacetkom vsakih 0,37 s, ${hz} Hz: v nobenem ni govora`, { todo: "znana omejitev: glasba je v delu posnetkov »govor«, odvisno od zacetka glede na takt" }, () => {
      const i = lazniPosnetki(zGlasbo(null, 0.05, 1, 23).x, hz);
      assert.equal(i.lazni, 0, opis(i));
    });
    // NI POPRAVLJENO, enako kot pred glasbenim stropom: odsek z vrzelmi ni ozadje, stropa ni, velja staro pravilo
    it(`glasba s premori (akord 0,2 s, premor 0,3 s), ${hz} Hz: ni govor`, { todo: "znana omejitev: glasba s premori nikoli ne postane ozadje" }, () => {
      const i = lazniPosnetki(glasbaSPremori(16), hz);
      assert.equal(i.lazni, 0, opis(i));
    });
  }
  // varovalo pred »popravkom« tiskarne z daljsim NEPREKINJENO_MS: pri 110 ms je ta zlog zaznan samo v 24 od 40 faz (pri 30 Hz 0 od 40)
  it("kratek zlog (150 ms, RMS 0,02) v tihem prostoru je govor v vseh 40 fazah zacetka (60 Hz)", () => {
    const sg = sinteticniGovor(FS);
    const dn = 0.15 * FS;
    const zlog = Float64Array.from({ length: dn }, (_v, i) => (sg[i] as number) * Math.min(1, (dn - i) / 240)); // 30 ms upada
    const k = 0.02 / Math.sqrt(zlog.reduce((a, v) => a + v * v, 0) / dn);
    let zaznan = 0;
    for (let f = 0; f < 40; f++) {
      const r = nakljucni(9 + f);
      const od = FS + f * 37; // 1 s suma sobe, nato zlog, skupaj 4 s
      const x = Float32Array.from({ length: FS * 4 }, (_v, i) => (r() * 2 - 1) * 5.5e-4 + (i >= od && i < od + dn ? (zlog[i - od] as number) * k : 0));
      if (govorniOkvirji(x).length > 0) zaznan += 1;
    }
    assert.equal(zaznan, 40);
  });
});

describe("zanka poslusanja ima mejo tudi brez »Zmanjsanja hrupa« (pregled 3)", () => {
  // pravilo »v zanki vedno zaznava« je eno samo: zZaznavoGovora (components/lina2/zanka-poslusanja.ts, preizkus zanka-poslusanja.test.ts)
  it("posledica: glasba nad starim pragom RMS 0,035 je s staro potjo »govor«, z zaznavo zanke prazen krog", () => {
    const { x } = zGlasbo(null, 0.12);
    assert.ok(konec(x, staroPravilo) === null, "staro pravilo: govor brez konca");
    let stari = 0;
    for (let i = 256; i <= x.length; i += 133) if (staroPravilo(x.subarray(i - 256, i))) stari += 1;
    assert.ok(stari > 100);
    const z = new ZaznavaGovora(FS);
    let govoril = false;
    for (let i = 256; i <= x.length; i += 133) if (z.okvir(x.subarray(i - 256, i), (i / FS) * 1000)) govoril = true;
    assert.deepEqual(krogZanke(govoril, 2), { prepisi: false, prazniZapored: 3, naprej: false });
  });
});

describe("mikrofon: rezervna pot ohrani NS/AEC, AGC izrecno", () => {
  it("privzeta naprava in izbrana naprava imata iste obdelave", () => {
    assert.deepEqual(omejitveMikrofona(), { echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    assert.deepEqual(omejitveMikrofona("abc"), { echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: { exact: "abc" } });
  });
});

describe("Live: nizja obcutljivost zacetka govora za stikalom", () => {
  const osnova = { projekt: "p", sistemsko: "s" };
  it("vklopljeno: realtimeInputConfig.automaticActivityDetection.startOfSpeechSensitivity = START_SENSITIVITY_LOW (kot telefon)", () => {
    const s = setupLive({ ...osnova, zmanjsanjeHrupa: true }) as { setup: Record<string, unknown> };
    assert.deepEqual(s.setup.realtimeInputConfig, { automaticActivityDetection: { startOfSpeechSensitivity: "START_SENSITIVITY_LOW" } });
  });
  it("izklopljeno ali brez nastavitve: setup enak kot prej (brez realtimeInputConfig)", () => {
    assert.deepEqual(setupLive({ ...osnova, zmanjsanjeHrupa: false }), setupLive(osnova));
    assert.equal("realtimeInputConfig" in (setupLive(osnova) as { setup: object }).setup, false);
  });
});

describe("poslusaj neprekinjeno: samo za stikalom, v vidnem oknu, odprti plosci in ko Lina ne dela", () => {
  const da = { neprekinjeno: true, okno: "visible", odprto: true, zasedeno: false };
  it("vklopljeno in vse prosto: poslusa naprej", () => assert.equal(smePoslusatiNaprej(da), true));
  it("izklopljeno stikalo, skrito okno, zaprta plosca ali delo v teku: ne poslusa", () => {
    assert.equal(smePoslusatiNaprej({ ...da, neprekinjeno: false }), false);
    assert.equal(smePoslusatiNaprej({ ...da, okno: "hidden" }), false);
    assert.equal(smePoslusatiNaprej({ ...da, odprto: false }), false);
    assert.equal(smePoslusatiNaprej({ ...da, zasedeno: true }), false);
  });
});

/**
 * Vrstni red v zacniSnemanje (izvor pogovor.tsx): varovalo zaklepa in nacina Naloge je PRED setAktivno(true) in pred ponastavitvijo
 * »zavrzi«. Vsak iskani niz mora obstajati: indexOf -1 bi bil sicer »pred« vsem (pregled delte 2: stara trditev je bila prazna).
 */
function zaklepNajprej(izvor: string): void {
  const mesto = (v: string, niz: string) => {
    const i = v.indexOf(niz);
    assert.ok(i >= 0, `v pogovor.tsx ni vec: ${niz}`);
    return i;
  };
  const zacni = izvor.slice(mesto(izvor, "async function zacniSnemanje("));
  const zaklep = mesto(zacni, "if (zaklepMikrofona.current.zaseden || !smeSnemati(nacinRef.current)) return;");
  assert.ok(zaklep < mesto(zacni, "setAktivno(true);"), "zaklep pred setAktivno(true)");
  assert.ok(zaklep < mesto(zacni, "zavrziPosnetek.current = false;"), "zaklep pred ponastavitvijo »zavrzi«");
}

describe("zanka poslusanja: prazen posnetek se ne poslje, tri prazni zapored jo koncajo (pregled 2, 20. 12. 2026)", () => {
  it("govor: prepis in stevec na 0", () => assert.deepEqual(krogZanke(true, 2), { prepisi: true, prazniZapored: 0, naprej: false }));
  it("brez govora (glasba, hrup): brez prepisa, poslusa znova, po treh konec", () => {
    assert.equal(NAJVEC_PRAZNIH_KROGOV, 3);
    assert.deepEqual(krogZanke(false, 0), { prepisi: false, prazniZapored: 1, naprej: true });
    assert.deepEqual(krogZanke(false, 1), { prepisi: false, prazniZapored: 2, naprej: true });
    assert.deepEqual(krogZanke(false, 2), { prepisi: false, prazniZapored: 3, naprej: false });
  });
  it("zaklepNajprej pade, ko varovala ni, ko je za setAktivno(true) ali ko je brez nacina Naloge", () => {
    const varovalo = "if (zaklepMikrofona.current.zaseden || !smeSnemati(nacinRef.current)) return;";
    const prav = `async function zacniSnemanje(samodejno) {\n${varovalo}\nsetAktivno(true);\nzavrziPosnetek.current = false;\n}`;
    zaklepNajprej(prav);
    assert.throws(() => zaklepNajprej(prav.replace(varovalo, "")), /ni vec/);
    assert.throws(() => zaklepNajprej(prav.replace(varovalo, "if (zaklepMikrofona.current.zaseden) return;")), /ni vec/);
    assert.throws(() => zaklepNajprej(`async function zacniSnemanje(samodejno) {\nsetAktivno(true);\n${varovalo}\nzavrziPosnetek.current = false;\n}`), /pred setAktivno/);
    assert.throws(() => zaklepNajprej(`async function zacniSnemanje(samodejno) {\nzavrziPosnetek.current = false;\n${varovalo}\nsetAktivno(true);\n}`), /pred ponastavitvijo/);
    assert.throws(() => zaklepNajprej(prav.replace("async function zacniSnemanje(", "async function snemaj(")), /ni vec/);
  });
  // .tsx se v node:test ne izvede: vezava v pogovor.tsx se preveri v izvoru
  it("pogovor.tsx: zaklep pred ponastavitvijo, nadaljevanje po padcu cakanja, skrito okno zavrze samodejni posnetek, konec je tih", () => {
    const v = readFileSync(new URL("../../components/lina2/pogovor.tsx", import.meta.url), "utf8");
    zaklepNajprej(v);
    assert.match(v, /else if \(glasovno\) naprejPoOdgovoru\.current = true;/);
    assert.match(v, /if \(caka \|\| !naprejPoOdgovoru\.current\) return;\s*\n\s*naprejPoOdgovoru\.current = false;\s*\n\s*poslusajNaprej\(\);/);
    assert.match(v, /if \(samodejniPosnetek\.current && zaklepMikrofona\.current\.zaseden\) \{\s*\n\s*zavrziPosnetek\.current = true;\s*\n\s*snemanje\.current\?\.ustavi\(\);/);
    assert.match(v, /document\.addEventListener\("visibilitychange", obSkritju\);\s*\n\s*return \(\) => document\.removeEventListener\("visibilitychange", obSkritju\);/);
    const prazen = v.slice(v.indexOf("} else if (vZanki && !govoril) {"), v.indexOf("} else if (!govoril && !slisno) {"));
    assert.ok(prazen.length > 0 && prazen.includes("setNamig(t2(") && prazen.includes('"mikZankaKonec"') && !prazen.includes("setNapaka") && !prazen.includes("prepisFn"));
  });
});
