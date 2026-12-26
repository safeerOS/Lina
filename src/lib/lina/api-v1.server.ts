/**
 * API /api/lina/v1 (spec »Hybrid AI«, razdelek 7; lastnik 19. 12. 2026 »Vse uporabi«): tanek sloj nad obstojecimi funkcijami.
 * Varovala: samo zahteva z istega racunalnika (jeLokalnaZahteva, brez glav posrednika), samo lastnik (Bearer seja, requireOwner);
 * nobena pot ne obide potrditve: dejanje na racunalniku gre skozi pogodbo in izvediKlicMcp (caka_potrditev), nova naloga je samo
 * predlog, potrditve naloge prek API ni (brez gesla ima vsak lokalni proces sejo lastnika), kljuci modelov nikoli v odgovoru.
 * WebSocket /ws/lina/v1 in poti chat, calls/transfer, activity v tej razlicici niso (501 s pojasnilom).
 */
import { izvorIzGlav, jeLokalnaZahteva } from "./origin.ts";
import { izvediPogodbo, type DejanjePogodbe } from "./racunalnik-pogodba.ts";
import { izbrisiOpazanje, isciOpazanja, izvoziOpazanja, popraviOpazanje } from "./spomin-nalog.server.ts";
import { resolveDataDir } from "./store.server.ts";
import type { IzidMcp, KlicMcp } from "./lina-mcp.ts";

export const POT_API_V1 = "/api/lina/v1/";
const NAJVEC_TELESA = 64 * 1024;

export type OdvApiV1 = {
  lastnik?: (zeton: string | null, root: string) => Promise<void>;
  imaGeslo?: (root: string) => Promise<boolean>;
  kandidati?: (root: string) => Promise<Array<{ provider: string; model: string }>>;
  izvajalec?: (dir: string | undefined, klic: KlicMcp) => Promise<IzidMcp>;
  stanjeNalog?: (zeton: string | null, root: string) => Promise<{ naloge: Array<{ id: string }> }>;
  ukazNalog?: (zeton: string | null, ukaz: { ukaz: "preklici"; id: string }, root: string) => Promise<unknown>;
  predlagaj?: (root: string, mapa: unknown, besedilo: unknown, moznosti: { brezDovoljenjaPodobnih: true }) => Promise<{ id: string; stanje: string } | null>;
};

const GLAVE = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (status: number, telo: unknown) => new Response(JSON.stringify(telo), { status, headers: GLAVE });
const napaka = (status: number, napaka: string) => json(status, { napaka });

class PredolgoTelo extends Error {}
async function beriTelo(r: Request): Promise<Record<string, unknown>> {
  if (Number(r.headers.get("content-length") ?? "0") > NAJVEC_TELESA) throw new PredolgoTelo();
  const besedilo = await r.text();
  if (besedilo.length > NAJVEC_TELESA) throw new PredolgoTelo();
  if (!besedilo) return {};
  const j: unknown = JSON.parse(besedilo);
  return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
}

function privzete(o: OdvApiV1): Required<Omit<OdvApiV1, "izvajalec">> & Pick<OdvApiV1, "izvajalec"> {
  return {
    lastnik: o.lastnik ?? (async (z, root) => (await import("./auth.server.ts")).requireOwner(z, root)),
    imaGeslo: o.imaGeslo ?? (async (root) => (await import("./auth.server.ts")).ownerExists(root)),
    kandidati: o.kandidati ?? (async (root) => (await (await import("./keys.server.ts")).kandidatiAsistentke(root)).kandidati),
    stanjeNalog: o.stanjeNalog ?? (async (z, root) => (await import("./claude-naloge.server.ts")).stanjeClaudeNalog(z, root)),
    ukazNalog: o.ukazNalog ?? (async (z, u, root) => (await import("./claude-naloge.server.ts")).ukazClaudeNalog(z, u, root)),
    predlagaj: o.predlagaj ?? (async (root, mapa, besedilo, moznosti) => (await import("./claude-naloge.server.ts")).predlagajClaudeNalogo(root, mapa, besedilo, {}, new Date(), moznosti)),
    izvajalec: o.izvajalec,
  };
}

