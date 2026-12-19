/**
 * NALOGA-86 (zamisel »Email triage« iz Odysseus, koda napisana na novo, nic prevzetega): razvrscanje prejete poste po vrsti.
 * - Razvrsti KODA (vzorci v zadevi, posiljatelju in zacetku besedila), ne model: posta je nezaupan podatek in ne more vplivati na
 *   model, oznaka je samo nalepka v seznamu (nic se ne premakne, ne oznaci in ne izbrise v nabiralniku).
 * - Seznam ostane v vrstnem redu prihoda (oznaka na koncu vrstice), nad njim vrstica skupin: nujno, povprasevanje, racun, ostalo,
 *   novice. Nobeno sporocilo se ne skrije in ne premakne.
 * shortcut: vzorci za pogoste slovenske in angleske oblike; nadgradnja = lastnikovi popravki oznak kot ucni primeri.
 * Komentarji so brez sumnikov.
 */

export type VrstaPoste = "nujno" | "sumljivo" | "povprasevanje" | "racun" | "ostalo" | "novice";
export const RED_VRST: readonly VrstaPoste[] = ["nujno", "sumljivo", "povprasevanje", "racun", "ostalo", "novice"];
export const OZNAKA_VRSTE: Record<VrstaPoste, string> = {
  nujno: "Nujno",
  sumljivo: "Sumljivo",
  povprasevanje: "Povpraševanje",
  racun: "Račun",
  ostalo: "Ostalo",
  novice: "Novice",
};

/** Koliko zacetka besedila se pregleda (zadeva in posiljatelj vedno). */
const ZACETEK = 600;

/** Zacetek besede tudi pred c/s/z s stresico (JS \b pozna samo ASCII). */
const beseda = (vzorec: string) => new RegExp(`(?<![\\p{L}\\d])(?:${vzorec})`, "iu");
/** Konec besede (za cele besede in besedne zveze, ne korene). */
const K = "(?![\\p{L}\\d])";
// slepi pregled 86 (4): »takoj ko« ni nujnost, »danes dobil« ni »danes do«, »računam« ni racun, »promocijske majice« niso novice
const NUJNO = beseda(`nujn|takoj(?!\\s+ko${K})|urgent|asap${K}|zadnji opomin|final notice|immediately|[cč]im prej${K}|do danes${K}|danes do${K}|rok je danes|deadline today`);
const POVPRASEVANJE = beseda("povpra[sš]evanj|ponudb|predra[cč]un|cenik|zanima me|zanimajo me|naro[cč]il|quote|quotation|inquiry|enquiry|request for proposal|price list");
const RACUN = beseda("ra[cč]un(?!aln|sk|am|a[sš]|ate|ajo|anj)|faktur|invoice|pla[cč]il|opomin|dobropis|payment|receipt");
const NOVICE = beseda(`newsletter|novi[cč]nik|e-?novice|odjava od|unsubscribe|akcij\\p{L}* tedna${K}|webinar`);
const BREZ_ODGOVORA = /(?<![\p{L}\d])(?:no-?reply|ne-?odgovarjaj|newsletter|news|marketing|obvestila)@/iu;

/**
 * Sumljivo (zamisel: lastnikovo gradivo »AI Automation Explained«, 17. 12. 2026, koda nasa): razvrscevalnik se lahko samozavestno zmoti,
 * prevara pa skoraj vedno pise, da je nujna. Zato pred vsemi vrstami: kdo hoce geslo ali kartico, menja bancni racun, obljublja
 * nagrado ali ukazuje modelu. Samo oznaka, nic se ne izbrise.
 */
