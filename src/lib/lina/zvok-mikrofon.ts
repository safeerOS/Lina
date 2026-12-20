/**
 * Mikrofon asistentke na racunalniku (pogovor.tsx): zaznava govora za konec posnetka, odporna na hrup tiskarne, in omejitve
 * getUserMedia. Meritev 24. 11. 2026 (zvok-hrup-1510/POROCILO.md): stalni prag RMS 0,035 se pri 0 dB SNR v 6 s ne konca na
 * 7 od 12 posnetkov. Brez modela in brez odvisnosti (Silero VAD bi bil nova knjiznica; odlocitev lastnika):
 * - pasovne moci 200-2000 Hz (sumenje papirja je visje, brnenje omrezja in motorja nizje);
 * - sum vsakega pasu = najmanjse POVPRECJE 250-ms odsekov zadnjih 2 s (najmanjse statistike po odsekih: en prehodni okvir,
 *   npr. ob vklopu mikrofona, oceno ne pokvari), zato stalni hrup ni govor;
 * - okvir je glasen, ce je v vsaj 3 pasovih glajena moc 3x (4,8 dB) nad sumom;
 * - govor sele, ko je glasno neprekinjeno vsaj 90 ms: udarci tiskarne (~30 ms) zato niso govor;
 * - in raven okvirja nad -40 dBFS (NAJMANJSA_RAVEN);
 * - glasba v ozadju (lastnik 20. 12. 2026): okvir je govor samo, ce je v vsaj 3 pasovih tudi NAD_OZADJEM x nad STROPOM ozadja.
 *   Strop pasu = najvecje povprecje odsekov BREZ govora v zadnjih 4 s (prvi odsek po vklopu je ozadje pred govorom). Glasba se
 *   spreminja, zato je nad najmanjsim sumom ves cas; nad svojim stropom praviloma ni (izjeme spodaj). Govor ob mikrofonu je, in ko utihne, se signal vrne
 *   pod strop, ceprav glasba igra naprej. Pri stalnem sumu je strop ~ sum, zato tihi prostor in tiskarna ostaneta kot prej.
 *   Omejitev: govor mora biti glasnejsi od glasbe (sinteticno: od +9 dB zanesljivo; pri +6 dB si govor sam dvigne strop in se
 *   dolg stavek odreze). Ce glasba med posnetkom naraste (sinteticno od +4 dB) ali se zacne, je v TEM posnetku »govor« (meja je
 *   najdaljsi posnetek); naslednji posnetek ima novo zaznavo in nov strop. NI popravljeno (pregled 3, 20. 12. 2026), poskusa:
 *   (a) N zaporednih glasnih odsekov brez vrzeli (20x) = novo ozadje: govor nad hrupom ali glasbo nima 20x vrzeli, N 3, 4 in 6
 *   so odrezali obstojece primere (0 dB, 12 dB nad glasbo); (b) N odsekov, katerih najtisji okvir je v 3 pasovih 2x nad
 *   stropom, + 1,6 s brez vnosa v ozadje po govoru: N 5 in 6 odrezeta govor v tihem prostoru, N 7 skok +6 dB konca sele po
 *   5,4 s in +4 dB po 10 s, pri +3 dB pa 24 govornih okvirjev namesto 1. Meja do rezanja cistega sinteticnega govora je en
 *   odsek, pravi govor ni bil izmerjen, zato pravilo ni vgrajeno.
 * - ZNANE OMEJITVE brez govora (pregled delte 2, 20. 12. 2026). Vse sinteticno pri 8 kHz: 8-s posnetki z zacetkom vsakih
 *   0,37 s iz enega signala, nova zaznava za vsak posnetek; zacetek pri t=0 da povsod 0. Preizkusi so todo v
 *   naloga-zvok-hrup.test.ts (stevilke »preizkus«, 60 Hz / 30 Hz); »dolgo« je ista meritev na 108 s glasbe oziroma 120 s hrupa.
 *   Zanka »Poslusaj neprekinjeno« tak posnetek steje kot govor.
 *   (1) SAMA GLASBA je »govor« v delu posnetkov, odvisno od zacetka glede na takt. Preizkus: 9 / 14 od 60 posnetkov, do 37
 *   okvirjev; dolgo: 53 / 60 od 271. Od 348 laznih okvirjev (dolgo, 60 Hz) jih je 159 v prvi sekundi posnetka, ko strop
 *   sestavlja en do tri odseke, zadnji pa pri 6,95 s. NI popravljeno: strop iz vrhov odsekov namesto povprecij, dokler je odsekov
 *   manj kot 4 ali 8, pusti 21 od 271 (60 Hz) in podre »0 dB v tiskarni« in »12 s govora 9 dB nad glasbo«; isto dvoje je po
 *   pregledu podrl strozji prag (4x) ob malo odsekih.
 *   (2) SAM HRUP TISKARNE: glasnejsi udarec da govorni okvir. Preizkus: 14 / 12 od 141 posnetkov, po 1 okvir; dolgo: 19 / 24 od
 *   303, najvec 2 okvirja, druga semena udarcev do 46 od 303; isti signal, prevzorcen na 48 kHz (okno 1024): do 10 od 27 in do
 *   3 okvirje. NEPREKINJENO_MS 110 ali 125 da pri 8 kHz 0 do 1 od 303, pri 48 kHz in 30 Hz pa se vedno 2 od 27, in odreze
 *   kratek govor v tihem prostoru: zlog 150 ms pri RMS 0,02 je zaznan v 24 od 40 faz pri 60 Hz in 0 od 40 pri 30 Hz (pri 90 ms:
 *   40 in 32; zlogi od 200 ms so pri 110 ms zaznani vsi). Zato ostane 90 ms. Tudi stetje okvirjev v zanki (»manj kot 3 govorni
 *   okvirji = prazen krog«) ne loci: isti zlog da 1 do 2 okvirja pri 60 Hz, udarec tiskarne do 3.
 *   (3) GLASBA S PREMORI (staccato, bobni, govorjeni radio ali TV; sinteticno akord 0,2 s, premor 0,3 s do suma sobe): vsak
 *   odsek ima vrzeli, zato nikoli ne postane ozadje, stropa ni in velja pravilo brez stropa, kot pred glasbenim stropom.
 *   Preizkus: 22 / 22 od 22 posnetkov, do 117 / 62 okvirjev na posnetek. Strop ozadja velja samo za enakomerno glasbo.
 * - posnetek, ki se zacne sredi govora (prekinjanje z govorom): odsek z vrzelmi brez zaznanega govora strop ozadja ponastavi.
 * - izris nad 60 Hz: okvir prej kot 15 ms po prejsnjem se preskoci (vrne zadnji izid), ker so pravila izmerjena pri <= 60 Hz.
 * - digitalna tisina (pod -120 dBFS, zacetek toka) ne vstopi v oceno suma; dokler ni prvega celega odseka (250 ms), govora ni.
 * Tokovno, cista funkcija (cas podaja klicatelj), brez omrezja in diska. Komentarji so brez sumnikov.
 */

