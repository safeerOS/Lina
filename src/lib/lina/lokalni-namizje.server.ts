/**
 * Lokalni ukazi za namizje, ki niso dejanja v oknu: »odpri <nameščen program>«, »preklopi na <okno>«, glasnost, predvajanje medijev in zaklep.
 * Klice jih samo izvediUkaz (lokalni-ukazi.server.ts), ko so vrata ze odprta (stikali, dry-run, zaklep, »Ozadje«); »Ustavi vse« se
 * preveri tu. Vir zamisli je primerjava z drugim pomocnikom (samo vedenje); koda je nasa.
 */
import { najdiStran } from "../../components/lina2/okvir-meni.ts";
import { jeDovoljen, nikoliZapomni, pozabiDovoljen, preberiDovoljene, ujemaIme, zapomniDovoljen } from "./dovoljeni-programi.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import type { LokalniUkaz } from "./lokalni-ukazi.ts";
import type { IzidLokalnega, OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { cisto, izIzgovorjave, najdiProgram, odpriProgram, okoljeZagona, prikazExec, preberiPrograme, zaznajOdpiranjePrograma, type Program } from "./odpri-program.server.ts";
import { kratko, prepovedanoOkno, zaporednoMiska, type kontekstUpravljanja, type StanjeZaklepa } from "./upravljanje-zaslona.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
export type UkazNamizja = Extract<LokalniUkaz, { vrsta: "odpri_program" | "preklopi_okno" | "okno" | "glasnost" | "predvajanje" | "zakleni" }>;
/** Besedilo v slovenscini in anglescini; izbere ga jezik uporabnika. */
type Besedilo = (sl: string, en: string) => string;

const napaka = (n: string): IzidLokalnega => ({ ok: false, napaka: n });
/** Besedilo tujega programa (naslov in razred okna, ime predvajalnika) kot citat: brez krmilnih in smernih znakov, ubeznic in narekovajev, ki bi citat zaprli; skrajsano. */
const citat = (s: string, n: number) => kratko(s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\\"»«„“”]/gu, " "), n);
const ustavljeno = (b: Besedilo) => b("Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno.", "The owner stopped everything (\"Stop everything\"): the action was not carried out.");
const uspeh = (r: string): IzidLokalnega => ({ ok: true, rezultat: r });

export const jeUkazNamizja = (u: { vrsta: string }): u is UkazNamizja => ["odpri_program", "preklopi_okno", "okno", "glasnost", "predvajanje", "zakleni"].includes(u.vrsta);

export async function izvediUkazNamizja(k: Kontekst, u: UkazNamizja, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  const b: Besedilo = (sl, ang) => (en ? ang : sl);
  // v isti vrsti kot klik in tipke: aktivacija okna ne sme prehiteti vpisa v drugo okno, dve spremembi glasnosti pa ne druga druge
  return zaporednoMiska(async () => {
    if (await ustavljenoVse(k.root)) return napaka(b("Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno.", "The owner stopped everything (\"Stop everything\"): the action was not carried out."));
    // znova: med cakanjem v vrsti se je zaslon lahko zaklenil; glasnost, predvajanje in zaklep so tudi ob Lininem zaslonu v lastnikovi seji
    // »zakleni« gre tudi ob neznanem stanju (varna smer); stanje pred in po njem pove zakleni()
    // premor predvajanja sme tudi ob zaklenjenem zaslonu (lastnik 27. 12. 2026); stanje zaklepa si prebere predvajanje() samo
    const zaklep = u.vrsta === "zakleni" || (u.vrsta === "predvajanje" && u.dejanje === "premor") ? null : await k.zaklep(u.vrsta === "glasnost" || u.vrsta === "predvajanje");
    if (zaklep) return u.vrsta === "glasnost" ? glasnostZavrnjena(k, zaklep, true) : u.vrsta === "predvajanje" ? predvajanjeZavrnjeno(k, zaklep, true) : napaka(zaklep);
    if (u.vrsta === "odpri_program") return odpriNamescen(k, u, odv, b);
    if (u.vrsta === "preklopi_okno") return preklopi(k, u, b);
    if (u.vrsta === "okno") return razporediOkno(k, u, odv, b);
    if (u.vrsta === "glasnost") return glasnost(k, u, b);
    if (u.vrsta === "predvajanje") return predvajanje(k, u, odv, b);
    return zakleni(k, odv, b);
  });
}

/**
 * Ob zaprtih vratih se glasnost ne spremeni; razlogi vrat govorijo o oknih, zato najprej povej, cesa ni bilo. prevedeno: razlog je ze v
 * jeziku uporabnika (zaklep; k.zaklep ga vrne v obeh jezikih); razlogi stikal in okolja so samo slovenski (upravljanje-zaslona.server.ts,
 * stikali in NAVODILA), zato angleski uporabnik zanje dobi splosni stavek in nikoli slovenskega razloga.
 */
export async function glasnostZavrnjena(k: Kontekst, razlog: string, prevedeno = false): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  if (!en) return napaka(`Glasnosti nisem spremenila. ${razlog}`);
  return napaka(prevedeno ? `I did not change the volume. ${razlog}` : "I did not change the volume. I change it only while the screen is unlocked and Lina may control this computer (Settings; an X11 session).");
}

/** Enako za predvajanje medijev. */
export async function predvajanjeZavrnjeno(k: Kontekst, razlog: string, prevedeno = false): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  if (!en) return napaka(`Predvajanja nisem spremenila. ${razlog}`);
  return napaka(prevedeno ? `I did not change playback. ${razlog}` : "I did not change playback. I control it only while the screen is unlocked and Lina may control this computer (Settings; an X11 session).");
}

/* ------------------------------------------------------------------ »odpri <nameščen program>« */

/** Ukaz za namescen program; stavek z namenom (»program za risanje«) in ime Linine strani (»odpri koledar«) gresta modelu. */
export function ukazZaProgram(besedilo: string): Extract<LokalniUkaz, { vrsta: "odpri_program" }> | null {
  const p = zaznajOdpiranjePrograma(besedilo);
  if (!p || p.namen || (!p.izrecno && najdiStran(p.ime, undefined))) return null;
  return { vrsta: "odpri_program", ime: p.ime, ...(p.izrecno ? { izrecno: true } : {}) };
}

/** Zadetek samo, ce ga ima natanko en namescen program (najdiProgram ob vec enakih imenih vrne prvega). */
export function edenProgram(ime: string, programi: readonly Program[], izrecno = false): Program | null {
  const { najden, poPrevodu } = najdiProgram(ime, programi, { izrecno });
  // po prevodu najdiProgram ze zahteva natanko enega; prevod drugega programa zadetka po izvirnem imenu ne steje
  if (!najden || poPrevodu) return najden;
  const q = izIzgovorjave(ime);
  const isto = programi.filter((p) => p === najden || izIzgovorjave(p.ime) === izIzgovorjave(najden.ime) || izIzgovorjave(p.id) === q);
  return isto.length === 1 ? najden : null;
}

// jezik menija in namizje sta lastnost lastnikove seje (isto okolje kot vodilo seje in zvok), ne procesa streznika
/** Zadnje branje programov z diska: »odpri X« ga potrebuje dvakrat zapored (ali je stavek ukaz, nato izvedba); pri polni mapi podmap traja sekunde. */
let nedavniProgrami: { okolje: NodeJS.ProcessEnv | undefined; do: number; p: Promise<Program[]> } | null = null;
const VELJAVNOST_PROGRAMOV_MS = 2000;
export const namesceniProgrami = (odv: OdvisnostiLokalnih): Promise<Program[]> => {
  if (odv.programi) return odv.programi();
  // shortcut: branje velja 2 s za isto okolje seje; vnos, spremenjen v tem casu, se uposteva pri naslednjem ukazu
  if (nedavniProgrami && nedavniProgrami.okolje === odv.okolje && Date.now() < nedavniProgrami.do) return nedavniProgrami.p;
  const p = preberiPrograme(undefined, undefined, { okolje: odv.okolje });
  nedavniProgrami = { okolje: odv.okolje, do: Date.now() + VELJAVNOST_PROGRAMOV_MS, p };
  return p;
};

