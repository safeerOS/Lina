import { jezikVmesnika } from "./besedila.ts";
/**
 * NALOGA-86: besedila kartice »Slepa primerjava možganov« (Nastavitve → Možgani) in stikala »Razvrsti prejeto pošto«
 * (Nastavitve → Dodatki). Locena datoteka (kot besedila-lokalni.ts); jezika sl in en, ostali jeziki dobijo anglesko besedilo.
 */
export const slP = {
  naslov: "Slepa primerjava možganov",
  opis: "Isto vprašanje dobita dva vaša možgana (na primer lokalni in oblak). Odgovora vidite brez imen; ko izberete boljšega, Lina pokaže, kdo je bil kdo, in rezultat doda v tabelo. Vprašanje in odgovora se ne shranita.",
  stikalo: "Slepa primerjava možganov",
  izklopljena: "Slepa primerjava je izklopljena.",
  premalo: "Za primerjavo potrebujete vsaj dva možgana (ključa ali lokalne možgane).",
  prviMozgan: "Prvi možgani",
  drugiMozgan: "Drugi možgani",
  novaPrimerjava: "Nova primerjava",
  vprasanje: "Vprašanje za oba",
  enaka: "Izberite dva različna možgana.",
  prispela: "Prišla sta oba odgovora. Izberite boljšega.",
  zasebnost: "Vprašanje gre obema izbranima ponudnikoma. Ob vklopljenem »Samo moje naprave« se primerjava z oblakom ne začne.",
  primerjaj: "Primerjaj",
  caka: "Čakam oba odgovora …",
  odgovor: "Odgovor {st}",
  boljsi: "Boljši je odgovor {st}",
  enako: "Enako dobra",
  razkritje: "Odgovor 1: {prvi}. Odgovor 2: {drugi}.",
  tabela: "Dosedanji izidi",
  vrsticaIzida: "{oznaka}: zmage {zmage}, porazi {porazi}, neodločeno {izenaceno}",
  razvrscanje: "Razvrsti prejeto pošto (nujno, povpraševanje, račun, novice)",
  razvrscanjeOpis: "Ko Lina prebere pošto prek n8n, vsako sporočilo označi z vrsto. Razvršča koda na tem računalniku; razvrščanje ne pošlje ničesar ven. Vrstni red in številke sporočil ostanejo.",
};
export type BesedaP = keyof typeof slP;

const enP: Record<BesedaP, string> = {
  naslov: "Blind brains comparison",
  opis: "The same question goes to two of your brains (for example local and cloud). You see both answers without names; when you pick the better one, Lina shows which was which and adds the result to the table. The question and the answers are not stored.",
  stikalo: "Blind brains comparison",
  izklopljena: "Blind comparison is turned off.",
  premalo: "A comparison needs at least two brains (keys or local brains).",
  prviMozgan: "First model",
  drugiMozgan: "Second model",
  novaPrimerjava: "New comparison",
  vprasanje: "Question for both",
  enaka: "Choose two different models.",
  prispela: "Both answers have arrived. Choose the better one.",
  zasebnost: "The question goes to both chosen providers. With “Only my devices” on, a comparison with the cloud does not start.",
  primerjaj: "Compare",
  caka: "Waiting for both answers …",
  odgovor: "Answer {st}",
  boljsi: "Answer {st} is better",
  enako: "Equally good",
  razkritje: "Answer 1: {prvi}. Answer 2: {drugi}.",
  tabela: "Results so far",
  vrsticaIzida: "{oznaka}: wins {zmage}, losses {porazi}, ties {izenaceno}",
  razvrscanje: "Sort received mail (urgent, inquiry, invoice, newsletters)",
  razvrscanjeOpis: "When Lina reads mail through n8n, she labels each message with its kind. The labelling is done by code on this computer and sends nothing out. The order and numbers of the messages stay the same.",
};

export function tP(kljuc: BesedaP, jezik: string = jezikVmesnika()): string {
  return (jezik === "sl" ? slP : enP)[kljuc];
}