/** Stari stalni prag (pogovor.tsx do 24. 11. 2026); velja, ko je zmanjsanje hrupa izklopljeno. */
export const PRAG_GOVORA_RMS = 0.035;

const OD_HZ = 200;
const DO_HZ = 2000;
const PASOV = 10;
const ZGODOVINA_MS = 2_000;
const ODSEK_MS = 250;
const NAD_SUMOM = 3;
const NAJMANJ_PASOV = 3;
const NEPREKINJENO_MS = 90;
const OZADJE_MS = 4_000;
const NAD_OZADJEM = 2;
/**
 * Odsek je ozadje samo, ce je ENAKOMEREN: povprecje pasu je vec kot GLOBINA_VRZELI x nad najtisjim okvirjem odseka v manj kot
 * 3 pasovih. Govor v tihem prostoru ima med zlogi vrzeli do suma sobe, zato govor v prvem odseku (lastnik spregovori takoj ob
 * kliku) ne postane strop ozadja. Omejitev: govor od prve milisekunde v glasnem hrupu ali glasbi je do prvega premora ozadje.
 */
const GLOBINA_VRZELI = 20;
/** Glajenje moci: polovica stare vrednosti na vsakih 16,7 ms (60 Hz), casovno, da je enako pri 30, 60 ali 144 Hz. */
const POLCAS_GLAJENJA_MS = 1000 / 60;
/**
 * Najmanjsa raven okvirja (RMS) za govor, -40 dBFS: 3,5x pod starim pragom, zato v tihem prostoru konec ni nikoli kasnejsi kot
 * prej; sobni sum, ki ob vklopu mikrofona narasca (AGC) in mu ocena suma sledi sele v 2 s, zato ni govor.
 */