async function odpriNamescen(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "odpri_program" }>, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  const ime = u.ime;
  // znova, ne samo v brezModela: ukazna vrstica in postopek pokliceta izvedbo neposredno
  const p = edenProgram(ime, await namesceniProgrami(odv), u.izrecno);
  if (!p) return napaka(b(`Med nameščenimi programi ni natanko enega z imenom »${kratko(ime, 40)}«, zato nisem odprla ničesar.`, `There is not exactly one installed program named "${kratko(ime, 40)}", so I opened nothing.`));
  // uporabniski vnos (prekrije sistemskega ali zazene program zunaj sistemskih map): lastnik vidi ime in Exec in odgovori »da»; »da« velja za ta Exec
  // ukaz, ki ga ni mogoce pokazati (tudi nejasen vnos), ni nikoli potrjen: »da« zanj ne obstaja, podtaknjena potrditev ne velja
  const pokazljiv = !!p.potrditev && prikazExec(p.potrditev) !== null;
  const potrjeno = pokazljiv && u.potrjeno?.id === p.id && u.potrjeno.exec === p.potrditev;
  const zapomni = pokazljiv && !nikoliZapomni(p.potrditev!);
  // zapomnjena potrditev (isti id in natanko isti niz) velja samo v oknu Line; jeDovoljen zavrze dovoljenje za spremenjen niz
  const dovoljen = pokazljiv && !potrjeno && (await jeDovoljen(k.root, p.id, p.potrditev!)) && zapomni && !!odv.izOknaLine && !odv.izPovezaveOS;
  if (p.potrditev && !potrjeno && !dovoljen) {
    const prikaz = prikazExec(p.potrditev);
    // vticnica OS (lahko telefon ali glas): vprasanja s potrditvijo tam ni; odpre se samo iz okna Line
    if (odv.izPovezaveOS) return napaka(b(`»${cisto(p.ime, 60)}« je uporabniški vnos, ki ga odprem samo po potrditvi v oknu Line na računalniku.`, `"${cisto(p.ime, 60)}" is a user entry that I open only after confirmation in Lina's window on the computer.`));
    if (!prikaz) {
      const [n, sam] = [cisto(p.ime, 60), b("Odprite ga sami, če ga poznate.", "Open it yourself if you know it.")];
      // razlog je odvisen od tega, kaj Lina ni mogla preveriti; brez ugibanja o vsebini datoteke
      if (p.nejasno === "drevo") return napaka(b(`»${n}« ne odprem: v mapi z vašimi vnosi programov je podmapa, ki je ne morem pregledati do konca (pregloboka, z več kot 5000 vnosi ali s povezavo v krogu), vnos v njej pa bi lahko prekril ta program. ${sam}`, `I will not open "${n}": your folder of program entries has a subfolder I cannot scan completely (too deep, more than 5000 entries, or a looping link), and an entry in it could override this program. ${sam}`));
      if (p.nejasno === "podmapa") return napaka(b(`»${n}« ne odprem: vnos v podmapi vaše mape z vnosi programov ima isto oznako in ne morem pokazati, katerega od njiju bi sistem zagnal. ${sam}`, `I will not open "${n}": an entry in a subfolder of your program entries has the same id, and I cannot show which of them the system would run. ${sam}`));
      if (p.nejasno === "storitev") return napaka(b(`»${n}« ne odprem: zažene se prek storitve D-Bus, ki je med vašimi storitvami ne najdem ali je ne morem prebrati, zato ne morem pokazati, kaj bi se zagnalo. ${sam}`, `I will not open "${n}": it starts through a D-Bus service that I cannot find among your services or cannot read, so I cannot show what would run. ${sam}`));
      return napaka(b(`»${n}« je uporabniški vnos, katerega ukaza ne morem pokazati v celoti (prazen, predolg, z nevidnimi znaki, s poševnico nazaj ali zapisan tako, da ga sistem bere drugače kot jaz), zato ga ne odprem. ${sam}`, `"${n}" is a user entry whose command I cannot show in full (empty, too long, with invisible characters, with a backslash, or written so that the system reads it differently than I do), so I will not open it. ${sam}`));
    }
    // celoten surov Exec v ograjenem bloku (MarkdownMini ga izrise dobesedno v <pre>): »da« se veze natanko nanj
    // obljuba velja samo za natipkano ali kliknjeno potrditev natipkanega ukaza; govorjen ukaz (brez izOknaLine) vprasa vsakic
    const spomin = !zapomni ? b("Tega ukaza si ne zapomnim; vprašam vsakič.", "I will not remember this command; I ask every time.")
      : odv.izOknaLine ? b(`Natipkano ali kliknjeno potrditev si bo Lina zapomnila, dokler se ukaz ne spremeni; prekličete jo z »pozabi dovoljenje za ${cisto(p.ime, 60)}«.`, `Lina will remember a confirmation you type or click until the command changes; revoke it with "forget permission for ${cisto(p.ime, 60)}".`)
      : b("Zapomnim si samo potrditev, ki jo v oknu Line natipkate ali kliknete; velja za natipkan ukaz, ob govorjenem vprašam vsakič.", "I remember only a confirmation you type or click in Lina's window; it applies to a typed command, with a spoken one I ask every time.");
    const vprasanje = b(`Odprem »${cisto(p.ime, 60)}«? Ta vnos ni v celoti sistemski (uporabniški vnos, terminal ali program zunaj sistemskih map) in zažene:\n\`\`\`\n${prikaz}\n\`\`\`\nOdgovorite »da« (velja 3 minute). ${spomin}`, `Shall I open "${cisto(p.ime, 60)}"? This entry is not entirely a system one (a user entry, a terminal, or a program outside the system folders) and runs:\n\`\`\`\n${prikaz}\n\`\`\`\nAnswer "yes" (valid for 3 minutes). ${spomin}`);
    (await import("./lokalni-ukazi.server.ts")).cakajNaDa(k.root, { vrsta: "odpri_program", ime, ...(u.izrecno ? { izrecno: true } : {}), potrjeno: { id: p.id, exec: p.potrditev } }, vprasanje);
    // ok: false - nic ni izvedeno; postopek se tu ustavi. Ime in ukaz sta besedilo tujega vnosa: lastnik ga vidi, modelu ne gre.
    return { ok: false, napaka: vprasanje, izVirov: true, samoPrikaz: true };
  }
  const gl = k.program("gtk-launch");
  if (!gl) return napaka(b("Manjka program gtk-launch. Namestite ga sami: sudo apt install libgtk-3-bin (Lina ne namešča paketov).", "The program gtk-launch is missing. Install it yourself: sudo apt install libgtk-3-bin (Lina does not install packages)."));
  // gtk-launch se odcepi in prezivi Lino: samo zaslon, vodilo in mape programov, nikoli kljuci iz okolja Line
  const env = okoljeZagona(k.ozkoOkolje());
  let zagnan: Awaited<ReturnType<typeof import("./lokalni-ukazi.server.ts").zazeniNaZaslonu>> = { ok: false };
  const odprto = await odpriProgram(p.id, async (_, args) => {
    zagnan = await (await import("./lokalni-ukazi.server.ts")).zazeniNaZaslonu(k, odv, true, gl, args, env);
    if (!zagnan.ok) throw new Error("zagon");
  });
  if (zagnan.razlog) return napaka(zagnan.razlog);
  // ime, kot ga lastnik vidi v svojem meniju
  const prikaz = cisto(p.prevod ?? p.ime, 60);
  if (!odprto) return napaka(b(`${prikaz} je nameščen, a se ni odprl.`, `${prikaz} is installed but did not open.`));
  // samo »da« iz okna Line (asistent-pogovor); vticnica OS, telefon, MCP in postopek tega niso
  if (potrjeno && zapomni && odv.izOknaLine && !odv.izPovezaveOS) await zapomniDovoljen(k.root, { id: p.id, ime: p.ime, potrditev: p.potrditev! });
  return (await import("./lokalni-ukazi.server.ts")).izidOdpiranja(k, zagnan.brezOkna, [`Odprla sem ${prikaz}`, `Zagnala sem ${prikaz}`], [`I opened ${prikaz}`, `I started ${prikaz}`]);
}

