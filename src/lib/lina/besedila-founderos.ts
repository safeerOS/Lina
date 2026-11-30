import { jezikVmesnika } from "./besedila.ts";
/**
 * NALOGA-90: besedila kartice »Kaj potrebuje tebe« (Domov) in pregleda »Stanje povezav« (Nastavitve → Dodatki).
 * Locena datoteka (kot besedila-primerjava.ts); jezika sl in en, ostali jeziki dobijo anglesko besedilo.
 */
export const slF = {
  naslov: "Kaj potrebuje vas",
  prazno: "Nič ne čaka na vas.",
  odpri: "Odpri",
  napaka: "Ne morem prebrati",
  napakaCelote: "Zdaj ne morem prebrati, kaj čaka na vas. Poskusim znova čez minuto.",
  napakaPovezav: "Stanja povezav zdaj ne morem prebrati.",
  vprasanja: "Vprašanja agentov čakajo na odgovor",
  avtonomija: "Samostojna opravila čakajo na potrditev",
  n8n: "Predlogi n8n čakajo na »Potrdi in izvedi«",
  posta: "Nujna pošta",
  postaStarost: "seznam prebran {kdaj}",
  porabaOpozorilo: "Dnevna poraba modelov je nad 80 % meje",
  porabaDosezena: "Dnevna meja porabe modelov je dosežena",
  preklop: "Ponudnik ne deluje - Lina dela prek drugega vnesenega ključa",
  tajnicaNadomestek: "Tajnica deluje prek nadomestka {prek}",
  tajnicaBrez: "Tajnica brez delujoče poti - vnesite ključ ali se znova prijavite v Google",
  povezave: "Povezave z napako",
  klici: "Klici, ki jih še niste pregledali",
  stikalo: "Pokaži »Kaj potrebuje vas« na Domovu",
  stikaloOpis: "Na Domovu zbere vse, kar čaka na vas: tajnico brez delujoče poti ali prek nadomestka, vprašanja agentov, potrditve, nujno pošto, mejo porabe, povezave z napako in nepregledane klice. Kartica samo šteje in odpre pravi zaslon; potrdite tam.",
  povezaveNaslov: "Stanje povezav",
  povezaveOpis: "Zeleno je samo, kar je Lina res preverila (prijava Google, registracija SIP). Shranjen ključ ali nastavitev je »nastavljeno«: Lina ga za ta pregled ne preverja. Lina pri tem ne pošlje ničesar navzven.",
  deluje: "deluje",
  nastavljeno: "nastavljeno (ni preverjeno zdaj)",
  ni_nastavljeno: "ni nastavljeno",
  napakaPovezave: "napaka",
  google: "Google (Vertex, glas)",
  sip: "SIP linija",
  twilio: "Twilio",
  n8n_ime: "n8n (pošta, tokovi)",
  brave: "Brave iskanje",
  tinyfish: "TinyFish",
  github: "GitHub",
  soniox: "Soniox (prepoznava govora)",
};

export type BesedaF = keyof typeof slF;

const enF: Record<BesedaF, string> = {
  naslov: "What needs you",
  prazno: "Nothing is waiting on you.",
  odpri: "Open",
  napaka: "Cannot read",
  napakaCelote: "I cannot read what is waiting for you right now. I will try again in a minute.",
  napakaPovezav: "I cannot read the connection status right now.",
  vprasanja: "Agent questions waiting for an answer",
  avtonomija: "Autonomous tasks waiting for approval",
  n8n: "n8n proposals waiting for “Confirm and run”",
  posta: "Urgent mail",
  postaStarost: "list read {kdaj}",
  porabaOpozorilo: "Daily model usage is above 80% of the limit",
  porabaDosezena: "The daily model usage limit is reached",
  preklop: "A provider is not working - Lina is using another key you entered",
  tajnicaNadomestek: "The receptionist is working through the fallback {prek}",
  tajnicaBrez: "The receptionist has no working path - enter a key or sign in to Google again",
  povezave: "Connections with an error",
  klici: "Calls you have not reviewed yet",
  stikalo: "Show “What needs you” on Home",
  stikaloOpis: "Collects on Home everything that waits for you: the receptionist without a working path or on a fallback, agent questions, approvals, urgent mail, the usage limit, connections with an error and unreviewed calls. The card only counts and opens the right screen; you approve there.",
  povezaveNaslov: "Connection status",
  povezaveOpis: "Only what Lina has actually verified is green (Google sign-in, SIP registration). A saved key or setting is “configured”: Lina does not check it for this overview. Lina sends nothing out for this overview.",
  deluje: "working",
  nastavljeno: "configured (not checked now)",
  ni_nastavljeno: "not configured",
  napakaPovezave: "error",
  google: "Google (Vertex, voice)",
  sip: "SIP line",
  twilio: "Twilio",
  n8n_ime: "n8n (mail, flows)",
  brave: "Brave search",
  tinyfish: "TinyFish",
  github: "GitHub",
  soniox: "Soniox (speech recognition)",
};

export function tF(kljuc: BesedaF, jezik: string = jezikVmesnika()): string {
  return (jezik === "sl" ? slF : enF)[kljuc];
}
