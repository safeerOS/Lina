/**
 * Urejevalnik Zed (lastnik 25. 12. 2026: »Lina more znati zed odpreti kadar naloga zahteva progrmairanje, ustvariti delovno mapo
 * projketa ali nadaljevati projekt«). Zed je locen program (GPL-3.0-or-later); Lina ga samo zazene, njegove kode ne vsebuje.
 * Zagon: brez lupine, odklopljen, mapa kot en argument, v novem oknu (-n), ze odprta pa v svojem; po nalogi ga Lina zapre (zed-okno.server.ts). Brez Zeda,
 * brez zaslona ali ob napaki se ne zgodi nic (naloga tece naprej).
 * Komentarji brez sumnikov.
 */
import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { zeliNovProjekt } from "./hiter-zagon-orkestratorja.server.ts";
import { jeLinux } from "./platforma.server.ts";

// beseda programiranja, ime datoteke s kodo ali delo na projektu; »projekt« v poti (~/Projekti/...) ali imenu datoteke (projekt.pdf) ne steje
const PROGRAMIRANJE =
  /(?<![\p{L}\d/~.])(?:(?:s|za)?programir\p{L}*|kod[oei]|skript\p{L}*|aplikacij\p{L}*|repozitorij\p{L}*|rep[ou]|refaktor\p{L}*|projekt\p{L}*|funkcij\p{L}*|hro[sš][cč]\p{L}*|bug\p{L}*|debug\p{L}*|test(?:e|i|ov|s|ing)?|dockerfile|typescript|javascript|python|rust|kotlin|coding|script\p{L}*|refactor\p{L}*|repository|project|function)(?!\.?[\p{L}\d])|[\p{L}\d_-]\.(?:tsx?|jsx?|mjs|py|rs|kt|java|cpp|go|html|css|sql|sh|ya?ml|toml)(?!\.?[\p{L}\d])/iu;
// gradbeni in drugi projekti, mapa z imenom Projekti, koda QR ali postna koda, funkcija organa: ni programiranje
const NI_PROGRAMIRANJE =
  /(?<![\p{L}\d])(?:projekt\p{L}*\s+(?:hi[sš]\p{L}*|prenov\p{L}*|gradnj\p{L}*|vrt\p{L}*|stanovanj\p{L}*|selit\p{L}*)|map\p{L}*\s+projekt\p{L}*|(?:qr|po[sš]tn\p{L}*|[cč]rtn\p{L}*|pin)[\s-]+kod\p{L}*|funkcij\p{L}*\s+(?:jeter|ledvic|srca|plju[cč]))/iu;

/** Narocilo zahteva programiranje ali delo na projektu (nov ali obstojec). */
export const zahtevaProgramiranje = (cilj: string): boolean => zeliNovProjekt(cilj) || (PROGRAMIRANJE.test(cilj) && !NI_PROGRAMIRANJE.test(cilj));

export type OdvisnostiZeda = {
  /** Pot do Zeda ali null; privzeto najdiZed. */
  najdi?: () => string | null;
  /** Zagon programa; privzeto odklopljen proces brez lupine. Vrne true, ce se je proces zagnal. */
  zazeni?: (program: string, args: string[]) => Promise<boolean>;
  okolje?: NodeJS.ProcessEnv;
  platforma?: NodeJS.Platform;
  /** Mapa podatkov Line: z njo se pred odpiranjem v nastavitve Zeda vpise agent »lina« (zed-acp.server.ts). */
  root?: string;
  /** Vpis agenta; privzeto vpisiAgentaVZed, v preizkusih z vbrizganim zagonom samo, ce je podan. */
  pripraviAgenta?: (root: string, dom: string) => Promise<unknown>;
  /** Mapo je za nalogo ustvarila Lina ali je bila prazna: v Zedu sama potrdi »Trust and Continue« (zed-zaupanje.server.ts). */
  svezaMapa?: boolean;
  /** Priprava potrditve; privzeto pripraviZaupanjeZed, v preizkusih z vbrizganim zagonom samo, ce je podana. */
  pripraviZaupanje?: (root: string, mapa: string, dom: string) => Promise<(() => Promise<boolean>) | null>;
  /** Mapa je v Zedu ze odprta (null = ni znano); privzeto odprtaVZedu (zed-zaupanje.server.ts), z vbrizganim zagonom samo, ce je podana. */
  zeOdprta?: (mapa: string, dom: string) => Promise<boolean | null>;
  /** Zapis okna, da ga Lina po nalogi zapre; privzeto pripraviOkno (zed-okno.server.ts), v preizkusih z vbrizganim zagonom samo, ce je podan. */
  pripraviOkno?: (root: string, mapa: string, dom: string) => Promise<(() => Promise<boolean>) | null>;
};