/** »pokaži dovoljene programe« in »pozabi dovoljenje za <program>« (sl/en). */
/** »pozabi dovoljenje za X« je lokalen samo, ce je X zapomnjen; sicer stavek gre modelu (kot »odpri« brez zadetka). */
export const jeZapomnjen = async (root: string, ime: string): Promise<boolean> => (await preberiDovoljene(root)).some((x) => ujemaIme(x, ime));

export async function dovoljeniProgrami(k: Kontekst, u: Extract<LokalniUkaz, { vrsta: "dovoljeni_programi" }>): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  const b: Besedilo = (sl, ang) => (en ? ang : sl);
  if (u.pozabi !== undefined) {
    const ven = await pozabiDovoljen(k.root, u.pozabi);
    const imena = ven.map((x) => cisto(x.ime, 60)).join(", ");
    return ven.length
      ? uspeh(b(`Dovoljenje za ${imena} sem pozabila; naslednjič vas spet vprašam.`, `I forgot the permission for ${imena}; next time I will ask again.`))
      : napaka(b(`Za »${kratko(u.pozabi, 40)}« nimam zapomnjenega dovoljenja.`, `I have no remembered permission for "${kratko(u.pozabi, 40)}".`));
  }
  const vsi = await preberiDovoljene(k.root);
  if (!vsi.length) return uspeh(b("Nobenega programa ne odprem brez vprašanja.", "I open no program without asking."));
  return uspeh(b(`Brez vprašanja odprem (dokler se ukaz ne spremeni): ${vsi.map((x) => cisto(x.ime, 60)).join(", ")}. Prekličete z »pozabi dovoljenje za <program>«.`,
    `I open these without asking (until the command changes): ${vsi.map((x) => cisto(x.ime, 60)).join(", ")}. Revoke with "forget permission for <program>".`));
}

/* ------------------------------------------------------------------ »preklopi na <okno>« */

type OknoNamizja = { xid: string; razred: string; naslov: string; pid: number };
const besede = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Okno brez razreda ali naslova je neznano: zaprto, kot zasebno (posta, klepet, gesla, banka) in Linino. */
const smemo = (o: { razred: string; naslov: string }) => !!o.razred && !!o.naslov && !prepovedanoOkno(o.razred, o.naslov);

/** Celo ime programa ali njegova zadnja beseda (Google-chrome: »chrome«; Gimp-2.10: »gimp«); »google« je samo znamka. */
const imePrograma = (o: OknoNamizja, isci: string) => {
  const r = besede(o.razred).replace(/(?: \d+)+$/, "");
  return r === isci || r.split(" ").at(-1) === isci;
};
/**
 * Okna, ki ustrezajo imenu; zasebnih ne steje in ne izpise. Brez besede »okno« velja samo ime programa (razred okna): naslov strani v
 * brskalniku ne sme ugrabiti stavka za Lino (»preklopi na angleščino«).
 */
export async function oknaZaPreklop(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "preklopi_okno" }>): Promise<OknoNamizja[]> {
  const isci = besede(u.ime);
  const xp = k.program("xprop");
  if (!isci || !xp) return [];
  const sklad = await k.izvedi(xp, ["-root", "_NET_CLIENT_LIST_STACKING"], { timeout: 5000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout)).catch(() => "");
  const okna: OknoNamizja[] = [];
  for (const m of [...sklad.matchAll(/0x[0-9a-fA-F]{1,10}/g)].slice(-60)) {
    const xid = String(parseInt(m[0], 16));
    const d = await k.podatkiOkna(xid);
    if (smemo(d)) okna.push({ xid, ...d });
  }
  const imena = (o: OknoNamizja) => [o.razred, ...(u.izrecno ? [o.naslov] : [])].map(besede);
  const enaka = okna.filter((o) => imePrograma(o, isci) || imena(o).includes(isci));
  return enaka.length ? enaka : okna.filter((o) => imena(o).some((i) => ` ${i} `.includes(` ${isci} `)));
}

async function preklopi(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "preklopi_okno" }>, b: Besedilo): Promise<IzidLokalnega> {
  if (!k.program("xdotool") || !k.program("xprop")) return napaka(b("Manjka program xdotool ali xprop. Namestite ju sami: sudo apt install xdotool x11-utils (Lina ne namešča paketov).", "The program xdotool or xprop is missing. Install them yourself: sudo apt install xdotool x11-utils (Lina does not install packages)."));
  const okna = await oknaZaPreklop(k, u);
  const ime = kratko(u.ime, 80);
  if (!okna.length) return napaka(b(`Okna »${ime}« med okni, ki jih smem upravljati, ni. Zasebnih oken (pošta, klepet, gesla, banka) ne preklapljam.`, `There is no window "${ime}" among the windows I may control. I do not switch to private windows (mail, chat, passwords, bank).`));
  // brez besede »okno« je samo del imena programa premalo (»preklopi na google« je lahko kaj drugega kot Chrome)
  if (okna.length > 1 || (!u.izrecno && !imePrograma(okna[0]!, besede(u.ime)))) {
    const seznam = okna.slice(0, 10).map((o) => `»${citat(o.razred, 40)} – ${citat(o.naslov, 80)}«`).join(", ");
    return { ok: false, izVirov: true, napaka: b(`Katero okno? Imenu »${ime}« ${okna.length > 1 ? "ustreza več oken" : "samo delno ustreza"}: ${seznam}. Recite »preklopi na okno« in naslov.`, `Which window? ${okna.length > 1 ? "Several windows match" : "Only a partial match for"} "${ime}": ${seznam}. Say "switch to window" and the title.`) };
  }
  const o = okna[0]!;
  // zavihek je lahko medtem postal zaseben; id okna se lahko ponovno uporabi
  const prej = await k.podatkiOkna(o.xid);
  if (!smemo(prej) || prej.pid !== o.pid || prej.razred !== o.razred) return napaka(b("Okno se je medtem spremenilo, zato nanj nisem preklopila.", "The window changed in the meantime, so I did not switch to it."));
  await k.xdotool(["windowactivate", "--sync", o.xid]);
  const po = await k.podatkiOkna(o.xid);
  if ((await k.xdotool(["getactivewindow"])) !== o.xid) return napaka(b("Okno se ni postavilo v ospredje.", "The window did not come to the front."));
  if (!smemo(po)) return napaka(b("Okno je medtem postalo zasebno: v njem ne bom naredila ničesar.", "The window became private in the meantime: I will do nothing in it."));
  return { ok: true, izVirov: true, rezultat: b(`V ospredju je okno »${citat(po.razred, 40)} – ${citat(po.naslov, 80)}«.`, `The window "${citat(po.razred, 40)} – ${citat(po.naslov, 80)}" is in front.`) };
}

/* ------------------------------------------------------------------ okno pod Lino: povecaj, pomanjsaj, obnovi, polovica zaslona */

/** Zadnje okno, ki ga je pomanjsala Lina (samo v pomnilniku): »obnovi okno« vrne prav to, ce je se isto in ni zasebno. */
const zadnjePomanjsano = new Map<string, { xid: string; pid: number; razred: string }>();
const POVECANO = "maximized_vert,maximized_horz";
const DEJANJA_OKNA = ["povecaj", "pomanjsaj", "obnovi", "levo", "desno"];
/** Najmanj toliko sme lega odstopati od polovice, da je se potrjena (zaokrozitve upravljalnika oken); sicer za sirino izmerjenega okvirja. */
const NAJMANJSE_ODSTOPANJE_OKNA = 8;

