import { jezikVmesnika } from "./besedila.ts";
/**
 * NALOGA-77: besedila razdelka »Lokalni možgani« in stikala »Samo moje naprave«. Locena datoteka (kot besedila-mozgani.ts);
 * jezika sl in en, ostali jeziki vmesnika dobijo anglesko besedilo.
 */
export const slL = {
  naslov: "Lokalni možgani",
  opis: "Lina lahko teče z možgani na vašem računalniku: nič ne gre v oblak in možgani so popolnoma vaši.",
  ponudba: "Ponudi lokalne možgane",
  ocena: "Ocena tega računalnika",
  namesti: "Namesti lokalne možgane",
  potrdiNaslov: "Namestim lokalne možgane?",
  potrdiOpis:
    "Lina prenese izvajalnik llama.cpp (licenca MIT) in model {model} (licenca Apache-2.0) z uradnih strani, preveri vsoti SHA-256 in ju namesti v svojo mapo, brez skrbniških pravic. Prenos: {prenos} GB, potrebno prostora na disku: {disk} GB. Strežnik posluša samo na tem računalniku in teče samo, ko ga Lina rabi.",
  da: "Da, namesti",
  ne: "Ne",
  fazaIzvajalnik: "Prenos izvajalnika",
  fazaModel: "Prenos modela",
  fazaZagon: "Zagon strežnika",
  fazaMeritev: "Meritev hitrosti in kakovosti",
  fazaKoncano: "Lokalni možgani so nameščeni in izbrani za asistentko.",
  napredek: "{faza}: {odstotek} %",
  poskusiZnova: "Poskusi znova",
  namescen: "Nameščeno: {model} ({naslov}).",
  tece: "Strežnik teče.",
  miruje: "Strežnik miruje (zažene se, ko ga Lina rabi).",
  meritev: "Meritev: {besed} besed/s, {uspesnih} od {nalog} vsakdanjih nalog pravilno, odziv v klicu {obrat}.",
  neIzmerjeno: "ni izmerjeno",
  zaKlice: "Uporabi lokalne možgane tudi za klice (tajnica)",
  odstrani: "Odstrani lokalne možgane",
  odstraniPotrdi: "Odstranim lokalne možgane? Izbrišeta se izvajalnik in preneseni model (več GB); za ponovno uporabo ju bo treba znova prenesti.",
  samoMoje: "Samo moje naprave (nič na internet)",
  samoMojeOpis:
    "Ko je vklopljeno, Lina uporablja samo možgane na tem računalniku in na vaši potrjeni napravi v domačem omrežju. Vsak ponudnik možganov na internetu je zavrnjen, tudi samodejni preklop na oblak. Zavrnjeni so tudi prepoznava in sinteza govora v oblaku (Gemini Live, Soniox, Google), zato klic brez lokalnega govora ne bo govoril. Sam telefonski klic (Twilio ali SIP) gre po telefonskem omrežju ponudnika, ki ste ga izbrali.",
  omrezje: "Strežnik v domačem omrežju",
  omrezjeOpis: "Naslov vašega strežnika ali računalnika z AI v domačem omrežju (npr. http://192.168.1.20:11434/v1). Potrdite samo napravo, ki je vaša: tuj strežnik v istem Wi-Fi bi videl vaše pogovore.",
  omrezjeNaslov: "Naslov strežnika",
  omrezjeModel: "Ime modela (neobvezno)",
  omrezjePotrdi: "To je moja naprava, uporabi jo",
  omrezjeKljuc: "Ključ strežnika (neobvezno)",
  omrezjeShraniKljuc: "Shrani s ključem, brez potrditve naprave",
  omrezjeZamenjaj: "Zamenjaj prejšnjega (njegov ključ in potrditev se izbrišeta)",
  omrezjeKljucShranjen: "Strežnik je shranjen in je nadomestil prejšnjega lastnega. Med možgani za pogovor ga izberete ali pustite samodejno izbiro; potrditve naprave s tem ne dobi.",
  pozabiNapravo: "Pozabi to napravo",
  pozabiNapravoPotrdi: "Pozabim to napravo? Shranjeni strežnik na tem naslovu in njegov ključ se odstranita; nato ga lahko dodate znova.",
  naprava: "Lina uporablja napravo: {naslov} ({vir}).",
  virLina: "nameščeno z Lino na tem računalniku",
  virPotrdil: "potrdili ste jo vi",
};
export type BesedaL = keyof typeof slL;