/** Zed dobi okolje brez kljucev (kot vsak program, ki ga odpre Lina): njegov terminal ga podeduje. */
const privzetZagon = (okolje: NodeJS.ProcessEnv) => async (program: string, args: string[]) => {
  const { okoljeZagona } = await import("./odpri-program.server.ts");
  // Lina Zedove nastavitve vpise v XDG_CONFIG_HOME (potNastavitevZeda): Zed jih mora iskati na istem mestu
  const env = { ...okoljeZagona(okolje), HOME: okolje.HOME ?? homedir(), ...(okolje.XDG_CONFIG_HOME ? { XDG_CONFIG_HOME: okolje.XDG_CONFIG_HOME } : {}) };
  return new Promise<boolean>((resi) => {
    try {
      const otrok = spawn(program, args, { env, detached: true, stdio: "ignore", windowsHide: true, shell: false });
      otrok.once("error", () => resi(false));
      otrok.once("spawn", () => {
        otrok.unref();
        resi(true);
      });
    } catch {
      resi(false);
    }
  });
};

/**
 * Pot do urejevalnika Zed ali null. Zaprti svet (pregled 25. 12. 2026: /usr/sbin/zed je ZFS Event Daemon, »zed« je tudi ime drugih
 * orodij): »zeditor« je ime iz paketov distribucij in pomeni samo urejevalnik; »zed« velja samo, ce je del Zedove namestitve
 * (prava pot .../bin/zed z .../libexec/zed-editor ob njej, kot jo naredi uradni arhiv). Vse drugo se ne zazene.
 * shortcut: samo Linux in macOS (brez .exe); Windows, ko bo gradnja za Windows.
 */
export function najdiZed(okolje: NodeJS.ProcessEnv = process.env, d: { izvedljiva: (pot: string) => boolean; prava: (pot: string) => string | null } = DISK): string | null {
  const mape = [...new Set([...(okolje.PATH ?? "").split(":"), path.join(okolje.HOME ?? homedir(), ".local", "bin"), "/usr/local/bin", "/usr/bin"].filter((m) => path.isAbsolute(m)).map((m) => path.normalize(m)))];
  for (const mapa of mape) if (d.izvedljiva(path.join(mapa, "zeditor"))) return path.join(mapa, "zeditor");
  for (const mapa of mape) {
    const pot = path.join(mapa, "zed");
    const prava = d.izvedljiva(pot) ? d.prava(pot) : null;
    if (prava && path.basename(prava) === "zed" && path.basename(path.dirname(prava)) === "bin" && d.izvedljiva(path.join(path.dirname(path.dirname(prava)), "libexec", "zed-editor"))) return pot;
  }
  return null;
}
const DISK = {
  izvedljiva(pot: string): boolean {
    try {
      accessSync(pot, constants.X_OK); // pri mapi pomeni dostop, ne programa
      return statSync(pot).isFile();
    } catch {
      return false;
    }
  },
  prava(pot: string): string | null {
    try {
      return realpathSync(pot);
    } catch {
      return null;
    }
  },
};

async function privzetaPripravaAgenta(root: string, dom: string): Promise<unknown> {
  const a = await import("./zed-acp.server.ts");
  return existsSync(a.skriptaAcp()) ? a.vpisiAgentaVZed(a.vnosZedAgenta(root), a.potNastavitevZeda(dom)) : null;
}