/**
 * Isto okno kot tipke (okno pod Lino, nikoli Linino, zasebno zavrnjeno). Povecanje in lega: wmctrl (xdotool 3.2016 na Mint 22 nima
 * windowstate, tipka upravljalnika oken pa je odvisna od namizja); pomanjsanje: xdotool windowminimize (wmctrl ga ne zna). Uspeh je
 * samo stanje, prebrano PO ukazu (_NET_WM_STATE, xwininfo). Tik pred VSAKIM ukazom, ki spreminja, se znova preverijo »Ustavi vse«,
 * zaklep in istovetnost okna (xid, pid, razred, zasebnost): branja pred njim lahko trajajo vec sekund.
 * shortcut: med zadnjo preverbo in ukazom ostane nekaj milisekund, v katerih se okno se lahko zamenja (X nima »preveri in izvedi«).
 */
async function razporediOkno(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "okno" }>, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  // meja zaupanja: dejanje lahko pride mimo razbiranja; neznano ne sme pasti v »polovico zaslona«
  if (!DEJANJA_OKNA.includes(u.dejanje)) return napaka(b("Neznan ukaz za okno.", "Unknown window command."));
  const xp = k.program("xprop");
  if (!k.program("xdotool") || !xp) return napaka(b("Manjka program xdotool ali xprop. Namestite ju sami: sudo apt install xdotool x11-utils (Lina ne namešča paketov).", "The program xdotool or xprop is missing. Install them yourself: sudo apt install xdotool x11-utils (Lina does not install packages)."));
  const beri = (program: string, args: string[]) => k.izvedi(program, args, { timeout: 5000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout)).catch(() => "");
  const stevila = (s: string) => [...(s.split("=")[1] ?? "").matchAll(/-?\d+/g)].map((m) => Number(m[0]));
  // null = stanja ni mogoce prebrati (ni isto kot »brez stanja«)
  const stanje = async (xid: string) => {
    const s = await beri(xp, ["-id", xid, "_NET_WM_STATE"]);
    return s ? { max: /MAXIMIZED_VERT/.test(s) && /MAXIMIZED_HORZ/.test(s), skrito: /_NET_WM_STATE_HIDDEN/.test(s) } : null;
  };
  const pocakaj = odv.pocakaj ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // upravljalnik oken ukaz izvede z zamikom: nekaj branj, z mejo tudi v casu
  const potrdi = async (pogoj: () => Promise<boolean>) => {
    for (let i = 0, konec = Date.now() + 4000; i < 5 && Date.now() < konec; i++) {
      if (await pogoj()) return true;
      await pocakaj(200);
    }
    return false;
  };
  const opis = (d: { razred: string; naslov: string }) => b(`»${citat(d.razred, 40)} – ${citat(d.naslov, 80)}«`, `"${citat(d.razred, 40)} – ${citat(d.naslov, 80)}"`);
  const da = (sl: string, en: string): IzidLokalnega => ({ ok: true, izVirov: true, rezultat: b(sl, en) });
  const ne = (sl: string, en: string): IzidLokalnega => ({ ok: false, izVirov: true, napaka: b(sl, en) });
  const zamenjano = () => napaka(b("Okno se je medtem spremenilo, zato nisem naredila ničesar.", "The window changed in the meantime, so I did nothing."));
  type Cilj = { xid: string; pid: number; razred: string };
  const isto = (d: { razred: string; naslov: string; pid: number }, c: Cilj) => smemo(d) && d.pid === c.pid && d.razred === c.razred;
  /** Tik pred ukazom, ki spreminja; null = naprej. podLino: cilj mora biti se vedno okno pod Lino (pomanjsano okno to ni). */
  const varuh = async (c: Cilj, podLino: boolean): Promise<IzidLokalnega | null> => {
    if (!/^\d{1,12}$/.test(c.xid)) return zamenjano();
    // pocasna branja najprej (xprop, do 5 s): po njih se istovetnost okna prebere znova, sicer bi veljala za id, ki ga je medtem dobilo drugo okno
    if (!podLino && !(await stanje(c.xid))?.skrito) return zamenjano();
    const zaklenjeno = await k.zaklep(false);
    if (zaklenjeno) return napaka(zaklenjeno);
    if (podLino) {
      const o = await k.oknoVOspredju();
      if (typeof o === "string" || o.xid !== c.xid || !isto(o, c)) return zamenjano();
    } else if (!isto(await k.podatkiOkna(c.xid), c)) return zamenjano();
    // »Ustavi vse« je zadnje branje pred ukazom
    return (await ustavljenoVse(k.root)) ? napaka(ustavljeno(b)) : null;
  };
  /** Po potrjenem stanju: isto okno se enkrat; izpise se ime, prebrano PO ukazu. */
  const koncaj = async (c: Cilj, uspeh: (ime: string) => IzidLokalnega): Promise<IzidLokalnega> => {
    const d = await k.podatkiOkna(c.xid);
    return isto(d, c) ? uspeh(opis(d)) : ne("Ukaz sem poslala, okno pa se je medtem spremenilo, zato izida ne potrdim.", "I sent the command, but the window changed in the meantime, so I do not confirm the result.");
  };

  const z = u.dejanje === "obnovi" ? zadnjePomanjsano.get(k.root) : undefined;
  if (z) {
    // id okna se lahko ponovno uporabi, zavihek je lahko medtem postal zaseben; ob neujemanju NE preidemo na okno v ospredju
    const d = await k.podatkiOkna(z.xid);
    if (d.pid !== z.pid || d.razred !== z.razred) {
      // dokoncno (okno zaprto ali id pri drugem programu): zapis nima vec pomena, sicer bi »obnovi okno« obticalo za vedno
      zadnjePomanjsano.delete(k.root);
      return ne("Okna, ki sem ga pomanjšala, ni več (zaprto ali zamenjano), zato nisem obnovila ničesar.", "The window I minimized is gone (closed or replaced), so I restored nothing.");
    }
    if (!smemo(d)) return napaka(b("Okno, ki sem ga pomanjšala, je zdaj zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja.", "The window I minimized is now private (mail, chat, passwords, bank): Lina does not control it."));
    const s = await stanje(z.xid);
    if (!s) return napaka(b("Stanja okna ne morem prebrati (xprop), zato nisem naredila ničesar.", "I cannot read the window's state (xprop), so I did nothing."));
    if (!s.skrito) {
      zadnjePomanjsano.delete(k.root);
      return ne(`Okno ${opis(d)} ni več pomanjšano, zato nisem naredila ničesar.`, `The window ${opis(d)} is no longer minimized, so I did nothing.`);
    }
    const stop = await varuh(z, false);
    if (stop) return stop;
    // zavrnjen klic ni izjema za klicatelja: izid pove branje stanja
    await k.xdotool(["windowactivate", "--sync", z.xid]).catch(() => undefined);
    // zapis se zbrise sele po potrjeni obnovi
    if (!(await potrdi(async () => (await stanje(z.xid))?.skrito === false))) return ne(`Ukaz sem poslala, a ni potrjeno: okno ${opis(d)} je še pomanjšano.`, `I sent the command, but it is not confirmed: the window ${opis(d)} is still minimized.`);
    zadnjePomanjsano.delete(k.root);
    return koncaj(z, (ime) => da(`Okno ${ime} je spet na zaslonu.`, `The window ${ime} is back on screen.`));
  }
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return napaka(o);
  if (!smemo(o)) return napaka(b("Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja.", "The window under Lina is private (mail, chat, passwords, bank): Lina does not control it."));
  const ime = opis(o);
  const st = await stanje(o.xid);
  if (!st) return napaka(b("Stanja okna ne morem prebrati (xprop), zato nisem naredila ničesar.", "I cannot read the window's state (xprop), so I did nothing."));
  const nepotrjeno = () => ne(`Ukaz sem poslala, a ni potrjeno: okno ${ime} se ni spremenilo (upravljalnik oken ukaza ni izvedel).`, `I sent the command, but it is not confirmed: the window ${ime} did not change (the window manager did not carry it out).`);
  if (u.dejanje === "pomanjsaj") {
    const stop = await varuh(o, true);
    if (stop) return stop;
    // zavrnjen klic je lahko okno vseeno pomanjsal: izid (in zapis za »obnovi okno«) pove branje stanja
    await k.xdotool(["windowminimize", o.xid]).catch(() => undefined);
    if (!(await potrdi(async () => (await stanje(o.xid))?.skrito === true))) return nepotrjeno();
    zadnjePomanjsano.set(k.root, { xid: o.xid, pid: o.pid, razred: o.razred });
    return koncaj(o, (n) => da(`Okno ${n} je pomanjšano. Vrnete ga z »obnovi okno«.`, `The window ${n} is minimized. Bring it back with "restore window".`));
  }
  const wm = k.program("wmctrl");
  if (!wm) return napaka(b("Manjka program wmctrl. Namestite ga sami: sudo apt install wmctrl (Lina ne namešča paketov).", "The program wmctrl is missing. Install it yourself: sudo apt install wmctrl (Lina does not install packages)."));
  /** Varuh in ukaz skupaj: wmctrl ne gre nikoli brez preverbe tik pred njim. */
  const wmctrl = async (...args: string[]): Promise<IzidLokalnega | null> => {
    const stop = await varuh(o, true);
    if (stop) return stop;
    await beri(wm, ["-i", "-r", o.xid, ...args]);
    return null;
  };
  const jePovecano = async (da_: boolean) => (await stanje(o.xid))?.max === da_;
  if (u.dejanje === "povecaj") {
    if (st.max) return da(`Okno ${ime} je že povečano.`, `The window ${ime} is already maximized.`);
    const stop = await wmctrl("-b", `add,${POVECANO}`);
    if (stop) return stop;
    return (await potrdi(() => jePovecano(true))) ? koncaj(o, (n) => da(`Okno ${n} je povečano čez zaslon.`, `The window ${n} is maximized.`)) : nepotrjeno();
  }
  if (u.dejanje === "obnovi") {
    if (!st.max) return ne(`Okno ${ime} ni povečano in nobenega okna nisem pomanjšala, zato ni kaj obnoviti.`, `The window ${ime} is not maximized and I have not minimized any window, so there is nothing to restore.`);
    const stop = await wmctrl("-b", `remove,${POVECANO}`);
    if (stop) return stop;
    return (await potrdi(() => jePovecano(false))) ? koncaj(o, (n) => da(`Okno ${n} ni več povečano.`, `The window ${n} is no longer maximized.`)) : nepotrjeno();
  }
  // polovica zaslona
  const obseg = () => k.obsegOkna(o.xid).catch(() => null);
  const wa = stevila(await beri(xp, ["-root", "_NET_WORKAREA"]));
  if (wa.length < 4) return napaka(b("Velikosti zaslona ali okna ne morem prebrati, zato okna nisem premaknila.", "I cannot read the size of the screen or the window, so I did not move it."));
  // brez seznama monitorjev bi ob dveh zaslonih »polovica« pomenila polovico skupne povrsine
  const xr = k.program("xrandr");
  if (!xr) return napaka(b("Manjka program xrandr. Namestite ga sami: sudo apt install x11-xserver-utils (Lina ne namešča paketov).", "The program xrandr is missing. Install it yourself: sudo apt install x11-xserver-utils (Lina does not install packages)."));
  // odmik monitorja levo ali nad izhodiscem je negativen (»+-1920+0«)
  const monitorji = [...(await beri(xr, ["--listactivemonitors"])).matchAll(/ (\d+)\/\d+x(\d+)\/\d+\+(-?\d+)\+(-?\d+) /g)].map((m) => ({ x: Number(m[3]), y: Number(m[4]), w: Number(m[1]), h: Number(m[2]) }));
  if (!monitorji.length) return napaka(b("Monitorjev ne morem prebrati (xrandr), zato okna nisem premaknila.", "I cannot read the monitors (xrandr), so I did not move the window."));
  const okvir = stevila(await beri(xp, ["-id", o.xid, "_NET_FRAME_EXTENTS"]));
  const [levo, desno, zgoraj, spodaj] = okvir.length === 4 ? (okvir as [number, number, number, number]) : [0, 0, 0, 0];
  /** Cilj iz lege okna pred ukazom (monitor, na katerem lastnik okno vidi); niz = razlog, zakaj okna ne premaknem. */
  const izracun = (g: Awaited<ReturnType<typeof obseg>>) => {
    if (!g) return b("Velikosti zaslona ali okna ne morem prebrati, zato okna nisem premaknila.", "I cannot read the size of the screen or the window, so I did not move it.");
    // shortcut: _NET_WORKAREA je ena za vse monitorje, zato velja njen presek z monitorjem okna (pult na notranjem robu ni odstet); natancno ob _GTK_WORKAREAS_D0
    const [cx, cy] = [g.X + g.WIDTH / 2, g.Y + g.HEIGHT / 2];
    const m = monitorji.find((q) => cx >= q.x && cx < q.x + q.w && cy >= q.y && cy < q.y + q.h);
    // sredisce zunaj vseh prebranih monitorjev: ugibanje (prvi monitor) bi okno odpeljalo na drug zaslon
    if (!m) return b("Ne morem ugotoviti, na katerem monitorju je okno, zato ga nisem premaknila.", "I cannot tell which monitor the window is on, so I did not move it.");
    const [x0, y0, x1, y1] = [Math.max(m.x, wa[0]!), Math.max(m.y, wa[1]!), Math.min(m.x + m.w, wa[0]! + wa[2]!), Math.min(m.y + m.h, wa[1]! + wa[3]!)];
    const p = x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : m;
    const w = Math.floor(p.w / 2), x = u.dejanje === "desno" ? p.x + p.w - w : p.x;
    // wmctrl -e dobi zunanji kot okvirja in velikost vsebine; xwininfo vrne lego vsebine: pricakovana lega je zato x + levi rob
    const cilj = { X: x + levo, Y: p.y + zgoraj, WIDTH: w - levo - desno, HEIGHT: p.h - zgoraj - spodaj };
    if (cilj.WIDTH < 100 || cilj.HEIGHT < 100) return b("Zaslon je premajhen za polovico okna.", "The screen is too small for half a window.");
    return { ukaz: `0,${x},${p.y},${cilj.WIDTH},${cilj.HEIGHT}`, cilj };
  };
  // pred odstranitvijo povecanja: zavrnitev ne sme pustiti spremenjenega okna
  const izracunano = izracun(await obseg());
  if (typeof izracunano === "string") return napaka(izracunano);
  const { cilj } = izracunano;
  if (st.max) {
    const stop = await wmctrl("-b", `remove,${POVECANO}`);
    if (stop) return stop;
    // povecano okno premika ne uposteva: brez potrjene odstranitve se premik ne poslje
    if (!(await potrdi(() => jePovecano(false)))) return ne(`Povečanja okna ${ime} nisem mogla odstraniti (ni potrjeno), zato ga nisem premaknila.`, `I could not remove the maximized state of the window ${ime} (not confirmed), so I did not move it.`);
  }
  const stop = await wmctrl("-e", izracunano.ukaz);
  if (stop) return stop;
  // lega velja samo, ce je prebrana PO ukazu: stara lega ni dokaz. Odstopati sme najvec za izmerjeni okvir (isti koordinatni sistem kot cilj)
  const odstopanje = Math.max(NAJMANJSE_ODSTOPANJE_OKNA, levo + desno, zgoraj + spodaj);
  let po: Awaited<ReturnType<typeof obseg>> = null;
  const naMestu = await potrdi(async () => {
    po = await obseg();
    return !!po && (["X", "Y", "WIDTH", "HEIGHT"] as const).every((i) => Math.abs(po![i] - cilj[i]) <= odstopanje);
  });
  const lega = po as Awaited<ReturnType<typeof k.obsegOkna>>;
  if (!naMestu) {
    return lega ? ne(`Ukaz sem poslala, a ni potrjeno: okno ${ime} je na ${lega.X}, ${lega.Y}, veliko ${lega.WIDTH} × ${lega.HEIGHT}.`, `I sent the command, but it is not confirmed: the window ${ime} is at ${lega.X}, ${lega.Y}, size ${lega.WIDTH} × ${lega.HEIGHT}.`)
      : ne(`Ukaz sem poslala, lege okna ${ime} pa ne morem prebrati, zato premika ne potrdim.`, `I sent the command but cannot read the position of the window ${ime}, so I do not confirm the move.`);
  }
  return koncaj(o, (n) => (u.dejanje === "levo" ? da(`Okno ${n} je na levi polovici zaslona.`, `The window ${n} is on the left half of the screen.`) : da(`Okno ${n} je na desni polovici zaslona.`, `The window ${n} is on the right half of the screen.`)));
}