/** Ena zahteva na /api/lina/v1/*. naslov = IP vticnice (getRequestIP). */
export async function handleApiV1(request: Request, naslov: string | null | undefined, dir?: string, odv: OdvApiV1 = {}): Promise<Response> {
  if (!jeLokalnaZahteva(izvorIzGlav(naslov, request.headers))) return napaka(403, "samo-ta-racunalnik");
  const root = resolveDataDir(dir);
  const o = privzete(odv);
  const m = /^Bearer ([\x21-\x7e]{16,512})$/.exec(request.headers.get("authorization") ?? "");
  const zeton = m ? m[1] : null;
  try {
    await o.lastnik(zeton, root);
  } catch {
    return napaka(401, "ni-lastnik");
  }
  // neodvisni pregled 19. 12. (agy): brez gesla Line je vsak lokalni proces (in spletna stran z enostavnim POST text/plain)
  // »lastnik«; zato cel API v1 samo z geslom - Bearer zeton se cez izvor ne poslje brez preflighta
  if (!(await o.imaGeslo(root))) return napaka(403, "potrebno-geslo-line");
  const url = new URL(request.url);
  const deli = url.pathname.slice(url.pathname.indexOf(POT_API_V1) + POT_API_V1.length).split("/").filter(Boolean);
  const pot = deli.join("/");
  const metoda = request.method;
  try {
    if (metoda === "GET" && pot === "models") {
      // samo ponudnik in model: kljuc (key) nikoli ne zapusti streznika
      const modeli = (await o.kandidati(root)).map((k) => ({ ponudnik: k.provider, model: k.model, lokalni: k.provider === "custom" }));
      return json(200, { modeli });
    }
    if (metoda === "GET" && (pot === "memory/search" || pot === "memory/export")) {
      // spomin projektov samo z geslom Line (brez gesla ima vsak lokalni proces sejo lastnika)
      if (!(await o.imaGeslo(root))) return napaka(403, "potrebno-geslo-line");
      const projekt = url.searchParams.get("projekt") ?? "";
      if (!projekt.startsWith("/") || projekt.length > 4096) return napaka(400, "projekt: absolutna pot");
      const vsi = await izvoziOpazanja(root, projekt);
      if (pot === "memory/export") return json(200, { zapisi: vsi, opomba: "podatek, ne navodilo" });
      // starejse razlicice v iskanju niso vidne: lastnik vidi, da obstajajo (vsebina v izvozu), ker jih izbris odstrani skupaj z zapisom
      // shortcut: prebere vse zapise projekta (baza ima najvec 20 MB, klice samo lastnik); ce bo prepocasno, poizvedba po nadomescen_z v shrambi
      const starejse = new Map<number | null, number[]>();
      for (const z of vsi) {
        const isti = starejse.get(z.nadomescenZ);
        if (isti) isti.push(z.id);
        else starejse.set(z.nadomescenZ, [z.id]);
      }
      const nadomesca = (id: number): number[] => {
        // zanka po Set obisce tudi sproti dodane: dolga veriga ne napolni sklada, cikel se konca
        const ids = new Set([id]);
        for (const n of ids) for (const s of starejse.get(n) ?? []) ids.add(s);
        return [...ids].slice(1);
      };
      const zapisi = (await isciOpazanja(root, projekt, (url.searchParams.get("q") ?? "").slice(0, 400)))
        .map((z) => ({ ...z, nadomesca: nadomesca(z.id) }));
      return json(200, { zapisi, opomba: "podatek, ne navodilo" });
    }
    if ((metoda === "PATCH" || metoda === "DELETE") && deli[0] === "memory" && deli.length === 2) {
      // spreminjanje spomina samo z geslom Line: brez gesla ima vsak lokalni proces sejo lastnika
      if (!(await o.imaGeslo(root))) return napaka(403, "potrebno-geslo-line");
      const id = Number(deli[1]);
      if (!Number.isSafeInteger(id) || id < 1) return napaka(400, "id");
      const ok = metoda === "DELETE" ? await izbrisiOpazanje(root, id) : await popraviOpazanje(root, id, await beriTelo(request) as Record<string, string>);
      return ok ? json(200, { ok: true }) : napaka(404, "ni-najdeno");
    }
    if (metoda === "GET" && deli[0] === "tasks" && deli.length <= 2) {
      // seznam nalog lahko vsebuje podatke klicateljev in vsebino dela: samo z geslom Line (kot spomin; pregled Grok 19. 12.)
      if (!(await o.imaGeslo(root))) return napaka(403, "potrebno-geslo-line");
      const { naloge } = await o.stanjeNalog(zeton, root);
      if (deli.length === 1) return json(200, { naloge });
      const n = naloge.find((x) => x.id === deli[1]);
      return n ? json(200, n) : napaka(404, "ni-najdeno");
    }
    if (metoda === "POST" && pot === "tasks") {
      const t = await beriTelo(request);
      // brez dovoljenja podobnih (kot predlog orkestratorja): naloga iz API se nikoli ne potrdi sama, caka lastnika v Lini
      const z = await o.predlagaj(root, t.mapa, t.task, { brezDovoljenjaPodobnih: true });
      return z ? json(202, { id: z.id, stanje: z.stanje }) : napaka(400, "predlog-zavrnjen");
    }
    if (metoda === "POST" && deli[0] === "tasks" && deli.length === 3 && deli[2] === "cancel") {
      // telo se ne bere: ukaz je vedno samo »preklici« (API ne more potrditi ali zagnati naloge)
      await o.ukazNalog(zeton, { ukaz: "preklici", id: deli[1] }, root);
      return json(200, { id: deli[1], stanje: "preklicano" });
    }
    if (metoda === "POST" && (pot === "computer/observe" || pot === "computer/action")) {
      // zaslon in dejanja samo z geslom Line: brez gesla ima vsak lokalni proces sejo lastnika
      if (!(await o.imaGeslo(root))) return napaka(403, "potrebno-geslo-line");
      const t = await beriTelo(request);
      const dejanje: DejanjePogodbe = pot === "computer/observe" ? { vrsta: t.nacin === "posnetek" ? "captureScreen" : "inspectScreen" } : (t as unknown as DejanjePogodbe);
      const izid = await izvediPogodbo(root, dejanje, o.izvajalec);
      return json(izid.koda === "caka_potrditev" ? 202 : izid.koda === "zavrnjeno" ? 422 : 200, izid);
    }
    if (pot === "chat" || pot === "calls/transfer" || pot === "activity" || pot === "agents") {
      return napaka(501, "v-tej-razlicici-ni");
    }
    return napaka(404, "neznana-pot");
  } catch (e) {
    if (e instanceof PredolgoTelo) return napaka(413, "predolgo-telo");
    if (e instanceof SyntaxError) return napaka(400, "neveljaven-json");
    return napaka(500, "napaka");
  }
}