/** Za pogovor, kadar odpriVZedu vrne null. Brez Zeda ali zaslona (false) Lina o Zedu ne govori. */
export const ZED_NI_ODPRT = {
  sl: "Zeda nisem odprla, ker iz njegove baze ne morem prebrati, ali je mapa v njem že odprta. Naloga teče naprej brez njega.",
  en: "I did not open Zed because I cannot read from its database whether the folder is already open in it. The task continues without it.",
};

/** Odpre mapo projekta v Zedu. true = Zed se je zagnal, null = Zed je, njegove baze pa ni mogoce prebrati. Nikoli ne vrze. */
export async function odpriVZedu(mapa: string, o: OdvisnostiZeda = {}): Promise<boolean | null> {
  const okolje = o.okolje ?? process.env;
  // preizkusi (node --test, vitest) brez podanega zagona pravega okna ne odprejo
  // tudi okolje procesa: preizkus, ki poda svoje okolje brez oznake, ne sme odpreti okna ali pisati v prave nastavitve Zeda
  if (!o.zazeni && [okolje, process.env].some((e) => e.NODE_TEST_CONTEXT || e.VITEST)) return false;
  // mapa je en argument in ni zastavica; relativna pot bi pomenila drugo mapo kot naloga
  if (!path.isAbsolute(mapa) || mapa.includes("\0")) return false;
  if (jeLinux(o.platforma) && !okolje.DISPLAY && !okolje.WAYLAND_DISPLAY) return false;
  const dom = okolje.HOME ?? homedir();
  const program = (o.najdi ?? (() => najdiZed(okolje)))();
  if (!program) return false;
  // Lina kot agent v Zedu: vnos agent_servers.lina; neuspeh (datoteka s komentarji, ni skripte) odpiranja ne ustavi
  const pripravi = o.pripraviAgenta ?? (o.zazeni ? null : privzetaPripravaAgenta);
  if (o.root && pripravi) await pripravi(o.root, dom).catch(() => undefined);
  const zaupanje = o.pripraviZaupanje ?? (o.zazeni ? null : async (r: string, m: string, d: string) => (await import("./zed-zaupanje.server.ts")).pripraviZaupanjeZed(r, m, { dom: d }));
  const potrdi = o.root && o.svezaMapa && zaupanje ? await zaupanje(o.root, mapa, dom).catch(() => null) : null;
  const okno = o.pripraviOkno ?? (o.zazeni ? null : async (r: string, m: string, d: string) => (await import("./zed-okno.server.ts")).pripraviOkno(r, m, { dom: d }));
  const zeOdprta = o.zeOdprta ?? (o.zazeni ? async () => false : async (m: string, d: string) => (await import("./zed-zaupanje.server.ts")).odprtaVZedu(m, d));
  const odprta = await zeOdprta(mapa, dom).catch(() => null);
  if (odprta === null) {
    // brez -n bi lahko zamenjala vsebino lastnikovega okna, z -n bi ze odprta mapa dobila drugo
    console.error("lina: Zeda nisem odprla, ker iz njegove baze ni mogoce prebrati, ali je mapa ze odprta");
    return null;
  }
  // zadnje pred zagonom: okno, ki ga lastnik odpre med pripravo, ni Linino; ze odprte mape si ne prisvoji
  const zapomni = !odprta && o.root && okno && jeLinux(o.platforma) && okolje.DISPLAY ? await okno(o.root, mapa, dom).catch(() => null) : null;
  // neodprta mapa bi brez -n zamenjala vsebino lastnikovega zadnjega okna; odprta bi z -n dobila se eno okno (izmerjeno 26. 12. 2026)
  const odprt = await (o.zazeni ?? privzetZagon(okolje))(program, odprta ? [mapa] : ["-n", mapa]).catch(() => false);
  // naloga na potrditev in iskanje okna ne caka
  if (odprt && potrdi) void potrdi().catch(() => false);
  if (odprt && zapomni) void zapomni().catch(() => false);
  return odprt;
}