/* ------------------------------------------------------------------ glasnost */

/** ravni: surove vrednosti po kanalih (vrnitev ohrani ravnovesje); odstotek: najglasnejsi kanal. */
type Zvok = { izhod: string; ravni: string[]; odstotek: number; utisan: boolean };
const KORAK_GLASNOSTI = 10;
/** Zadnja Linina sprememba za »glasnost nazaj« (samo v pomnilniku). */
const zadnjaGlasnost = new Map<string, { prej: Zvok; po: Zvok }>();
const enakZvok = (a: Zvok, c: Zvok) => a.izhod === c.izhod && a.utisan === c.utisan && a.ravni.join() === c.ravni.join();

async function glasnost(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "glasnost" }>, b: Besedilo): Promise<IzidLokalnega> {
  const pa = k.program("pactl");
  if (!pa) return napaka(b("Manjka program pactl. Namestite ga sami: sudo apt install pulseaudio-utils (Lina ne namešča paketov).", "The program pactl is missing. Install it yourself: sudo apt install pulseaudio-utils (Lina does not install packages)."));
  // zvok je v lastnikovi seji: ozkoOkolje ob Lininem zaslonu kaze v Linino mapo seje, kjer zvocnega streznika ni; C = izpis, ki ga beremo
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  for (const i of ["HOME", "XDG_RUNTIME_DIR", "PULSE_SERVER"]) if (k.okolje()[i]) env[i] = k.okolje()[i];
  const pactl = (...args: string[]) => k.izvedi(pa, args, { timeout: 5000, env }).then((r) => k.besedilo(r.stdout).trim()).catch(() => null);
  const preberi = async (): Promise<Zvok | null> => {
    const izhod = await pactl("get-default-sink");
    if (!izhod || !/^[^\s-]\S{0,250}$/.test(izhod)) return null;
    const ravni = [...((await pactl("get-sink-volume", izhod)) ?? "").matchAll(/:\s*(\d{1,9})\s*\/\s*(\d{1,4})%/g)];
    const utisan = /^Mute:\s*(yes|no)$/m.exec((await pactl("get-sink-mute", izhod)) ?? "")?.[1];
    return ravni.length && utisan ? { izhod, ravni: ravni.map((m) => m[1]!), odstotek: Math.max(...ravni.map((m) => Number(m[2]))), utisan: utisan === "yes" } : null;
  };

  const prej = await preberi();
  if (!prej) return napaka(b("Glasnosti računalnika ne morem prebrati, zato je nisem spremenila.", "I cannot read the computer's volume, so I did not change it."));
  const cilj = { odstotek: prej.odstotek, utisan: prej.utisan };
  const ukazi: string[][] = [];
  if (u.dejanje === "nastavi") {
    // meja zaupanja: raven lahko pride iz shranjenega postopka
    if (!Number.isInteger(u.raven) || u.raven < 0 || u.raven > 100) return napaka(b("Glasnost je lahko od 0 do 100.", "The volume can be from 0 to 100."));
    cilj.odstotek = u.raven;
    ukazi.push(["set-sink-volume", prej.izhod, `${u.raven}%`]);
  } else if (u.dejanje === "znizaj") {
    cilj.odstotek = Math.max(0, prej.odstotek - KORAK_GLASNOSTI);
    ukazi.push(["set-sink-volume", prej.izhod, `-${KORAK_GLASNOSTI}%`]);
  } else if (u.dejanje === "zvisaj") {
    // nad 100 % je ojacenje (popacen zvok): tja Lina ne gre, ze visje vrednosti pa ne zniza
    const korak = Math.max(0, Math.min(KORAK_GLASNOSTI, 100 - prej.odstotek));
    cilj.odstotek += korak;
    if (korak) ukazi.push(["set-sink-volume", prej.izhod, `+${korak}%`]);
  } else if (u.dejanje === "utisaj" || u.dejanje === "vklopi") {
    cilj.utisan = u.dejanje === "utisaj";
    ukazi.push(["set-sink-mute", prej.izhod, cilj.utisan ? "1" : "0"]);
  } else {
    const z = zadnjaGlasnost.get(k.root);
    if (!z) return napaka(b("Nimam prejšnje glasnosti, ki bi jo lahko vrnila.", "I have no previous volume to restore."));
    zadnjaGlasnost.delete(k.root);
    if (!enakZvok(prej, z.po)) return napaka(b("Glasnost ali izhod zvoka se je medtem spremenil, zato stare vrednosti nisem vrnila.", "The volume or the sound output changed in the meantime, so I did not restore the old value."));
    Object.assign(cilj, { odstotek: z.prej.odstotek, utisan: z.prej.utisan });
    ukazi.push(["set-sink-volume", prej.izhod, ...z.prej.ravni], ["set-sink-mute", prej.izhod, z.prej.utisan ? "1" : "0"]);
  }
  let poslano = true;
  for (const x of ukazi) poslano = poslano && (await pactl(...x)) !== null;
  const po = await preberi();
  if (po && u.dejanje !== "nazaj" && !enakZvok(prej, po)) zadnjaGlasnost.set(k.root, { prej, po });
  // odstotek je zaokrozen
  if (!poslano || !po || po.izhod !== prej.izhod || po.utisan !== cilj.utisan || Math.abs(po.odstotek - cilj.odstotek) > 1) {
    return napaka(b("Sprememba glasnosti ni potrjena.", "The volume change is not confirmed.") + (po ? b(` Zdaj je ${po.odstotek} %${po.utisan ? ", zvok je utišan" : ""}.`, ` It is now ${po.odstotek}%${po.utisan ? ", sound is muted" : ""}.`) : ""));
  }
  if (po.utisan) return uspeh(b(`Zvok računalnika je utišan (glasnost ${po.odstotek} %). Za vklop recite »vklopi zvok računalnika«.`, `The computer's sound is muted (volume ${po.odstotek}%). To turn it on, say "unmute the computer".`));
  return uspeh(b(`Glasnost računalnika je ${po.odstotek} %.`, `The computer's volume is ${po.odstotek}%.`));
}

