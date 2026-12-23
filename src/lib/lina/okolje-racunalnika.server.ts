/**
 * F6 doctor (NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md): pregled okolja za upravljanje racunalnika - kaj manjka, da Lina dela na
 * svojem zaslonu (tudi zascita bwrap), bere okna (AT-SPI), klikne (xdotool), prepisuje slovenski govor (RSDO), uporabi lokalni model
 * in Safeer Link.
 * Samo branje: obstoj datotek in programov, spremenljivke okolja, stanje RSDO (rsdoNamescen: ukaz stanja, brez namestitve) in prazen
 * poskusni zagon bwrap (razlogBrezBwrap: obstoj ne pove, ali ga sistem pusti).
 * Nicesar ne namesti in ne zazene zaslona. Izid velja 60 s. Vir za kartico »Kaj potrebuje vas« in scripts/lina-doctor.mts.
 * Komentarji brez sumnikov.
 */
import { existsSync } from "node:fs";
import { en2, NAPIS_OKOLJA, sl2 } from "../../components/lina2/besedila.ts";
import { OBVEZNO_OKOLJE, RED_OKOLJA, type IdOkolja } from "./kaj-potrebuje-tebe.ts";
import { lokalniNamesceni } from "./lokalni-mozgani.server.ts";
import { privzetoNajdi as najdiZaslon, UPRAVLJALNIKI_OKEN, ZAGANJALNIK_ATSPI } from "./navidezni-zaslon.server.ts";
import { razlogBrezBwrap } from "./peskovnik-zaslona.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { rsdoNamescen } from "./rsdo-motor.server.ts";
import { privzetoNajdi } from "./zaslon-naprave.server.ts";

export const VELJAVNOST_OKOLJA_MS = 60_000;

/** Knjiznica AT-SPI za pomocnika lina-atspi.py (gir1.2-atspi-2.0). */
const TIPI_ATSPI = ["/usr/lib/x86_64-linux-gnu/girepository-1.0/Atspi-2.0.typelib", "/usr/lib/aarch64-linux-gnu/girepository-1.0/Atspi-2.0.typelib", "/usr/lib/girepository-1.0/Atspi-2.0.typelib", "/usr/lib64/girepository-1.0/Atspi-2.0.typelib"];

export type OdvisnostiOkolja = {
  okolje?: NodeJS.ProcessEnv;
  windows?: boolean;
  /** Xvfb/Xephyr kot ju isce vklop Lininega zaslona (navidezni-zaslon.server.ts). */
  najdiZaslon?: (ime: string) => string | null;
  /** Programi na PATH kot pri upravljanju oken (xdotool, safeerctl). */
  najdi?: (ime: string) => string | null;
  obstaja?: (pot: string) => boolean;
  /** Poskusni zagon bwrap. */
  izvedi?: Parameters<typeof razlogBrezBwrap>[1];
  rsdo?: () => Promise<boolean>;
  lokalni?: () => Promise<boolean>;
  /** Kartica na Domovu: samo obvezni deli; stanja RSDO (Python, do 20 s) in lokalnega modela ne bere. */
  samoObvezno?: boolean;
};

let shramba: { cas: number; kljuc: string; manjka: IdOkolja[] | null } | null = null;
export function ponastaviOkolje(): void {
  shramba = null;
}

/** Manjkajoci deli v stalnem vrstnem redu; null = Windows (upravljanje oken tam ni na voljo, pregleda ni). */
export async function preveriOkolje(dir?: string, odv: OdvisnostiOkolja = {}, zdaj = Date.now()): Promise<IdOkolja[] | null> {
  const kljuc = `${odv.samoObvezno === true}|${dir ?? ""}`;
  if (shramba && shramba.kljuc === kljuc && zdaj - shramba.cas < VELJAVNOST_OKOLJA_MS) return shramba.manjka;
  const manjka = await preveri(dir, odv);
  shramba = { cas: zdaj, kljuc, manjka };
  return manjka;
}

async function preveri(dir: string | undefined, odv: OdvisnostiOkolja): Promise<IdOkolja[] | null> {
  const windows = odv.windows ?? jeWindows();
  if (windows) return null;
  const env = odv.okolje ?? process.env;
  const obstaja = odv.obstaja ?? existsSync;
  const zaslon = odv.najdiZaslon ?? najdiZaslon;
  const najdi = odv.najdi ?? privzetoNajdi(env, false);
  const m = new Set<IdOkolja>();
  if (env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === "wayland") m.add("wayland");
  if (!zaslon("Xvfb")) m.add("xvfb");
  if (!zaslon("Xephyr")) m.add("xephyr");
  if (!UPRAVLJALNIKI_OKEN.some(([ime]) => zaslon(ime))) m.add("upravljalnik");
  if (!najdi("xdotool")) m.add("xdotool");
  if (!ZAGANJALNIK_ATSPI.some(obstaja) || !TIPI_ATSPI.some(obstaja)) m.add("atspi");
  // ista pot kot zagon programa (kontekstUpravljanja: najprej sistemska); bwrapZaprt je isti del z drugim razlogom in navodilom
  const bwrap = await razlogBrezBwrap(obstaja("/usr/bin/bwrap") ? "/usr/bin/bwrap" : najdi("bwrap"), odv.izvedi);
  if (bwrap) m.add("bwrap");
  const vRedu = () => RED_OKOLJA.filter((id) => m.has(id)).map((id): IdOkolja => (id === "bwrap" && bwrap === "peskovnik-zaprt" ? "bwrapZaprt" : id));
  if (odv.samoObvezno) return vRedu().filter((id) => OBVEZNO_OKOLJE.has(id));
  // isto iskanje kot naprave-link.server.ts (najprej sistemska pot)
  if (!obstaja("/usr/bin/safeerctl") && !najdi("safeerctl")) m.add("safeerctl");
  const [rsdo, lokalni] = await Promise.all([
    (odv.rsdo ?? (() => rsdoNamescen()))().catch(() => false),
    (odv.lokalni ?? (() => lokalniNamesceni(dir)))().catch(() => false),
  ]);
  if (!rsdo) m.add("rsdo");
  if (!lokalni) m.add("lokalni");
  return vRedu();
}

/** Porocilo za ukazno vrstico: neobvezni deli so oznaceni in ne dajo izhoda 1. */
export function porociloOkolja(manjka: readonly IdOkolja[] | null, en = false): { vrstice: string[]; izhod: 0 | 1 } {
  const b = en ? en2 : sl2;
  if (manjka === null) return { vrstice: [b.okoWindows], izhod: 0 };
  if (!manjka.length) return { vrstice: [b.okoVse], izhod: 0 };
  const obvezni = manjka.filter((id) => OBVEZNO_OKOLJE.has(id));
  const neobvezni = manjka.filter((id) => !OBVEZNO_OKOLJE.has(id));
  return {
    vrstice: [
      ...(obvezni.length ? [`${b.okoNaslov}:`, ...obvezni.map((id) => `- ${b[NAPIS_OKOLJA[id]]}`)] : [b.okoObveznoVse]),
      ...neobvezni.map((id) => `- (${b.okoNeobvezno}) ${b[NAPIS_OKOLJA[id]]}`),
    ],
    izhod: obvezni.length ? 1 : 0,
  };
}
