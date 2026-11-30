/**
 * Razclenjevanje in gradnja sporocil Twilio Media Streams (WebSocket JSON).
 * Cista logika brez omrezja in diska; ob napaki vrne samo kodo razloga (nikoli vsebine sporocila).
 */

/** Najvecje sporocilo Twilio v bajtih (16 KiB). */
export const MEJA_SPOROCILA_TWILIO = 16384;

/** Veljaven identifikator Twilio (streamSid, callSid). */
export const SID = /^[A-Za-z0-9_-]{3,64}$/;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const NAJVEC_BASE64 = Math.ceil(MEJA_SPOROCILA_TWILIO / 3) + 4;
const NAJVEC_ZVOK_BAJTOV = 4096;

/** Podatki zacetka toka iz sporocila Twilio `start`. */
export type TwilioStartPodatki = {
  streamSid: string;
  callSid: string;
  zeton: string;
};

/** Razbrani dohodni dogodek Twilio Media Streams (`connected` | `start` | `media` | `stop` | `mark` | `dtmf`). */
export type DogodekTwilio =
  | { event: "connected" }
  | { event: "stop" }
  | { event: "dtmf" }
  | { event: "mark"; ime: string }
  | { event: "start"; start: TwilioStartPodatki }
  | { event: "media"; zvok: Uint8Array; sled: string };

/** Koda zavrnitve neveljavnega sporocila Twilio (brez vsebine sporocila za varen dnevnik). */
export type RazlogNapakeTwilio = "prevelik" | "oblika" | "format" | "dogodek";

/** Izid razclenjevanja enega sporocila Twilio Media Streams. */
export type IzidTwilio =
  | { ok: true; dogodek: DogodekTwilio }
  | { ok: false; razlog: RazlogNapakeTwilio };

/** Odhodna sporocila Twilio Media Streams (`media` | `mark` | `clear`). */
export type TwilioIzhodMedia = {
  event: "media";
  streamSid: string;
  media: { payload: string };
};

export type TwilioIzhodMark = {
  event: "mark";
  streamSid: string;
  mark: { name: string };
};

export type TwilioIzhodClear = {
  event: "clear";
  streamSid: string;
};

export type TwilioIzhodSporocilo = TwilioIzhodMedia | TwilioIzhodMark | TwilioIzhodClear;

function jeObjekt(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Preveri, ali je vrednost niz z najvec `najvec` znaki. */
export function jeNiz(v: unknown, najvec: number): v is string {
  return typeof v === "string" && v.length <= najvec;
}

/** Razbere eno sporocilo Twilio. Napaka vrne samo razlog (koda), nikoli vsebine. */
export function razberiTwilio(surovo: string | Uint8Array): IzidTwilio {
  const velikost = typeof surovo === "string" ? Buffer.byteLength(surovo, "utf8") : surovo.byteLength;
  if (velikost > MEJA_SPOROCILA_TWILIO) {
    return { ok: false, razlog: "prevelik" };
  }
  let obj: unknown;
  try {
    const besedilo =
      typeof surovo === "string"
        ? surovo
        : Buffer.from(surovo.buffer, surovo.byteOffset, surovo.byteLength).toString("utf8");
    obj = JSON.parse(besedilo);
  } catch {
    return { ok: false, razlog: "oblika" };
  }
  if (!jeObjekt(obj)) {
    return { ok: false, razlog: "oblika" };
  }

  switch (obj.event) {
    case "connected":
      return { ok: true, dogodek: { event: "connected" } };
    case "stop":
      return { ok: true, dogodek: { event: "stop" } };
    case "dtmf":
      return { ok: true, dogodek: { event: "dtmf" } };
    case "mark": {
      const mark = obj.mark;
      if (!jeObjekt(mark) || !jeNiz(mark.name, 80)) {
        return { ok: false, razlog: "oblika" };
      }
      return {
        ok: true,
        dogodek: { event: "mark", ime: mark.name },
      };
    }
    case "start": {
      const start = obj.start;
      if (!jeObjekt(start)) {
        return { ok: false, razlog: "oblika" };
      }
      const streamSid = start.streamSid ?? obj.streamSid;
      if (!jeNiz(streamSid, 64) || !SID.test(streamSid)) {
        return { ok: false, razlog: "oblika" };
      }
      if (!jeNiz(start.callSid, 64) || !SID.test(start.callSid)) {
        return { ok: false, razlog: "oblika" };
      }
      const format = start.mediaFormat;
      if (!jeObjekt(format) || format.encoding !== "audio/x-mulaw" || Number(format.sampleRate) !== 8000) {
        return { ok: false, razlog: "format" };
      }
      const parametri = start.customParameters;
      const zeton = jeObjekt(parametri) ? parametri.zeton : undefined;
      return {
        ok: true,
        dogodek: {
          event: "start",
          start: {
            streamSid,
            callSid: start.callSid,
            zeton: jeNiz(zeton, 200) ? zeton : "",
          },
        },
      };
    }
    case "media": {
      const media = obj.media;
      if (!jeObjekt(media)) {
        return { ok: false, razlog: "oblika" };
      }
      if (media.track !== undefined && media.track !== "inbound") {
        return { ok: false, razlog: "dogodek" };
      }
      const nosilnost = media.payload;
      if (!jeNiz(nosilnost, NAJVEC_BASE64) || !BASE64.test(nosilnost)) {
        return { ok: false, razlog: "oblika" };
      }
      const zvok = new Uint8Array(Buffer.from(nosilnost, "base64"));
      if (zvok.length === 0 || zvok.length > NAJVEC_ZVOK_BAJTOV) {
        return { ok: false, razlog: "oblika" };
      }
      return {
        ok: true,
        dogodek: {
          event: "media",
          zvok,
          sled: String(media.chunk ?? ""),
        },
      };
    }
    default:
      return { ok: false, razlog: "dogodek" };
  }
}

/** Zgradi odhodno sporocilo Twilio `media` z zvocnim okvirjem mu-law v base64. */
export function twilioMedia(streamSid: string, okvir: Uint8Array): string {
  const sporocilo: TwilioIzhodMedia = {
    event: "media",
    streamSid,
    media: { payload: Buffer.from(okvir.buffer, okvir.byteOffset, okvir.byteLength).toString("base64") },
  };
  return JSON.stringify(sporocilo);
}

/** Zgradi odhodno sporocilo Twilio `mark`. */
export function twilioMark(streamSid: string, ime: string): string {
  const sporocilo: TwilioIzhodMark = {
    event: "mark",
    streamSid,
    mark: { name: ime },
  };
  return JSON.stringify(sporocilo);
}

/** Zgradi odhodno sporocilo Twilio `clear`. */
export function twilioClear(streamSid: string): string {
  const sporocilo: TwilioIzhodClear = {
    event: "clear",
    streamSid,
  };
  return JSON.stringify(sporocilo);
}
