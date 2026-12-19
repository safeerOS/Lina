/**
 * Lina 0.2.51 (Skydive, predlog 5): varovalo slike. Preden gre slika okna modelu (zaslon-naprave.server.ts zajemiRacunalnik) ali
 * odjemalcu MCP (lina-mcp-izvedba.server.ts posnetek_zaslona), pomocnik lina-atspi.py (ukaz »varnost«) preveri drevo dostopnosti oken.
 * Polje gesla (vloga, atribut, ime), zasebno okno (posta, klepet, banka, gesla, Scit) ali neznano (brez drevesa, prekinjen pregled,
 * napaka) = slike ni; gre samo drevo brez gesel (zasebno okno: niti drevo) in ena vrstica, zakaj Lina okna ne gleda.
 * Komentarji brez sumnikov.
 */
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { maskirajOpis, ZASEBNO_OKNO_RACUNALNIKA, type IzvajalecZaslona } from "./zaslon-naprave.server.ts";

/** razred: razred okna X11 (brskalnik/Electron brez vozlisca vsebine = neznano, tudi ce se aplikacija v AT-SPI imenuje drugace). */
export type OknoZaSliko = { pid: number; naslov: string; razred?: string };
type Vozlisce = Record<string, unknown>;
export type OdlocitevSlike = { slika: true } | { slika: false; razlog: "zasebno" | "geslo" | "neznano"; vozlisca: Vozlisce[] };

export const BESEDILA_VAROVALA = {
  sl: {
    zasebno: "Tega okna ne gledam: je zasebno (pošta, klepet, banka, gesla ali Ščit).",
    geslo: "Tega okna ne gledam: v njem je polje za geslo. Modelu gre samo drevo okna brez gesel.",
    neznano: "Tega okna ne gledam: polja za geslo ni bilo mogoče izključiti (drevo dostopnosti ni na voljo).",
    zavrnjeno: "Posnetek zavrnjen.",
  },
  en: {
    zasebno: "I'm not looking at this window: it is private (mail, chat, bank, passwords or Shield).",
    geslo: "I'm not looking at this window: it has a password field. The model gets only the window tree without passwords.",
    neznano: "I'm not looking at this window: a password field could not be ruled out (no accessibility tree).",
    zavrnjeno: "Screenshot refused.",
  },
} as const;

const NAJVEC_VRSTIC = 120;
const ROK_MS = 20_000;
/** Pomocnik dobi isti vzorec zasebnih oken kot Lina (vkljucno s Scitom). */
const VZOREC = ZASEBNO_OKNO_RACUNALNIKA.source;

/** Ena vrstica za zasebno okno (zavrnitev po imenu okna, pred posnetkom): »Tega okna ne gledam: ...« v jeziku lastnika. */
export async function vrsticaZasebno(jezik: () => Promise<"sl" | "en">): Promise<string> {
  const b = BESEDILA_VAROVALA[(await jezik().catch(() => "sl" as const)) === "en" ? "en" : "sl"];
  return `${b.zasebno} ${b.zavrnjeno}`;
}

/** Sme slika naprej? Samo izrecno cist odgovor (ok, geslo false, zasebno false, pregled ni prekinjen); vse drugo = ne. */
export function odlociSliko(h: unknown): OdlocitevSlike {
  const o = (h && typeof h === "object" ? h : {}) as Vozlisce;
  const vozlisca = Array.isArray(o.vozlisca) ? (o.vozlisca.filter((v) => v && typeof v === "object") as Vozlisce[]) : [];
  if (o.ok !== true) return { slika: false, razlog: "neznano", vozlisca: [] };
  if (o.zasebno !== false) return { slika: false, razlog: "zasebno", vozlisca: [] };
  if (o.geslo !== false) return { slika: false, razlog: "geslo", vozlisca };
  if (o.prekinjeno !== null) return { slika: false, razlog: "neznano", vozlisca };
  return { slika: true };
}

// krmilni in nevidni znaki (smer besedila, nicelna sirina) stran: ime iz tuje aplikacije ne sme skriti ali obrniti vrstice
const vidno = (s: string) => s.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, " ");
const kratko = (s: unknown, n: number) => maskirajOpis(zakrijZnaneSkrivnosti(vidno(String(s ?? "")))).replace(/\s+/g, " ").trim().slice(0, n);

/** Drevo za model: vloga in ime (maskirano); besedilo polja samo, ce ni geslo; gesla nikoli. */
export function vrsticeDrevesa(vozlisca: Vozlisce[]): string[] {
  return vozlisca.slice(0, NAJVEC_VRSTIC).map((e) => {
    const vloga = kratko(e.vloga, 40);
    const glob = typeof e.globina === "number" && e.globina >= 0 ? "  ".repeat(Math.min(e.globina, 12)) : "";
    const bes = vloga === "geslo" ? " (vsebina skrita)" : typeof e.besedilo === "string" && e.besedilo ? ` besedilo "${kratko(e.besedilo, 200)}"` : "";
    return `${glob}- [${vloga}] "${kratko(e.ime, 120)}"${bes}`;
  });
}

/** Ozko okolje pomocnika (kot upravljanje-zaslona.server.ts ozkoOkolje): samo zaslon in vodilo, brez kljucev iz okolja Line. */
export function okoljePomocnika(e: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const izid: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
  for (const k of ["DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_SESSION_TYPE", "WAYLAND_DISPLAY", "HOME", "LANG", "LC_ALL"]) if (e[k]) izid[k] = e[k];
  return izid;
}

/**
 * Preveri okna (pid in naslov) pred sliko. slika: true samo ob cistem drevesu vseh oken; sicer besedilo za model/odjemalca:
 * vrstica »Tega okna ne gledam: ...« in (razen pri zasebnem oknu) drevo brez gesel.
 */
export async function preveriSliko(o: {
  izvedi: IzvajalecZaslona;
  python: string | null;
  skripta: string;
  env: NodeJS.ProcessEnv;
  okna: OknoZaSliko[];
  jezik: () => Promise<"sl" | "en">;
}): Promise<{ slika: true } | { slika: false; besedilo: string }> {
  let h: unknown = null;
  const veljavna = o.okna.length > 0 && o.okna.every((w) => Number.isInteger(w.pid) && w.pid > 0);
  if (o.python && veljavna) {
    h = await o
      .izvedi(o.python, ["-I", o.skripta, "varnost", JSON.stringify({ okna: o.okna, zasebno: VZOREC, rokMs: 5000 })], { timeout: ROK_MS, env: o.env, maxBuffer: 4_000_000 })
      .then((r) => JSON.parse(r.stdout.toString("utf8").trim().split("\n").pop() ?? "") as unknown)
      .catch(() => null);
  }
  const d = odlociSliko(h);
  if (d.slika) return d;
  const b = BESEDILA_VAROVALA[(await o.jezik().catch(() => "sl" as const)) === "en" ? "en" : "sl"];
  const drevo = vrsticeDrevesa(d.vozlisca);
  return { slika: false, besedilo: [b[d.razlog], ...drevo].join("\n") };
}
