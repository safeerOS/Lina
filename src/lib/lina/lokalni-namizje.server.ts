/**
 * Lokalni ukazi za namizje, ki niso dejanja v oknu: »odpri <nameščen program>«, »preklopi na <okno>«, glasnost in zaklep.
 * Klice jih samo izvediUkaz (lokalni-ukazi.server.ts), ko so vrata ze odprta (stikali, dry-run, zaklep, »Ozadje«); »Ustavi vse« se
 * preveri tu. Vir zamisli je primerjava z drugim pomocnikom (samo vedenje); koda je nasa.
 */
import { najdiStran } from "../../components/lina2/okvir-meni.ts";
import { jeDovoljen, nikoliZapomni, pozabiDovoljen, preberiDovoljene, ujemaIme, zapomniDovoljen } from "./dovoljeni-programi.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import type { LokalniUkaz } from "./lokalni-ukazi.ts";
import type { IzidLokalnega, OdvisnostiLokalnih } from "./lokalni-ukazi.server.ts";
import { okoljeLininegaZaslona } from "./navidezni-zaslon.server.ts";
import { cisto, izIzgovorjave, najdiProgram, odpriProgram, okoljeZagona, prikazExec, preberiPrograme, zaznajOdpiranjePrograma, type Program } from "./odpri-program.server.ts";
import { kratko, prepovedanoOkno, zaporednoMiska, type kontekstUpravljanja, type StanjeZaklepa } from "./upravljanje-zaslona.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
export type UkazNamizja = Extract<LokalniUkaz, { vrsta: "odpri_program" | "preklopi_okno" | "glasnost" | "zakleni" }>;
/** Besedilo v slovenscini in anglescini; izbere ga jezik uporabnika. */
type Besedilo = (sl: string, en: string) => string;

const napaka = (n: string): IzidLokalnega => ({ ok: false, napaka: n });
const uspeh = (r: string): IzidLokalnega => ({ ok: true, rezultat: r });

export const jeUkazNamizja = (u: { vrsta: string }): u is UkazNamizja => ["odpri_program", "preklopi_okno", "glasnost", "zakleni"].includes(u.vrsta);

export async function izvediUkazNamizja(k: Kontekst, u: UkazNamizja, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  const b: Besedilo = (sl, ang) => (en ? ang : sl);
  // v isti vrsti kot klik in tipke: aktivacija okna ne sme prehiteti vpisa v drugo okno, dve spremembi glasnosti pa ne druga druge
  return zaporednoMiska(async () => {
    if (await ustavljenoVse(k.root)) return napaka(b("Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno.", "The owner stopped everything (\"Stop everything\"): the action was not carried out."));
    // znova: med cakanjem v vrsti se je zaslon lahko zaklenil; glasnost in zaklep sta tudi ob Lininem zaslonu v lastnikovi seji
    // »zakleni« gre tudi ob neznanem stanju (varna smer); stanje pred in po njem pove zakleni()
    const zaklep = u.vrsta === "zakleni" ? null : await k.zaklep(u.vrsta === "glasnost");
    if (zaklep) return u.vrsta === "glasnost" ? glasnostZavrnjena(k, zaklep) : napaka(zaklep);
    if (u.vrsta === "odpri_program") return odpriNamescen(k, u, odv, b);
    if (u.vrsta === "preklopi_okno") return preklopi(k, u, b);
    if (u.vrsta === "glasnost") return glasnost(k, u, b);
    return zakleni(k, odv, b);
  });
}

/** Ob zaprtih vratih se glasnost ne spremeni; razlogi vrat govorijo o oknih, zato najprej povej, cesa ni bilo. */
export async function glasnostZavrnjena(k: Kontekst, razlog: string): Promise<IzidLokalnega> {
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  return napaka(en ? "I did not change the volume. I change it only while the screen is unlocked and Lina may control this computer (Settings; an X11 session)." : `Glasnosti nisem spremenila. ${razlog}`);
}

/* ------------------------------------------------------------------ »odpri <nameščen program>« */

/** Ukaz za namescen program; stavek z namenom (»program za risanje«) in ime Linine strani (»odpri koledar«) gresta modelu. */
export function ukazZaProgram(besedilo: string): Extract<LokalniUkaz, { vrsta: "odpri_program" }> | null {
  const p = zaznajOdpiranjePrograma(besedilo);
  if (!p || p.namen || (!p.izrecno && najdiStran(p.ime, undefined))) return null;
  return { vrsta: "odpri_program", ime: p.ime };
}

/** Zadetek samo, ce ga ima natanko en namescen program (najdiProgram ob vec enakih imenih vrne prvega). */
export function edenProgram(ime: string, programi: readonly Program[]): Program | null {
  const { najden } = najdiProgram(ime, programi);
  if (!najden) return null;
  const isto = programi.filter((p) => izIzgovorjave(p.ime) === izIzgovorjave(najden.ime) || izIzgovorjave(p.id) === izIzgovorjave(ime));
  return isto.length === 1 ? najden : null;
}

export const namesceniProgrami = (odv: OdvisnostiLokalnih): Promise<Program[]> => (odv.programi ?? preberiPrograme)();

