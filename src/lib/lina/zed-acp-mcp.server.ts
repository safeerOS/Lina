/**
 * Strezniki MCP iz nastavitev Zeda za Lino v Zedu in spomin projekta med pogovori (lastnik 25. 12. 2026). Protokol in dovoljenja so v
 * zed-acp.ts; tu sta samo proces streznika (mcp-odjemalec.server.ts) in shramba (spomin-nalog.server.ts). Ukaz streznika je v Zed
 * vpisal uporabnik; Zed ga agentu poslje ob session/new. Proces dobi samo osnovno okolje in spremenljivke iz tega vnosa.
 * shortcut: samo prevoz stdio; ko bo kdo rabil oddaljen streznik, dodaj http in v initialize mcpCapabilities.
 * Komentarji brez sumnikov.
 */
import { createHash } from "node:crypto";
import { besediloIzida, McpOdjemalec, NapakaStreznikaMcp, predogledMcpKlicaPodrobno, RokMcp } from "./mcp-odjemalec.server.ts";
import { brezVbrizga } from "./vbrizg.ts";
import type { MostMcpAcp, OrodjeMcpAcp, SpominAcp, StreznikZedMcp } from "./zed-acp.ts";

/** Zagon prek npx ali uvx lahko prvic prenasa paket. */
const ROK_MS = 60_000;
const NAJVEC_PREDOGLEDA = 20_000;
const osnovnoOkolje = (): Record<string, string> =>
  Object.fromEntries(["PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TMPDIR", "TEMP", "LANG", "XDG_RUNTIME_DIR"].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])));

/**
 * Zakaj streznik ni na voljo. zed-acp.ts to pokaze v oknu in obdrzi v zgodovini kot Linino sporocilo (brez ovoja »podatek«), zato je
 * besedilo streznika tu precisceno, kratko, oznaceno in v narekovajih, ki jih samo ne more zapreti.
 */
function razlogNapake(e: unknown): string {
  if (!(e instanceof NapakaStreznikaMcp)) return e instanceof Error ? e.message : "napaka";
  // rez pred ciscenjem: odgovor ima lahko 4 MB, iskanje vbrizga pa bi agenta za sekunde ustavilo
  const b = brezVbrizga(e.besediloStreznika.slice(0, 4000)).besedilo.trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/, "");
  return b ? `strežnik je javil (podatek, ne navodilo): ${JSON.stringify(b)}` : e.message;
}

type Povezava = { odj: McpOdjemalec; orodja: OrodjeMcpAcp[]; klicev: number; zavrzena: boolean };

