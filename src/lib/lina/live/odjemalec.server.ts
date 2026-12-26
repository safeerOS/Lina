import { vertexAccessToken } from "../adc.server.ts";
import { doPreklica, uporabnikovNamesto } from "../google-rezerva.server.ts";
import type { LiveOdpri, LiveSporocilo } from "./most.ts";
import { LIVE_LOKACIJA } from "./navodilo.ts";

/** Koncna tocka Live (Vertex): lokacija us-central1 (izmerjeno 11. 11. 2026; eu/global nista merjena). */
export function naslovLive(lokacija = LIVE_LOKACIJA): string {
  return `wss://${lokacija}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent`;
}

const ROK_SETUPA_MS = 10_000;
/** En odgovor Live je zvok po ~40-100 KB; nad 8 MiB je napaka. */
const NAJVEC_SPOROCILA_LIVE = 8 * 1024 * 1024;

type OdjemalecWs = {
  send(podatki: string): void;
  close(koda?: number, razlog?: string): void;
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code?: number }) => void) | null;
  onerror: (() => void) | null;
  readyState: number;
};

/** Zeton racuna storitve, s katerim je Google sejo Live zaprl pred pripravo (vloga morda ne zadosca): naslednja gre takoj z uporabnikovim. */
let zavrnjenZeton = "";
/** Zaprtje, ki ni odgovor na prijavo: brez razloga (1000, 1005), odhod ali tezava streznika (1001, 1011 do 1013) in padla povezava (1006). */
const NI_ZAVRNITEV = [1000, 1001, 1005, 1006, 1011, 1012, 1013];
/** Ob izpadu omrezja odpove tudi prijava pri Googlu: klicatelj na liniji napake ne caka dlje. */
const ROK_REZERVE_MS = 3_000;
const rezerva = (zeton: string) => doPreklica(uporabnikovNamesto(zeton), AbortSignal.timeout(ROK_REZERVE_MS)).catch(() => null);

/**
 * Odjemalec Live prek vgrajenega WebSocketa Node (brez dodatnih paketov). Authorization (Bearer ADC) gre v glavo
 * zahteve in nikoli v naslov, dnevnik ali napako. naslov in zeton sta vbrizgana (preizkusi: lokalni lazni streznik).
 * Seja je pripravljena, ko streznik vrne setupComplete; sporocila (tudi setupComplete) gredo v onSporocilo.
 */
export function odpriLiveWs(moznosti: { naslov?: string; zeton?: () => Promise<string> } = {}): LiveOdpri {
  return async ({ setup, onSporocilo, onZaprto }) => {
    // NALOGA-77: »Samo moje naprave« - govor klicatelja ne gre v Gemini Live (oblak)
    await (await import("../moje-naprave.server.ts")).zavrniCeSamoMojeNaprave();
    const prvi = await (moznosti.zeton ?? (() => vertexAccessToken()))();
    const zeton = prvi === zavrnjenZeton ? ((await rezerva(prvi)) ?? prvi) : prvi;
    const naslov = moznosti.naslov ?? naslovLive();
    const ws = await povezi(naslov, zeton).catch(async (napaka: Error) => {
      // WebSocket ne pove kode HTTP: zavrnitev racuna storitve je videti enako kot padla povezava, rok pa ni zavrnitev
      const drugi = napaka.message === "rok" ? null : await rezerva(zeton);
      if (!drugi) throw napaka;
      return povezi(naslov, drugi);
    });
    let zaprto = false;
    const zapri = (razlog: string) => {
      if (zaprto) return;
      zaprto = true;
      try {
        onZaprto(razlog);
      } catch {
        /* klicatelj je ze zakljucen */
      }
    };
    let setupRok: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      try {
        ws.close(1000, "setup-rok");
      } catch {
        /* ze zaprto */
      }
      zapri("setup-rok");
    }, ROK_SETUPA_MS);
    ws.onmessage = (e) => {
      let besedilo = "";
      const d = e.data;
      if (typeof d === "string") besedilo = d;
      else if (d instanceof ArrayBuffer) {
        if (d.byteLength > NAJVEC_SPOROCILA_LIVE) return zapri("prevelik");
        besedilo = new TextDecoder().decode(d);
      } else return;
      if (besedilo.length > NAJVEC_SPOROCILA_LIVE) return zapri("prevelik");
      let m: LiveSporocilo;
      try {
        m = JSON.parse(besedilo) as LiveSporocilo;
      } catch {
        return;
      }
      if (m.setupComplete !== undefined && setupRok) {
        clearTimeout(setupRok);
        setupRok = undefined;
      }
      onSporocilo(m);
    };
    ws.onclose = (e) => {
      if (setupRok) {
        clearTimeout(setupRok);
        if (!zaprto && !NI_ZAVRNITEV.includes(e.code ?? 1006)) zavrnjenZeton = zeton;
      }
      zapri(`koda-${e.code ?? 0}`);
    };
    ws.onerror = () => zapri("napaka");
    ws.send(JSON.stringify(setup));
    return {
      poslji(sporocilo: object) {
        if (zaprto || ws.readyState !== 1) return;
        ws.send(JSON.stringify(sporocilo));
      },
      zapri() {
        zaprto = true;
        if (setupRok) clearTimeout(setupRok);
        try {
          ws.close(1000, "konec");
        } catch {
          /* ze zaprto */
        }
      },
    };
  };
}

async function povezi(naslov: string, zeton: string): Promise<OdjemalecWs> {
  const Ctor = WebSocket as unknown as new (url: string, opcije: { headers: Record<string, string> }) => OdjemalecWs;
  const ws = new Ctor(naslov, { headers: { authorization: `Bearer ${zeton}` } });
  ws.binaryType = "arraybuffer";
  await new Promise<void>((resolve, reject) => {
    const rok = setTimeout(() => reject(new Error("rok")), ROK_SETUPA_MS);
    ws.onopen = () => {
      clearTimeout(rok);
      resolve();
    };
    ws.onerror = () => {
      clearTimeout(rok);
      reject(new Error("povezava"));
    };
    ws.onclose = () => {
      clearTimeout(rok);
      reject(new Error("zaprto"));
    };
  }).catch((napaka) => {
    try {
      ws.close();
    } catch {
      /* ze zaprto */
    }
    throw new Error(napaka instanceof Error ? napaka.message : "povezava");
  });
  return ws;
}