/* ------------------------------------------------------------------ predvajanje medijev (MPRIS) */

const IME_MPRIS = /^org\.mpris\.MediaPlayer2\.[A-Za-z0-9_.-]+$/;
const POT_MPRIS = "/org/mpris/MediaPlayer2";
/** playerctld (playerctl-daemon.c): posrednik, ki pod tem imenom klice preda dejavnemu predvajalniku - ob pravem predvajalniku je dvojnik. */
const POSREDNIK_MPRIS = "org.mpris.MediaPlayer2.playerctld";
const NAJVEC_PREDVAJALNIKOV = 32;
const METODA_MPRIS = { premor: "Pause", nadaljuj: "Play", naslednja: "Next", prejsnja: "Previous" } as const;

/**
 * Vrednost kljuca (niz ali objectpath) iz izpisa gdbus za lastnost Metadata (a{sv} v besedilni obliki GVariant:
 * `(<{'mpris:trackid': <objectpath '/a'>, …}>,)`); null = ga ni ali je prazen. Nizi se berejo z narekovaji in ubeznicami, kljuc velja samo
 * na ravni slovarja: naslov skladbe (tuje besedilo), ki vsebuje »'mpris:trackid': <'x'>«, ni kljuc. Vrednost je surova (za primerjavo, ne za izpis).
 */