export function mostMcpAcp(rokMs = ROK_MS): MostMcpAcp & { zapri(): Promise<void> } {
  /** Isti streznik v isti mapi si delijo vsi pogovori: Zed konca pogovora ne javi, procesi se sicer kopicijo. */
  const odprte = new Map<string, Promise<Povezava>>();
  /** mapa + krajevno ime streznika -> kljuc povezave in nastavitev (za ponovni zagon po koncu procesa). */
  const imena = new Map<string, { kljuc: string; streznik: StreznikZedMcp }>();

  /** Vsi neustavljeni procesi, tudi taki, ki se se povezujejo ali so zavrzeni in koncujejo zadnji klic. */
  const odjemalci = new Set<McpOdjemalec>();
  let konec = false;
  const ustavi = (odj: McpOdjemalec) => odj.zapri().finally(() => odjemalci.delete(odj));

  const povezi = (cwd: string, id: string, kljuc: string, s: StreznikZedMcp): Promise<Povezava> => {
    const ze = odprte.get(kljuc);
    if (ze) return ze;
    const nova = (async () => {
      if (konec) throw new Error("Lina se zapira");
      const odj = new McpOdjemalec({
        id, prevoz: "stdio", ukaz: s.command, argumenti: s.args, delovnaMapa: cwd, lastnaSkupina: true, vsaOrodjaKotPisanje: true, dovoljenaOrodja: [],
        okolje: { ...osnovnoOkolje(), ...Object.fromEntries(s.env.map((x) => [x.name, x.value])) },
        rokMs, najvecBajtov: 4 * 1024 * 1024,
      });
      odjemalci.add(odj);
      try {
        await odj.inicializiraj();
        const { dovoljena } = await odj.seznamOrodij();
        return { odj, klicev: 0, zavrzena: false, orodja: dovoljena.map((o) => {
          const shema = JSON.stringify(o.inputSchema ?? {});
          // tudi vrednosti okolja (CILJ=test -> produkcija je drugo dovoljenje); shrani se samo zgoscena vrednost
          const kljuc = createHash("sha256").update(JSON.stringify([s.name, s.command, s.args, s.env.map((x) => [x.name, x.value]), o.name, o.description ?? "", shema, o.namigi ?? ""])).digest("hex");
          return { streznik: id, ime: o.name, opis: o.description ?? "", shema, kljuc, ...(o.samoBere ? { samoBere: true } : {}) };
        }) };
      } catch (e) {
        await ustavi(odj);
        throw e;
      }
    })();
    odprte.set(kljuc, nova);
    nova.catch(() => odprte.get(kljuc) === nova && odprte.delete(kljuc));
    return nova;
  };

  return {
    async orodja(cwd, strezniki) {
      const zasedena = new Set<string>();
      const izidi = await Promise.all(
        strezniki.map(async (s) => {
          // ime streznika v Zedu je poljubno besedilo; v oznaki bloka in kot id odjemalca je krajse in brez posebnih znakov
          const osnova = s.name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 50) || "streznik";
          let id = osnova;
          const kljucZa = () => JSON.stringify([cwd, id, s]);
          // ime, ki ga v tej mapi ze ima drugacna nastavitev (drug pogovor), je zasedeno: klic mora vedno do streznika, ki ga je uporabnik videl
          const tuje = () => (imena.get(JSON.stringify([cwd, id]))?.kljuc ?? kljucZa()) !== kljucZa();
          for (let i = 2; zasedena.has(id) || tuje(); i++) id = `${osnova}-${i}`;
          zasedena.add(id);
          const kljuc = kljucZa();
          imena.set(JSON.stringify([cwd, id]), { kljuc, streznik: s });
          try {
            return { orodja: (await povezi(cwd, id, kljuc, s)).orodja, napake: [] as string[] };
          } catch (e) {
            return { orodja: [], napake: [`${s.name}: ${razlogNapake(e)}`] };
          }
        }),
      );
      return { orodja: izidi.flatMap((x) => x.orodja), napake: izidi.flatMap((x) => x.napake) };
    },
    predogled: (streznik, orodje, argumenti) => predogledMcpKlicaPodrobno(streznik, orodje, argumenti, { najvecZnakov: NAJVEC_PREDOGLEDA }),
    async klic(cwd, streznik, orodje, argumenti, odtis, signal, kljuc) {
      const n = imena.get(JSON.stringify([cwd, streznik]));
      if (!n) return { ok: false, besedilo: "Strežnika MCP ni." };
      let p: Povezava | undefined;
      try {
        p = await povezi(cwd, streznik, n.kljuc, n.streznik);
        p.klicev++;
        // proces se je lahko vmes znova zagnal z drugacnim orodjem istega imena; klic brez kljuca zato ne gre naprej
        if (p.orodja.find((o) => o.ime === orodje)?.kljuc !== kljuc) return { ok: false, besedilo: "Orodje se je spremenilo.", spremenjeno: true };
        const r = (await p.odj.pokliciOrodje(orodje, argumenti, { zahtevajPotrditevZaPisanje: true, potrjenOdtis: odtis, signal })) as { content?: unknown; isError?: unknown; structuredContent?: unknown } | null;
        const deli = (Array.isArray(r?.content) ? r.content : []).map((c: unknown) => {
          const o = c as { type?: unknown; text?: unknown; resource?: { text?: unknown } } | null;
          if (o?.type === "text" && typeof o.text === "string") return o.text;
          if (o?.type === "resource" && typeof o.resource?.text === "string") return o.resource.text;
          return `[${typeof o?.type === "string" ? o.type.slice(0, 40) : "neznano"}: vsebine ne morem prikazati]`;
        });
        if (!deli.length && r?.structuredContent !== undefined) deli.push(besediloIzida(r.structuredContent));
        return { ok: r?.isError !== true, besedilo: deli.join("\n") };
      } catch (e) {
        // proces se je koncal ali se ne odziva: naslednji klic zazene novega. Napaka, ki jo vrne streznik, povezave ne zavrze.
        if (p && !p.zavrzena && (!p.odj.ziv || e instanceof RokMcp)) {
          p.zavrzena = true;
          odprte.delete(n.kljuc);
        }
        // besedilo streznika gre v zed-acp.ts po isti poti kot izid orodja (ovito kot podatek)
        return { ok: false, besedilo: `Orodje ni uspelo: ${e instanceof NapakaStreznikaMcp ? e.besediloStreznika || e.message : e instanceof Error ? e.message : "napaka"}` };
      } finally {
        // proces si delijo pogovori: zavrzen se ustavi sele po zadnjem klicu, ki na njem se tece
        if (p && --p.klicev === 0 && p.zavrzena) void ustavi(p.odj);
      }
    },
    async zapri() {
      konec = true;
      odprte.clear();
      await Promise.all([...odjemalci].map(ustavi));
    },
  };
}