export const enL: { [K in BesedaL]: string } = {
  naslov: "Local brains",
  opis: "Lina can run with brains on your own computer: nothing goes to the cloud and the brains are entirely yours.",
  ponudba: "Offer local brains",
  ocena: "Assessment of this computer",
  namesti: "Install local brains",
  potrdiNaslov: "Install local brains?",
  potrdiOpis:
    "Lina downloads the llama.cpp runtime (MIT licence) and the {model} model (Apache-2.0 licence) from the official sites, checks both SHA-256 sums and installs them in her own folder, without administrator rights. Download: {prenos} GB, disk space needed: {disk} GB. The server listens only on this computer and runs only when Lina needs it.",
  da: "Yes, install",
  ne: "No",
  fazaIzvajalnik: "Downloading runtime",
  fazaModel: "Downloading model",
  fazaZagon: "Starting server",
  fazaMeritev: "Measuring speed and quality",
  fazaKoncano: "Local brains are installed and selected for the assistant.",
  napredek: "{faza}: {odstotek} %",
  poskusiZnova: "Try again",
  namescen: "Installed: {model} ({naslov}).",
  tece: "The server is running.",
  miruje: "The server is idle (it starts when Lina needs it).",
  meritev: "Measurement: {besed} words/s, {uspesnih} of {nalog} everyday tasks correct, call response {obrat}.",
  neIzmerjeno: "not measured",
  zaKlice: "Use local brains for calls too (secretary)",
  odstrani: "Remove local brains",
  odstraniPotrdi: "Remove local brains? The runtime and the downloaded model (several GB) will be deleted and would have to be downloaded again.",
  samoMoje: "Only my devices (nothing to the internet)",
  samoMojeOpis:
    "When on, Lina uses only brains on this computer and on your confirmed device in your home network. Every brains provider on the internet is refused, including the automatic switch to the cloud. Cloud speech recognition and synthesis (Gemini Live, Soniox, Google) are refused too, so a call without local speech will not speak. The phone call itself (Twilio or SIP) travels over the phone network of the provider you chose.",
  omrezje: "Server in your home network",
  omrezjeOpis: "Address of your AI server or computer in your home network (e.g. http://192.168.1.20:11434/v1). Confirm only a device that is yours: a stranger's server on the same Wi-Fi would see your conversations.",
  omrezjeNaslov: "Server address",
  omrezjeModel: "Model name (optional)",
  omrezjePotrdi: "This is my device, use it",
  omrezjeKljuc: "Server key (optional)",
  omrezjeShraniKljuc: "Save with key, without confirming the device",
  omrezjeZamenjaj: "Replace the previous one (its key and confirmation are deleted)",
  omrezjeKljucShranjen: "Server saved; it replaced the previous custom server. Choose it as the conversation model or leave automatic selection on; saving does not confirm the device.",
  pozabiNapravo: "Forget this device",
  pozabiNapravoPotrdi: "Forget this device? The server saved at this address and its key are removed; you can then add it again.",
  naprava: "Lina uses the device: {naslov} ({vir}).",
  virLina: "installed by Lina on this computer",
  virPotrdil: "confirmed by you",
};

export function tL(kljuc: BesedaL, jezik: string = jezikVmesnika()): string {
  return (jezik === "sl" ? slL : enL)[kljuc];
}