export const NAJMANJSA_RAVEN = 0.01;
/** Pod 16,6 ms (korak 60 Hz), da se pri 60 Hz ne preskoci noben okvir. */
const NAJMANJ_MED_OKVIRJI_MS = 15;
/** Pod tem (moc na vzorec, -120 dBFS) je okvir digitalna tisina: ni govor in ne vstopi v oceno suma. */
const NAJMANJSA_MOC = 1e-12;

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let d = 2; d <= n; d <<= 1) {
    const kot = (-2 * Math.PI) / d;
    for (let z = 0; z < n; z += d) {
      for (let k = 0; k < d / 2; k++) {
        const wr = Math.cos(kot * k), wi = Math.sin(kot * k);
        const a = z + k, b = a + d / 2;
        const xr = (re[b] as number) * wr - (im[b] as number) * wi;
        const xi = (re[b] as number) * wi + (im[b] as number) * wr;
        re[b] = (re[a] as number) - xr;
        im[b] = (im[a] as number) - xi;
        re[a] = (re[a] as number) + xr;
        im[a] = (im[a] as number) + xi;
      }
    }
  }
}

export class ZaznavaGovora {
  private readonly hitrost: number;
  private glajena: number[] | null = null;
  private zadnjiCas = 0;
  /** Povprecja koncanih odsekov (cas konca odseka). */
  private zgodovina: { cas: number; moci: number[] }[] = [];
  private odsek: { od: number; vsota: number[]; dno: number[]; okvirjev: number } | null = null;
  private glasnoOd = -1;
  /** Povprecja odsekov brez govora: strop ozadja (glasba), nad katerim mora biti govor. */
  private ozadje: { cas: number; moci: number[] }[] = [];
  private govorVOdseku = false;
  private zadnjiKlic = -Infinity;
  private zadnjiIzid = false;

  constructor(hitrost: number) {
    this.hitrost = hitrost;
  }

  /** Okvir casovnih vzorcev (-1..1) ob casu casMs; vrne true, ce je to govor. */
  okvir(vzorci: Float32Array, casMs: number): boolean {
    // Izris nad 60 Hz (120, 144 Hz zasloni): pravila so izmerjena pri najvec ~60 okvirjih na sekundo, pogostejsi okvir se preskoci.
    if (casMs - this.zadnjiKlic < NAJMANJ_MED_OKVIRJI_MS) return this.zadnjiIzid;
    this.zadnjiKlic = casMs;
    this.zadnjiIzid = this.obdelaj(vzorci, casMs);
    return this.zadnjiIzid;
  }