async function odpriNamescen(k: Kontekst, u: Extract<UkazNamizja, { vrsta: "odpri_program" }>, odv: OdvisnostiLokalnih, b: Besedilo): Promise<IzidLokalnega> {
  const ime = u.ime;
  // znova, ne samo v brezModela: ukazna vrstica in postopek pokliceta izvedbo neposredno
  const p = edenProgram(ime, await namesceniProgrami(odv));
  if (!p) return napaka(b(`Med nameščenimi programi ni natanko enega z imenom »${kratko(ime, 40)}«, zato nisem odprla ničesar.`, `There is not exactly one installed program named "${kratko(ime, 40)}", so I opened nothing.`));
  // uporabniski vnos (prekrije sistemskega ali zazene program zunaj sistemskih map): lastnik vidi ime in Exec in odgovori »da»; »da« velja za ta Exec
  const potrjeno = !!p.potrditev && u.potrjeno?.id === p.id && u.potrjeno.exec === p.potrditev;
  const zapomni = !!p.potrditev && !nikoliZapomni(p.potrditev);
  // zapomnjena potrditev (isti id in natanko isti niz) velja samo v oknu Line; jeDovoljen zavrze dovoljenje za spremenjen niz
  const dovoljen = !!p.potrditev && !potrjeno && (await jeDovoljen(k.root, p.id, p.potrditev)) && zapomni && !!odv.izOknaLine && !odv.izPovezaveOS;
  if (p.potrditev && !potrjeno && !dovoljen) {
    const prikaz = prikazExec(p.potrditev);
    // vticnica OS (lahko telefon ali glas): vprasanja s potrditvijo tam ni; odpre se samo iz okna Line
    if (odv.izPovezaveOS) return napaka(b(`»${cisto(p.ime, 60)}« je uporabniški vnos, ki ga odprem samo po potrditvi v oknu Line na računalniku.`, `"${cisto(p.ime, 60)}" is a user entry that I open only after confirmation in Lina's window on the computer.`));
    if (!prikaz) return napaka(b(`»${cisto(p.ime, 60)}« je uporabniški vnos, katerega ukaza ne morem pokazati v celoti (prazen, predolg ali z nevidnimi znaki), zato ga ne odprem. Odprite ga sami, če ga poznate.`, `"${cisto(p.ime, 60)}" is a user entry whose command I cannot show in full (empty, too long or with invisible characters), so I will not open it. Open it yourself if you know it.`));
    // celoten surov Exec v ograjenem bloku (MarkdownMini ga izrise dobesedno v <pre>): »da« se veze natanko nanj
    // obljuba velja samo za natipkano ali kliknjeno potrditev natipkanega ukaza; govorjen ukaz (brez izOknaLine) vprasa vsakic
    const spomin = !zapomni ? b("Tega ukaza si ne zapomnim; vprašam vsakič.", "I will not remember this command; I ask every time.")
      : odv.izOknaLine ? b(`Natipkano ali kliknjeno potrditev si bo Lina zapomnila, dokler se ukaz ne spremeni; prekličete jo z »pozabi dovoljenje za ${cisto(p.ime, 60)}«.`, `Lina will remember a confirmation you type or click until the command changes; revoke it with "forget permission for ${cisto(p.ime, 60)}".`)
      : b("Zapomnim si samo potrditev, ki jo v oknu Line natipkate ali kliknete; velja za natipkan ukaz, ob govorjenem vprašam vsakič.", "I remember only a confirmation you type or click in Lina's window; it applies to a typed command, with a spoken one I ask every time.");
    const vprasanje = b(`Odprem »${cisto(p.ime, 60)}«? To je uporabniški vnos, ki zažene:\n\`\`\`\n${prikaz}\n\`\`\`\nOdgovorite »da« (velja 3 minute). ${spomin}`, `Shall I open "${cisto(p.ime, 60)}"? It is a user entry that runs:\n\`\`\`\n${prikaz}\n\`\`\`\nAnswer "yes" (valid for 3 minutes). ${spomin}`);
    (await import("./lokalni-ukazi.server.ts")).cakajNaDa(k.root, { vrsta: "odpri_program", ime, potrjeno: { id: p.id, exec: p.potrditev } }, vprasanje);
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
  const prikaz = cisto(p.ime, 60);
  if (!odprto) return napaka(b(`${prikaz} je nameščen, a se ni odprl.`, `${prikaz} is installed but did not open.`));
  // samo »da« iz okna Line (asistent-pogovor); vticnica OS, telefon, MCP in postopek tega niso
  if (potrjeno && zapomni && odv.izOknaLine && !odv.izPovezaveOS) await zapomniDovoljen(k.root, { id: p.id, ime: p.ime, potrditev: p.potrditev! });
  if (zagnan.brezOkna) return uspeh(b(`Zagnala sem ${prikaz} na Lininem zaslonu, okna pa še ni.`, `I started ${prikaz} on Lina's screen, but there is no window yet.`));
  return uspeh(okoljeLininegaZaslona() ? b(`Odprla sem ${prikaz} na Lininem zaslonu.`, `I opened ${prikaz} on Lina's screen.`) : b(`Odprla sem ${prikaz}.`, `I opened ${prikaz}.`));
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
    const seznam = okna.slice(0, 10).map((o) => `»${kratko(o.razred, 40)} – ${kratko(o.naslov, 80)}«`).join(", ");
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
  return { ok: true, izVirov: true, rezultat: b(`V ospredju je okno »${kratko(po.razred, 40)} – ${kratko(po.naslov, 80)}«.`, `The window "${kratko(po.razred, 40)} – ${kratko(po.naslov, 80)}" is in front.`) };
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
