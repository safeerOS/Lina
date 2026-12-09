import { homedir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { definePlugin } from "nitro";

const KLJUC = Symbol.for("lina.zagon.zeton");
const GLAVA = "x-lina-zagon";
const NASLOV = "http://127.0.0.1/api/zagon";

const ZETONI = Symbol.for("lina.zetoni.lupine");

type Globalno = { [KLJUC]?: string; [ZETONI]?: { lupina?: string; koncaj?: string; prevzeto?: boolean } };

/** Standardne poti za uporabniske in sistemske programe, ki v GUI okoljih (desktop/systemd) pogosto manjkajo v PATH. */
function dopolniPath(pathNiz?: string, dom: string = homedir(), windows: boolean = process.platform === "win32"): string {
  // naloga 82: na Windows bi bile /usr/bin ... mape na korenu trenutnega diska (ustvari jih lahko vsak uporabnik) pred sistemskimi
  if (windows) return pathNiz ?? "";
  const obstojece = (pathNiz ?? "").split(path.delimiter).filter(Boolean);
  const prednostne = [
    path.join(dom, ".local/bin"),
    path.join(dom, ".kimi-code/bin"),
    path.join(dom, ".npm-global/bin"),
    path.join(dom, ".cargo/bin"),
    path.join(dom, "bin"),
    "/usr/local/bin",
    "/usr/local/sbin",
  ];
  const sistemske = [
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
  const zbrane: string[] = [];
  // naloga 38: sistemske mape NAJPREJ, uporabniske (pisljive za vsak proces uporabnika) na konec - bwrap, git, adb se ne zamenjajo
  for (const p of [...prednostne.filter((x) => x.startsWith("/usr/")), ...sistemske]) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  for (const p of obstojece) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  for (const p of prednostne) {
    if (!zbrane.includes(p)) zbrane.push(p);
  }
  return zbrane.join(path.delimiter);
}

/** Naloga 11 N2: kot prevzemiZetone v zetoni-lupine.server.ts (isti kljuc); vticnik ne uvaza kode Line (G3b). Naloga 12 #6: samo enkrat. */
function prevzemiZetone(): void {
  const z = ((globalThis as Globalno)[ZETONI] ??= {});
  if (!z.prevzeto) {
    if (process.env.LINA_LUPINA_ZETON) z.lupina = process.env.LINA_LUPINA_ZETON;
    if (process.env.LINA_KONCAJ_ZETON) z.koncaj = process.env.LINA_KONCAJ_ZETON;
    z.prevzeto = true;
  }
  delete process.env.LINA_LUPINA_ZETON;
  delete process.env.LINA_KONCAJ_ZETON;
}

/**
 * Priprava glasu ob zagonu programa. Vticnik ne uvozi kode Line (imel bi svojo kopijo stanja v pomnilniku),
 * ampak poslje eno notranjo zahtevo POST na /api/zagon z enkratnim zetonom prek globalThis.
 */
export default definePlugin((nitroApp) => {
  // naloga 11 N2: zetona lupine iz okolja v pomnilnik, preden streznik zazene kateregakoli otroka (otroci ju ne podedujejo)
  prevzemiZetone();
  // Obogati PATH z uporabniskimi mapami (naloga 38: na konec, za sistemskimi) za orodja in agente v GUI okolju
  process.env.PATH = dopolniPath(process.env.PATH);
  const zeton = randomBytes(32).toString("hex");
  (globalThis as Globalno)[KLJUC] = zeton;
  // A4: ob napaki (streznik se ni pripravljen, 5xx) se zahteva ponovi; 403 pomeni, da je zagon ze opravljen
  void zazeniZPonovitvijo(() =>
    nitroApp.fetch(
      new Request(NASLOV, {
        method: "POST",
        headers: { [GLAVA]: zeton },
      }),
    ),
  );
});

/** Pregled racunalnika A4: do `poskusi` poskusov z naraščajočim premorom; vrne true, ko zagon uspe (ali je ze opravljen). */
export async function zazeniZPonovitvijo(
  poslji: () => Response | Promise<Response>,
  o: { poskusi?: number; premorMs?: number; spi?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const poskusi = o.poskusi ?? 5;
  const spi = o.spi ?? ((ms: number) => new Promise<void>((v) => setTimeout(v, ms)));
  for (let i = 1; i <= poskusi; i++) {
    try {
      const odgovor = await poslji();
      if (odgovor.status < 500) return true;
    } catch {
      /* streznik se ni pripravljen: ponovi */
    }
    if (i < poskusi) await spi((o.premorMs ?? 1000) * i);
  }
  console.error("lina: zagon programa ni uspel ob nobenem poskusu; zaprite in znova odprite Lino");
  return false;
}