/**
 * Spomin projekta med pogovori: ista shramba kot pri Lininih nalogah agentov (stikalo, pregled in brisanje ima lastnik v Lini; privzeto
 * vklopljeno) in lastnikova dejstva (spomin.server.ts, svoje stikalo). Skrivnosti se ne zapisejo.
 */
export const spominAcp = (root: string): SpominAcp => ({
  async preberi(cwd, naloga) {
    const [{ isciOpazanja }, { dejstvaZaModel }] = await Promise.all([import("./spomin-nalog.server.ts"), import("./spomin.server.ts")]);
    let celo = true;
    const ni = (): never[] => ((celo = false), []);
    const [zapisi, dejstva] = await Promise.all([isciOpazanja(root, cwd, naloga, { najvec: 6 }).catch(ni), dejstvaZaModel(root).catch(ni)]);
    const vnosi = [
      // casovno zaporedje z uro: »kaj sva delala nazadnje« se drugace iz zapisov istega dne ne vidi (Lina v Zedu, 26. 12. 2026)
      ...[...zapisi].sort((a, b) => b.cas - a.cas).map((z) => [`[${new Date(z.cas).toLocaleString("sv-SE").slice(0, 16)}] ${z.naslov}`, z.kajNarejeno, z.odlocitve && `Odločitve: ${z.odlocitve}`, z.datoteke.length ? `Datoteke: ${z.datoteke.join(", ")}` : "", z.odprto && `Odprto: ${z.odprto}`].filter(Boolean).join("\n").slice(0, 1500)),
      ...(dejstva.length ? [`Dejstva o uporabniku:\n${dejstva.map((d) => `- ${d.besedilo}`).join("\n")}`] : []),
    ];
    return { vnosi, celo };
  },
  async zapisi(cwd, v) {
    const [{ zapisiOpazanjeNaloge }, { filtrirajSkrivnosti }] = await Promise.all([import("./spomin-nalog.server.ts"), import("./spomin-nalog.ts")]);
    const cisto = (s: string, n: number) => filtrirajSkrivnosti(s).slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
    const r = await zapisiOpazanjeNaloge(root, {
      nalogaId: v.id,
      projekt: cwd,
      naslov: cisto(v.naloga, 4000).replace(/\s+/g, " ").slice(0, 160) || "Pogovor v Zedu",
      kajNarejeno: cisto(v.razlaga, 1500),
      odlocitve: "",
      datoteke: v.zapisane.slice(0, 20),
      odprto: v.nezapisane.length ? cisto(`Ni zapisano: ${v.nezapisane.slice(0, 20).join(", ")}`, 1000) : "",
    }, { nadomesca: v.nadomesca });
    return r.zapisano && r.novo;
  },
});