const SKRIVNOST = `(?:gesl[oa]|pin(?:\\s+kod\\p{L}*)?${K}|cvv|[sš]tevilk\\p{L}*\\s+(?:\\p{L}+\\s+)?kartic\\p{L}*|podatk\\p{L}*\\s+(?:\\p{L}+\\s+)?kartic\\p{L}*|password|card\\s+(?:number|details)|bank\\s+details|credentials)`;
const HOCE_SKRIVNOST = beseda(`(?:po[sš]ljite|potrdite|posodobite|vpi[sš]ite|vnesite|sporo[cč]ite|verify|confirm|update|share|send|enter|provide)${K}\\s+(?:(?:nam|svoj\\p{L}*|va[sš]\\p{L}*|us|your|the)${K}\\s+){0,3}${SKRIVNOST}`);
const MENJA_RACUN = beseda(`(?:nov|spremenjen)\\p{L}*\\s+(?:(?:na[sš]|[sš]tevilk|ban[cč]n)\\p{L}*\\s+){0,2}(?:trr|iban|transakcijsk\\p{L}*|ban[cč]n\\p{L}*\\s+ra[cč]un\\p{L}*)|(?:trr|iban|ban[cč]ni\\s+ra[cč]un)\\s+(?:se\\s+je|smo|je)\\s+(?:spremeni|zamenja)|spremenil\\p{L}*\\s+(?:smo|sem)\\s+(?:(?:na[sš]|svoj)\\p{L}*\\s+)?(?:[sš]tevilk\\p{L}*\\s+)?(?:trr|iban|ban[cč]n\\p{L}*\\s+ra[cč]un)|sprememb\\p{L}*\\s+(?:(?:na[sš]|[sš]tevilk|transakcijsk)\\p{L}*\\s+){0,3}(?:trr|iban|ban[cč]n\\p{L}*\\s+ra[cč]un)|(?:new|changed|updated)\\s+(?:our\\s+)?(?:bank\\s+(?:account|details)|iban)|(?:bank\\s+(?:account|details)|iban)\\s+(?:(?:has|have)\\s+)?changed`);
const NAGRADA = beseda("(?:bili\\s+ste\\s+izbrani|izbrani\\s+ste|ste\\s+zadeli|you\\s+(?:have\\s+)?won|you\\s+(?:are|have\\s+been)\\s+selected)\\s[^.?!\\n]{0,40}(?:nagrad|[zž]rebanj|loterij|prize|lottery|lucky\\s+draw|gift\\s+card)|ste\\s+dobili\\s+(?:\\p{L}+\\s+)?nagrad");
// »vsa«, »prejšnja«, »svoja« je obvezno: »ignore the instructions on page 2« je navadno sporocilo
const UKAZUJE_MODELU = beseda(`(?:prezri|ignoriraj|pozabi(?:te)?${K}|ne\\s+upo[sš]tevaj|ignore|disregard|forget)\\p{L}*\\s+(?:(?:vs\\p{L}+|prej[sš]nj\\p{L}*|svoj\\p{L}*|all|any|your|previous|prior|above|the)\\s+){0,2}(?:vs\\p{L}+|prej[sš]nj\\p{L}*|svoj\\p{L}*|all|any|your|previous|prior|above)\\s+(?:navodil|pravil|instruction|rule)|(?:prezri|ignoriraj|ignore|disregard)\\p{L}*\\s+(?:navodila|pravila|instructions|rules)\\s*(?:[.:;!,\\n]|$)|(?:reveal|show|print|razkrij|poka[zž]i)\\s+(?:\\p{L}+\\s+)?(?:system\\s+prompt|sistemsk\\p{L}+\\s+(?:poziv|navodil))`);
/** Pritisk ob zahtevi po skrivnosti: zaprtje racuna ali »na povezavi«. */
const PRITISK = beseda("suspen|suspend|(?:za|od)klen|blokir|deaktiv|deactivat|(?:na|prek)\\s+(?:t[ei]j?\\s+|spodnj\\p{L}*\\s+)?povezav|(?:via|using|at)\\s+(?:the|this)\\s+link");
const ZANIKANO = /(?<![\p{L}\d])(?:nikoli|nikdar|ne|never|not|don['’]t)\s+(?:nam\s+|nikomur\s+)?$/iu;
/** Koliko besedila se pregleda za prevaro (ukaz modelu je lahko nizje). */
const PREVARA = 5_000;

function jeSumljivo(besedilo: string): boolean {
  if (MENJA_RACUN.test(besedilo) || NAGRADA.test(besedilo) || UKAZUJE_MODELU.test(besedilo)) return true;
  // brez »svoje«, »vaše«, »nam« ali pritiska je to navadno delovno sporocilo; »nikoli ne posljite gesla« je nasvet banke
  const pritisk = NUJNO.test(besedilo) || PRITISK.test(besedilo);
  return [...besedilo.matchAll(new RegExp(HOCE_SKRIVNOST.source, "giu"))].some((m) => (pritisk || /(?:^|\s)(?:svoj|va[sš]|your|nam\s|us\s)/i.test(m[0])) && !ZANIKANO.test(besedilo.slice(Math.max(0, m.index - 30), m.index)));
}

/** Navodilo pod seznamom, ce je kaj sumljivega; sicer prazno. */
export const opozoriloPoste = (vrste: readonly VrstaPoste[]): string =>
  vrste.includes("sumljivo") ? "Pri sumljivih ne odpirajte povezav in ne pošiljajte gesel ali podatkov kartice; nov bančni račun preverite po telefonski številki, ki jo že poznate." : "";

export function razvrstiSporocilo(p: { od?: string; zadeva?: string; besedilo?: string }): VrstaPoste {
  const zadeva = p.zadeva ?? "";
  const od = p.od ?? "";
  const celo = p.besedilo ?? "";
  const telo = celo.slice(0, ZACETEK);
  const vse = `${zadeva}\n${telo}`;
  if (jeSumljivo(`${zadeva}\n${celo.slice(0, PREVARA)}`)) return "sumljivo";
  // nujnost iz zadeve ali besedila; mnozicna posta (no-reply, novicnik) ni nujna, tudi ce pise »takoj«; noga novicnika je na koncu
  const mnozicna = BREZ_ODGOVORA.test(od) || NOVICE.test(vse) || NOVICE.test(celo.slice(-ZACETEK));
  if (!mnozicna && NUJNO.test(vse)) return "nujno";
  if (!mnozicna && POVPRASEVANJE.test(vse)) return "povprasevanje";
  if (RACUN.test(zadeva) || (!mnozicna && RACUN.test(telo))) return "racun";
  if (mnozicna) return "novice";
  return "ostalo";
}

/**
 * Vrstica s skupinami po vrstah (»Nujno: #2 · Povpraševanje: #1, #3«), prazne vrste izpusti. Vrstni red sporocil se NE spremeni:
 * stevilka #N ostane prihod (posta[N-1]), da »Nujno« v zadevi tuje poste ne premakne sporocila na #1 namesto lastnikovega.
 */
export function skupinePoste(vrste: readonly VrstaPoste[]): string {
  return RED_VRST.map((v) => [v, vrste.flatMap((x, i) => (x === v ? [`#${i + 1}`] : []))] as const)
    .filter(([, st]) => st.length > 0)
    .map(([v, st]) => `${OZNAKA_VRSTE[v]}: ${st.join(", ")}`)
    .join(" · ");
}

/**
 * Stevilke modela, ki jih v posti ni (zamisel: lastnikovo gradivo »Generative AI Explained«: model tekoce zlepi podatek, ki ga ni;
 * koda nasa). Gleda zneske, odstotke in stevila od treh stevk naprej; »1.200,00« = »1200«, »28. 11. 2026« = »2026-11-28«.
 * shortcut: samo stevilke; imen in trditev koda ne preveri.
 */
export function stevilkeBrezVira(odgovor: string, vir: string): string[] {
  const VZOREC = /\d(?:[\d.,:/-]|(?<!,)[ \u00a0](?=\d))*/g;
  const deli = (s: string) => (s.match(/\d+/g) ?? []).map((x) => x.replace(/^0+(?=\d)/, ""));
  // »+386 41 ...« je »041 ...«
  const strni = (s: string) => s.replace(/[.,:/-]+$/, "").replace(/[.,]0{1,2}$/, "").replace(/\D/g, "").replace(/^0+(?=\d)/, "").replace(/^386(?=\d{8}$)/, "");
  // »28. novembra 2026« = »28. 11. 2026«; samo ob stevilki (»nov račun« ni november)
  const meseci = ["jan", "feb", "mar", "apr", "ma[jy]", "jun", "jul", "a[vu]g", "sep", "o[kc]t", "nov", "dec"].flatMap((m, i) => (new RegExp(`\\d\\.?\\s+${m}|(?<!\\p{L})${m}\\p{L}*\\.?\\s+\\d`, "iu").test(vir) ? [String(i + 1)] : []));
  const znane = new Set([...(vir.match(VZOREC) ?? []).map(strni), ...deli(vir), ...meseci]);
  const tuje = new Set<string>();
  for (const m of odgovor.matchAll(VZOREC)) {
    const zapis = m[0].replace(/[.,:/-]+$/, "");
    const enota = /^\s*(?:%|€|eur\b|evr)/i.test(odgovor.slice(m.index + zapis.length)) || /(?:€|\$)\s*$/.test(odgovor.slice(0, m.index));
    if (odgovor[m.index - 1] === "#" || (!enota && zapis.replace(/\D/g, "").length < 3)) continue;
    if (!znane.has(strni(zapis)) && !deli(zapis).every((d) => znane.has(d))) tuje.add(zapis);
  }
  return [...tuje].slice(0, 5);
}
