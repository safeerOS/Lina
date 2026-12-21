/**
 * F5 (nacrt Freefall, vrstica »Glas: začne med govorjenjem«): preprosta zaznava govora po energiji in konec izreka za tok PCM
 * (16 kHz, mono, 16 bit) iz brskalnika. Cas izhaja iz stevila vzorcev, ne iz ure, zato je izid enak ne glede na zamudo omrezja.
 * - okvir 20 ms; raven = RMS; sum = najnizja raven, ki se pocasi dviga (v glasnih okvirjih se pocasneje);
 * - okvir je glasen, ce je nad NAJMANJSA_RAVEN (-40 dBFS, kot zvok-mikrofon.ts) in NAD_SUMOM x nad sumom;
 * - govor se zacne po ZACETEK_MS neprekinjeno glasnih okvirjev (udarci ~30 ms niso govor);
 * - konec izreka po TISINA_MS tisine za govorom ali po NAJDALJE_MS. Komentarji so brez sumnikov.
 */
export const HITROST = 16_000;
const OKVIR = 320; // 20 ms
const MS_OKVIRJA = 20;
export const NAJMANJSA_RAVEN = 0.01;
const NAD_SUMOM = 3;
const ZACETEK_MS = 60;
/** Enako kot TISINA_PO_GOVORU_MS v pogovor.tsx: krajsi konec bi odrezal lastnika, ki med stavkom pomisli. */
export const TISINA_MS = 1_600;
export const NAJDALJE_MS = 60_000;
/** Dviganje ocene suma na okvir (izven govora): stalni hrup se prilagodi v ~2 s. */
const DVIG_SUMA = 0.02;
/** V glasnih okvirjih se dviga pocasneje (~2,7 s do praga): hrup po digitalni tisini ne ostane »govor«; premor med zlogi oceno takoj spusti. */
const DVIG_V_GLASNEM = 0.003;

export type StanjeVad = { govor: boolean; konec: boolean; govorMs: number; tihoMs: number; skupajMs: number };

export class Koncevalnik {
  private sum: number;
  private ostanek: Int16Array = new Int16Array(0);
  private glasnihZapored = 0;
  private tihihZapored = 0;
  private govor = false;
  private konec = false;
  private govorMs = 0;
  private skupajMs = 0;

  /** zacetniSum: -1 = prvi okvir je sum (mikrofon); 0 = linija je na zacetku tiha (klic: govor lahko pride takoj). */
  constructor(zacetniSum = -1) {
    this.sum = zacetniSum;
  }

  /** Nov izrek na isti liniji: ocena suma in nedokoncan okvir ostaneta. */
  novIzrek(): void {
    this.govor = this.konec = false;
    this.glasnihZapored = this.tihihZapored = this.govorMs = this.skupajMs = 0;
  }

  /** Doda vzorce (Int16 LE) in vrne stanje; po koncu izreka se ne spreminja vec. */
  dodaj(vzorci: Int16Array): StanjeVad {
    if (this.konec) return this.stanje();
    const vse = new Int16Array(this.ostanek.length + vzorci.length);
    vse.set(this.ostanek);
    vse.set(vzorci, this.ostanek.length);
    let i = 0;
    for (; i + OKVIR <= vse.length && !this.konec; i += OKVIR) this.okvir(vse.subarray(i, i + OKVIR));
    this.ostanek = vse.slice(i);
    return this.stanje();
  }

  stanje(): StanjeVad {
    return { govor: this.govor, konec: this.konec, govorMs: this.govorMs, tihoMs: this.tihihZapored * MS_OKVIRJA, skupajMs: this.skupajMs };
  }

  private okvir(o: Int16Array): void {
    let vsota = 0;
    for (let k = 0; k < o.length; k++) vsota += (o[k]! / 32768) ** 2;
    const raven = Math.sqrt(vsota / o.length);
    this.skupajMs += MS_OKVIRJA;
    if (this.sum < 0) this.sum = raven;
    const glasen = raven > NAJMANJSA_RAVEN && raven > this.sum * NAD_SUMOM;
    this.sum = raven < this.sum ? raven : this.sum + (raven - this.sum) * (glasen ? DVIG_V_GLASNEM : DVIG_SUMA);
    if (glasen) {
      this.glasnihZapored += 1;
      this.tihihZapored = 0;
      if (this.glasnihZapored * MS_OKVIRJA >= ZACETEK_MS) this.govor = true;
    } else {
      this.glasnihZapored = 0;
      this.tihihZapored += 1;
    }
    if (this.govor && glasen) this.govorMs += MS_OKVIRJA;
    if ((this.govor && this.tihihZapored * MS_OKVIRJA >= TISINA_MS) || this.skupajMs >= NAJDALJE_MS) this.konec = true;
  }
}

/** Brskalnik: Float32 [-1, 1] -> Int16 LE (vzorci zunaj obsega se omejijo). */
export function vInt16(f: Float32Array): Int16Array {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = Math.max(-1, Math.min(1, f[i]!));
    o[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return o;
}

/** Brskalnik: Int16 mono 16 kHz v WAV (ostanek govora za takojsnjim ukazom gre kot audio/wav po obicajni poti prepisa). */
export function wav16k(v: Int16Array): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(44 + v.length * 2);
  const d = new DataView(b.buffer);
  const niz = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  niz(0, "RIFF");
  d.setUint32(4, 36 + v.length * 2, true);
  niz(8, "WAVEfmt ");
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, HITROST, true);
  d.setUint32(28, HITROST * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  niz(36, "data");
  d.setUint32(40, v.length * 2, true);
  for (let i = 0; i < v.length; i++) d.setInt16(44 + i * 2, v[i]!, true);
  return b;
}

/** Brskalnik: preprosto zmanjsanje hitrosti vzorcenja s povprecjem (npr. 48 kHz -> 16 kHz). */
export function na16k(f: Float32Array, hitrost: number): Float32Array {
  if (hitrost === HITROST) return f;
  const r = hitrost / HITROST;
  const n = Math.floor(f.length / r);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * r), b = Math.min(f.length, Math.floor((i + 1) * r));
    let s = 0;
    for (let k = a; k < b; k++) s += f[k]!;
    o[i] = b > a ? s / (b - a) : 0;
  }
  return o;
}