export function poljeSkladbe(izpis: string, kljuc: string): string | null {
  let globina = 0;
  for (let i = 0; i < izpis.length; i++) {
    const c = izpis[i]!;
    if (c === "'" || c === '"') {
      let j = i + 1;
      let niz = "";
      for (; j < izpis.length && izpis[j] !== c; j++) {
        if (izpis[j] === "\\") j++;
        niz += izpis[j] ?? "";
      }
      if (j >= izpis.length) return null;
      if (globina === 3 && niz === kljuc) return /^: <(?:objectpath )?(['"])((?:\\.|(?!\1)[^\\])+)\1>/s.exec(izpis.slice(j + 1))?.[2] ?? null;
      i = j;
    } else if ("([{<".includes(c)) globina++;
    else if (")]}>".includes(c)) globina--;
  }
  return null;
}
export const idSkladbe = (izpis: string): string | null => poljeSkladbe(izpis, "mpris:trackid");

/** Premor, nadaljevanje in skok na skladbo v predvajalniku lastnikove seje (MPRIS prek gdbus; playerctl ni potreben). */
/**
 * Premor deluje tudi ob zaklenjenem zaslonu (lastnik 27. 12. 2026). Odgovor takrat ne pove imena predvajalnika (naslova in vira skladbe ni v
 * nobenem odgovoru): kdor stoji ob zaklenjenem racunalniku, ne izve, kaj se predvaja. Zaklep se prebere pred delom in po njem (zaklep vmes).
 */
async function predvajanje(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "predvajanje" }>, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  if (u.dejanje !== "premor") return predvajanjeOdklenjeno(k, u, odv, b);
  const prej = (await k.zaklep(true)) !== null;
  const i = await predvajanjeOdklenjeno(k, u, odv, b);
  // izVirov = odgovor nosi besedilo predvajalnika (ime); drugi odgovori (ni predvajalnika, »Ustavi vse«, manjka gdbus) so ze splosni
  if (!i.izVirov || !(prej || (await k.zaklep(true)) !== null)) return i;
  if (!i.ok) return { ok: false, napaka: b("Predvajanja nisem ustavila ali tega ne morem potrditi. Podrobnosti povem, ko bo zaslon odklenjen.", "I did not pause playback, or I cannot confirm it. I will give details once the screen is unlocked.") };
  return { ok: true, rezultat: /že ne predvaja|already not playing/.test(i.rezultat) ? b("Nič se ne predvaja.", "Nothing is playing.") : b("Predvajanje je na premoru.", "Playback is paused.") };
}

async function predvajanjeOdklenjeno(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "predvajanje" }>, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  // meja zaupanja: dejanje lahko pride mimo razbiranja
  if (!Object.hasOwn(METODA_MPRIS, u.dejanje)) return napaka(b("Neznan ukaz za predvajanje.", "Unknown playback command."));
  const gd = k.program("gdbus");
  if (!gd) return napaka(b("Manjka program gdbus. Namestite ga sami: sudo apt install libglib2.0-bin (Lina ne namešča paketov).", "The program gdbus is missing. Install it yourself: sudo apt install libglib2.0-bin (Lina does not install packages)."));
  // predvajalniki so na vodilu lastnikove seje (kot zvok), ne na vodilu Lininega zaslona
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  for (const i of ["HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) if (k.okolje()[i]) env[i] = k.okolje()[i];
  const zazeni = (cilj: string, pot: string, metoda: string, ...args: string[]) =>
    k.izvedi(gd, ["call", "--session", "--dest", cilj, "--object-path", pot, "--method", metoda, ...args], { timeout: 5000, env }).then((r) => k.besedilo(r.stdout).trim());
  const klic = (cilj: string, pot: string, metoda: string, ...args: string[]) => zazeni(cilj, pot, metoda, ...args).catch(() => null);
  const surova = (ime: string, vmesnik: string, l: string) => klic(ime, POT_MPRIS, "org.freedesktop.DBus.Properties.Get", vmesnik, l);
  // gdbus niz izpise z ubeznicami GVariant (\n, \u001b, \\); brez razclenitve bi v imenu predvajalnika ostale njihove crke
  const lastnost = async (ime: string, vmesnik: string, l: string) => /^\(<(['"])(.*)\1>,\)$/s.exec((await surova(ime, vmesnik, l)) ?? "")?.[2]
    ?.replace(/\\(?:u([0-9a-f]{4})|U([0-9a-f]{8})|(.))/gs, (_, u?: string, U?: string, z?: string) => (z === undefined ? String.fromCodePoint(parseInt((u ?? U)!, 16)) : (({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", a: "\x07" }) as Record<string, string>)[z] ?? z)) ?? null;
  const stanje = (ime: string) => lastnost(ime, "org.mpris.MediaPlayer2.Player", "PlaybackStatus");
  // identiteta je besedilo tujega programa: v odgovoru je CITAT v narekovajih (brez krmilnih znakov, ubeznic in lastnih narekovajev, skrajsan);
  // brez nje konec imena z vodila
  const naziv = async (ime: string) => {
    const n = citat((await lastnost(ime, "org.mpris.MediaPlayer2", "Identity")) || ime.slice("org.mpris.MediaPlayer2.".length), 40);
    return b(`»${n}«`, `"${n}"`);
  };
  const pocakaj = odv.pocakaj ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const imena = await klic("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.ListNames");
  if (imena === null) return napaka(b("Seznama predvajalnikov ne morem prebrati (vodilo seje ne odgovori), zato nisem naredila ničesar.", "I cannot read the list of media players (the session bus does not answer), so I did nothing."));
  // najprej posamezna imena, sele nato vzorec na celem imenu: del sumljivega imena ne sme postati cilj klica
  const vsaVodila = [...imena.matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2] ?? "").filter((i) => i.length <= 255 && IME_MPRIS.test(i));
  // posrednik ob pravem predvajalniku bi vedno dal »vec predvajalnikov«; sam ostane cilj. Drugih podvojitev (razsiritev brskalnika ob
  // brskalniku) ne zdruzujemo na pamet: ob njih Lina vprasa, katerega
  const vodila = vsaVodila.length > 1 ? vsaVodila.filter((i) => i !== POSREDNIK_MPRIS) : vsaVodila;
  // stanje se prebere VSEM: odrezan seznam bi lahko izpustil ravno tistega, ki predvaja (lazen »že ne predvaja«)
  if (vodila.length > NAJVEC_PREDVAJALNIKOV) return napaka(b(`Preveč predvajalnikov na vodilu seje (${vodila.length}): ne morem zanesljivo ugotoviti, kateri predvaja, zato nisem naredila ničesar.`, `Too many media players on the session bus (${vodila.length}): I cannot reliably tell which one is playing, so I did nothing.`));
  if (!vodila.length) return napaka(b("Noben predvajalnik ni odprt: nič se ne predvaja.", "No media player is open: nothing is playing."));
  // hkrati: vsako branje ima rok 5 s in tece v vrsti miske; zaporedno bi 32 obviselih predvajalnikov vrsto drzalo 160 s
  const vsi = (await Promise.all(vodila.map(async (ime) => ({ ime, stanje: await stanje(ime) })))).filter((p): p is { ime: string; stanje: string } => !!p.stanje);
  // neberljiv predvajalnik je lahko ravno tisti, ki predvaja: brez znanega Playing (in pri »nadaljuj«) ni varne izbire
  // (tudi ob drugem, ki javi Playing: ukaz bi sel berljivemu, lastnik pa je morda mislil tistega, ki ne odgovori)
  if (vsi.length < vodila.length) vsi.length = 0;
  if (!vsi.length) return napaka(b("Stanja predvajalnika ne morem prebrati, zato nisem naredila ničesar.", "I cannot read the player's state, so I did nothing."));
  const igrajo = vsi.filter((p) => p.stanje === "Playing");
  const nazivi = async (p: typeof vsi) => (await Promise.all(p.map((x) => naziv(x.ime)))).join(", ");
  // »nadaljuj« velja predvajalniku, ki ne predvaja; drugo tistemu, ki predvaja (sicer edinemu)
  const kandidati = u.dejanje === "nadaljuj" ? vsi.filter((p) => p.stanje !== "Playing") : igrajo.length ? igrajo : vsi;
  if (!kandidati.length) {
    const s = await nazivi(vsi);
    return { ok: true, izVirov: true, rezultat: vsi.length > 1 ? b(`${s} že predvajajo.`, `${s} are already playing.`) : b(`${s} že predvaja.`, `${s} is already playing.`) };
  }
  if (kandidati.length > 1) {
    const s = await nazivi(kandidati);
    return { ok: false, izVirov: true, napaka: u.dejanje !== "nadaljuj" && igrajo.length
      ? b(`Hkrati predvaja več predvajalnikov (${s}). Ne vem, katerega mislite, zato nisem naredila ničesar.`, `Several players are playing at once (${s}). I do not know which one you mean, so I did nothing.`)
      : b(`Več odprtih predvajalnikov ne predvaja (${s}). Ne vem, katerega mislite, zato nisem naredila ničesar.`, `Several open players are not playing (${s}). I do not know which one you mean, so I did nothing.`) };
  }
  const cilj = kandidati[0]!;
  const n = await naziv(cilj.ime);
  const da = (sl: string, en: string): IzidLokalnega => ({ ok: true, izVirov: true, rezultat: b(sl, en) });
  const ne = (sl: string, en: string): IzidLokalnega => ({ ok: false, izVirov: true, napaka: b(sl, en) });
  if (u.dejanje === "premor" && cilj.stanje !== "Playing") return da(`${n} že ne predvaja.`, `${n} is already not playing.`);
  const skok = u.dejanje === "naslednja" || u.dejanje === "prejsnja";
  // trojica id + naslov + vir: Firefox ima stalen mpris:trackid in ob preskoku zamenja samo naslov ali vir
  const skladba = async (): Promise<Array<string | null>> => {
    const m = (await surova(cilj.ime, "org.mpris.MediaPlayer2.Player", "Metadata")) ?? "";
    return ["mpris:trackid", "xesam:title", "xesam:url"].map((kljuc) => poljeSkladbe(m, kljuc));
  };
  const prej = skok ? await skladba() : [];
  // branja lahko trajajo (vsako do 5 s): »Ustavi vse« in zaklep lastnikove seje veljata tik preden gre ukaz predvajalniku
  // vsako stanje se prebere enkrat: vrsta razloga ne sme biti odvisna od drugega branja
  // premor sme tudi ob zaklenjenem zaslonu; nadaljevanje in preskok ne
  const zaklenjeno = u.dejanje === "premor" ? null : await k.zaklep(true);
  if (zaklenjeno) return predvajanjeZavrnjeno(k, zaklenjeno, true);
  // »Ustavi vse« je zadnje branje pred ukazom
  if (await ustavljenoVse(k.root)) return napaka(ustavljeno(b));
  // iztek roka (nas ali gdbusov) ali prekinjen klic: ukaz je morda ze prisel do predvajalnika, zato o izidu odloci branje stanja, ne napaka
  const poslano = await zazeni(cilj.ime, POT_MPRIS, `org.mpris.MediaPlayer2.Player.${METODA_MPRIS[u.dejanje]}`).then(() => "sprejet" as const, (e: unknown) => {
    const n = e as { killed?: boolean; signal?: unknown; stderr?: unknown } | null;
    return n?.killed || n?.signal || /Timeout was reached|timed out|ETIMEDOUT/i.test(`${String(n?.stderr ?? "")} ${String(e)}`) ? ("neznano" as const) : ("zavrnjen" as const);
  });
  if (poslano === "zavrnjen") return ne(`Predvajalnik ${n} ukaza ni sprejel.`, `The player ${n} did not accept the command.`);
  if (skok) {
    const [kateroSl, kateroEn] = u.dejanje === "naslednja" ? ["naslednjo", "next"] : ["prejšnjo", "previous"];
    // uspeh je samo sprememba katerega od podatkov o skladbi, prebranih pred ukazom in po njem (podatek, ki ga po ukazu ni, ni dokaz)
    for (let i = 0, konec = Date.now() + 4000; prej.some((x) => x !== null) && i < 5 && Date.now() < konec; i++) {
      const po = await skladba();
      if (po.some((x, st) => x !== null && prej[st] !== null && x !== prej[st])) return da(`${n} predvaja ${kateroSl} skladbo.`, `${n} is playing the ${kateroEn} track.`);
      await pocakaj(200);
    }
    // nespremenjeni podatki niso dokaz, da skladba ni zamenjana (isti naslov, konec seznama, predvajalnik brez podatkov), iztek roka klica
    // pa ne, da ukaz ni prisel. ok: ukaz je bil poslan in ni zavrnjen; »ni uspelo« bi lastnika ali model v pogovoru napeljalo k ponovitvi
    // in dvojnemu preskoku (prek MCP predvajanje ni dovoljeno, zato to ni razlog)
    return da(`Predvajalniku ${n} sem poslala ukaz za ${kateroSl} skladbo; ne morem potrditi, ali se je skladba zamenjala.`, `I sent ${n} the command for the ${kateroEn} track; I cannot confirm whether the track changed.`);
  }
  // predvajalniki stanje objavijo z zamikom: nekaj branj, z mejo tudi v casu
  const hoce = u.dejanje === "nadaljuj";
  let po: string | null = null;
  for (let i = 0, konec = Date.now() + 4000; i < 5 && Date.now() < konec; i++) {
    po = await stanje(cilj.ime);
    if (po && (po === "Playing") === hoce) return hoce ? da(`${n} spet predvaja.`, `${n} is playing again.`) : da(`${n} je na premoru.`, `${n} is paused.`);
    await pocakaj(200);
  }
  if (!po) return ne(`Predvajalniku ${n} sem poslala ukaz, stanja pa ne morem prebrati, zato ga ne morem potrditi.`, `I sent ${n} the command but cannot read its state, so I cannot confirm it.`);
  return hoce ? ne(`Predvajalnik ${n} ukaza ni izvedel: ne predvaja.`, `The player ${n} did not carry out the command: it is not playing.`) : ne(`Predvajalnik ${n} ukaza ni izvedel: še vedno predvaja.`, `The player ${n} did not carry out the command: it is still playing.`);
}

/* ------------------------------------------------------------------ zaklep */

async function zakleni(k: Kontekst, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  if ((await k.stanjeZaklepa()) === "zaklenjen") return uspeh(b("Računalnik je že zaklenjen.", "The computer is already locked."));
  const lc = k.program("loginctl");
  if (!lc) return napaka(b("Zaklepa ni mogoče sprožiti (manjka loginctl). Zaklenite sami.", "Locking is not possible (loginctl is missing). Please lock it yourself."));
  // ista seja, kot jo bere stanjeZaklepa (upravljanje-zaslona.server.ts)
  const id = k.okolje().XDG_SESSION_ID ?? "";
  const poslano = await k.izvedi(lc, ["lock-session", /^[A-Za-z0-9]{1,16}$/.test(id) ? id : "auto"], { timeout: 5000, env: k.ozkoOkolje() }).then(() => true, () => false);
  if (!poslano) return napaka(b("Zaklep ni uspel. Zaklenite sami.", "Locking failed. Please lock it yourself."));
  let s: StanjeZaklepa = "odklenjen";
  // meja tudi v casu: ohranjevalnik, ki ne odgovori, vzame do 2 s na branje
  for (let i = 0, konec = Date.now() + 4000; i < 10 && Date.now() < konec; i++) {
    s = await k.stanjeZaklepa();
    if (s === "zaklenjen") return uspeh(b("Računalnik je zaklenjen.", "The computer is locked."));
    if (s === "zakrit") return uspeh(b("Zaslon je po ukazu za zaklep zakrit. Ali odklep zahteva geslo, določajo nastavitve računalnika; tega od tu ne vidim.", "The screen is covered after the lock command. Whether unlocking needs a password depends on the computer's settings; I cannot see that from here."));
    await (odv.pocakaj ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(300);
  }
  if (s === "neznano") return napaka(b("Ukaz za zaklep sem poslala, ohranjevalnik zaslona ali vodilo seje pa ne odgovori, zato zaklepa ne morem potrditi. Preverite zaslon.", "I sent the lock command, but the screen saver or the session bus does not answer, so I cannot confirm the lock. Please check the screen."));
  return napaka(b("Ukaz za zaklep sem poslala, zaklepa pa ne morem potrditi. Preverite zaslon.", "I sent the lock command but cannot confirm the lock. Please check the screen."));
}
