/**
 * Potrditve kanala Claude na obeh napravah (lastnik 27. 12. 2026): zahteva za odobritev gre tudi v shrambo vprasanj, da jo racunalnik
 * pokaze sproti in v obvestilu. Izvedba ostane pri kanalu. Telefon se odloca po podpisani poti kanala; shramba telefona ne pusti »dovoli«
 * (vrsta kanal). Lastnik na racunalniku sme dovoliti z geslom. Odgovor drugje zapre vprasanje z resnicnim izidom.
 */
import { odpriTekVLini, prekliciVprasanjeVLini, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { ROK_VPRASANJA_MS, VnosZaslona } from "./vprasanja-agentov.ts";

const tekKanala = (chatId: string) => `kanal-${chatId}`;
const odprta = new Map<string, { id: string; root: string; chatId: string }>();

export function premostiOdobritevKanala(
  root: string,
  o: { chatId: string; zahtevaId: string; orodje: string; opis: string; predogled: string; zgostitev: string },
  odloci: (dovoli: boolean) => Promise<void>,
): void {
  const naloga = tekKanala(o.chatId);
  odpriTekVLini(root, naloga, "", true);
  const besedilo = `${o.opis}\n${o.orodje}: ${o.predogled}`;
  const { id, odgovor } = zastaviVprasanjeVLini(root, naloga, o.orodje, new VnosZaslona({ besedilo, zeton: o.zgostitev, tvegano: true, samoZavrni: false }), ROK_VPRASANJA_MS, "kanal");
  odprta.set(o.zahtevaId, { id, root, chatId: o.chatId });
  void odgovor.then(async (r) => {
    const moje = odprta.get(o.zahtevaId);
    if (!moje || moje.id !== id) return;
    odprta.delete(o.zahtevaId);
    // »dovoli« z naprave shramba za vrsto kanal ne sprejme; ce pride, ga ne izvedemo
    if (r.kdo !== "lastnik" && r.dovoli) return;
    if (r.kdo === "lastnik" || r.kdo.startsWith("naprava:")) await odloci(r.dovoli).catch(() => undefined);
    else if (!r.dovoli) await odloci(false).catch(() => undefined);
  });
}

/** Podpisana odlocitev telefona ali potek: shramba zapise izid, cakajoci most pa kanala ne klice znova. */
export function zapriPremoscenoOdobritev(zahtevaId: string, dovoli: boolean, kdo: string): void {
  const moje = odprta.get(zahtevaId);
  if (!moje) return;
  odprta.delete(zahtevaId);
  zapriOdgovorjenoDrugje(moje.root, moje.id, dovoli ? "dovoli" : "zavrni", kdo);
}

export function prekliciPremoscenoOdobritev(zahtevaId: string): void {
  const moje = odprta.get(zahtevaId);
  if (!moje) return;
  odprta.delete(zahtevaId);
  prekliciVprasanjeVLini(moje.root, moje.id);
}

/** Konec ali umik naloge: odprte zahteve kanala se zaprejo, da racunalnik ne odloca o ze koncani nalogi. */
export function zapriPremosceneNaloge(chatId: string, kdo: string): void {
  for (const [zahtevaId, moje] of [...odprta]) {
    if (moje.chatId !== chatId) continue;
    odprta.delete(zahtevaId);
    zapriOdgovorjenoDrugje(moje.root, moje.id, "zavrni", kdo);
  }
}