  private obdelaj(vzorci: Float32Array, casMs: number): boolean {
    let n = 1;
    while (n * 2 <= vzorci.length) n *= 2;
    if (n < 64) return false;
    const zamik = vzorci.length - n;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    let moc = 0;
    for (let i = 0; i < n; i++) {
      const v = vzorci[zamik + i] as number;
      moc += v * v;
      re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    }
    // Digitalna tisina (zacetek toka, odklopljen mikrofon) ni ocena suma: sicer bi bil sum 2 s enak 0 in sobni sum po njej govor.
    if (moc / n <= NAJMANJSA_MOC) {
      this.glasnoOd = -1;
      return false;
    }
    fft(re, im);
    const naBin = this.hitrost / n;
    const meje = Array.from({ length: PASOV + 1 }, (_v, p) => OD_HZ * (DO_HZ / OD_HZ) ** (p / PASOV));
    const moci = new Array<number>(PASOV).fill(0);
    for (let p = 0; p < PASOV; p++) {
      const od = Math.max(1, Math.round((meje[p] as number) / naBin));
      const doBin = Math.min(n / 2, Math.max(od + 1, Math.round((meje[p + 1] as number) / naBin)));
      for (let k = od; k < doBin; k++) moci[p] = (moci[p] as number) + (re[k] as number) ** 2 + (im[k] as number) ** 2;
      moci[p] = (moci[p] as number) / (doBin - od);
    }
    const a = 0.5 ** (Math.max(0, casMs - this.zadnjiCas) / POLCAS_GLAJENJA_MS);
    const g = this.glajena ? moci.map((m, p) => a * (this.glajena?.[p] as number) + (1 - a) * m) : moci;
    this.glajena = g;
    this.zadnjiCas = casMs;
    while (this.zgodovina.length > 0 && (this.zgodovina[0] as { cas: number }).cas < casMs - ZGODOVINA_MS) this.zgodovina.shift();
    let glasnih = 0;
    for (let p = 0; p < PASOV && this.zgodovina.length > 0; p++) {
      const sum = Math.min(...this.zgodovina.map((z) => z.moci[p] as number));
      if ((g[p] as number) > NAD_SUMOM * sum) glasnih += 1;
    }
    while (this.ozadje.length > 1 && (this.ozadje[0] as { cas: number }).cas < casMs - OZADJE_MS) this.ozadje.shift();
    let nadOzadjem = 0;
    if (this.ozadje.length === 0) nadOzadjem = PASOV; // brez znanega ozadja velja staro pravilo
    for (let p = 0; p < PASOV && this.ozadje.length > 0; p++) {
      const strop = Math.max(...this.ozadje.map((z) => z.moci[p] as number));
      if ((g[p] as number) > NAD_OZADJEM * strop) nadOzadjem += 1;
    }
    const glasno = glasnih >= NAJMANJ_PASOV && nadOzadjem >= NAJMANJ_PASOV && Math.sqrt(moc / n) > NAJMANJSA_RAVEN;
    if (!glasno) this.glasnoOd = -1;
    else if (this.glasnoOd < 0) this.glasnoOd = casMs;
    const govor = glasno && casMs - this.glasnoOd >= NEPREKINJENO_MS;
    if (glasno) this.govorVOdseku = true;
    if (!this.odsek) this.odsek = { od: casMs, vsota: new Array<number>(PASOV).fill(0), dno: new Array<number>(PASOV).fill(Infinity), okvirjev: 0 };
    const o = this.odsek;
    for (let p = 0; p < PASOV; p++) {
      o.vsota[p] = (o.vsota[p] as number) + (g[p] as number);
      o.dno[p] = Math.min(o.dno[p] as number, g[p] as number);
    }
    o.okvirjev += 1;
    if (casMs - o.od >= ODSEK_MS) {
      const povprecje = o.vsota.map((v) => v / o.okvirjev);
      this.zgodovina.push({ cas: casMs, moci: povprecje });
      const zVrzelmi = povprecje.filter((m, p) => m > GLOBINA_VRZELI * (o.dno[p] as number)).length >= NAJMANJ_PASOV;
      if (!this.govorVOdseku && !zVrzelmi) this.ozadje.push({ cas: casMs, moci: povprecje });
      // odsek z vrzelmi brez zaznanega govora je govor, ki ga je strop zadusil (posnetek se je zacel sredi govora): strop je napacen
      else if (!this.govorVOdseku) this.ozadje = [];
      this.govorVOdseku = false;
      this.odsek = null;
    }
    return govor;
  }
}

/** Omejitve getUserMedia: ista obdelava (NS, AEC, AGC) za privzeto in za izbrano napravo (rezervna pot ob NotReadableError). */
export function omejitveMikrofona(deviceId?: string): MediaTrackConstraints {
  const obdelava = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  return deviceId === undefined ? obdelava : { ...obdelava, deviceId: { exact: deviceId } };
}

/**
 * »Poslusaj neprekinjeno« (lastnik 20. 12. 2026): po Lininem odgovoru na GLASOVNO sporocilo mikrofon poslusa naprej, brez klika.
 * Nikoli, ko je stikalo izklopljeno, okno ni vidno, plosca pogovora ni vec odprta ali Lina se dela. Zanka se konca sama, ko
 * lastnik v naslednjem posnetku nic ne rece (meja »brez govora«), ali z Utisaj / Ustavi / izklopom stikala.
 */
export function smePoslusatiNaprej(s: { neprekinjeno: boolean; okno: string; odprto: boolean; zasedeno: boolean }): boolean {
  return s.neprekinjeno && s.okno === "visible" && s.odprto && !s.zasedeno;
}

/** Najvec zaporednih samodejnih posnetkov brez govora (kot tajnica na telefonu), potem se zanka poslusanja konca. */
export const NAJVEC_PRAZNIH_KROGOV = 3;
/**
 * Konec SAMODEJNEGA posnetka v zanki. Brez zaznanega govora (samo glasba ali hrup) se posnetek ne prepise in ne poslje: prepis
 * hrupa bi bil izmisljen in bi zanko gnal v nedogled. Prazen krog poslusa znova, po NAJVEC_PRAZNIH_KROGOV se zanka tiho konca.
 */
export function krogZanke(govoril: boolean, prazniZapored: number): { prepisi: boolean; prazniZapored: number; naprej: boolean } {
  if (govoril) return { prepisi: true, prazniZapored: 0, naprej: false };
  const n = prazniZapored + 1;
  return { prepisi: false, prazniZapored: n, naprej: n < NAJVEC_PRAZNIH_KROGOV };
}

/* Ali posnetek dobi zaznavo govora (v zanki vedno), doloca zZaznavoGovora v components/lina2/zanka-poslusanja.ts: eno pravilo. */
