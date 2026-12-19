/**
 * Ponudnisko neodvisno telefonsko jedro (spec »Hybrid AI«, razdelek 5; lastnik 19. 12. 2026 »Vse uporabi«).
 * Klice danes vodi voice.server.ts (Twilio, TwiML), SIP (sip/) in OpenLine; zvok v zivo PrikljucekTelefona (glas-telefon.server.ts).
 * Ta vmesnik je skupna pogodba za nove ponudnike. Osebni in poslovni nacin sta ze locena (osebni-nacin.ts, odsotnost.ts).
 * Prevezava klica ostane v nujni.server.ts (varovalo); vmesnik je ne podvaja.
 */
import { signaturesMatch, twilioSignature } from "./twilio.server.ts";

export type ZahtevaPonudnika = { url: string; podpis: string; params: Record<string, string> };

export interface TelephonyProvider {
  readonly ime: string;
  readonly naVoljo: boolean;
  readonly razlog?: string;
  verifyRequest(z: ZahtevaPonudnika): boolean;
  transferCall(callId: string, cilj: string): Promise<void>;
  endCall(callId: string): Promise<void>;
}

const niVmesnika = (ime: string) => async () => {
  throw new Error(`${ime}: ta korak klica vodi obstojeca pot (voice.server.ts, nujni.server.ts), ne vmesnik.`);
};

/** Twilio: podpis X-Twilio-Signature z obstojeco funkcijo; brez zetona zahteva nikoli ne velja. */
export function twilioPonudnik(zeton: () => string = () => process.env.TWILIO_AUTH_TOKEN?.trim() ?? ""): TelephonyProvider {
  return {
    ime: "twilio",
    naVoljo: true,
    verifyRequest: (z) => {
      const t = zeton();
      return t.length > 0 && z.podpis.length > 0 && signaturesMatch(twilioSignature(t, z.url, z.params), z.podpis);
    },
    transferCall: niVmesnika("twilio"),
    endCall: niVmesnika("twilio"),
  };
}

/** LiveKit (govor v zivo, SIP): SDK ni namescen; nova odvisnost potrebuje pregled dobavne verige in lastnikov »da«. */
export function livekitPonudnik(): TelephonyProvider {
  const razlog = "LiveKit SDK ni namescen (nova odvisnost: pregled dobavne verige in lastnikov »da«).";
  const ni = async () => {
    throw new Error(`LiveKit ni na voljo: ${razlog}`);
  };
  return { ime: "livekit", naVoljo: false, razlog, verifyRequest: () => false, transferCall: ni, endCall: ni };
}
