/**
 * Lina vodi zunanje agente prek ACP (lastnik 27. 12. 2026: »Lina vodi agy, OpenCode in grok in claude prek ACP, njihova vprašanja pa pridejo
 * k tebi v Lino«). Agent Client Protocol v1: Lina zazene agenta in z njim govori JSON-RPC 2.0 po stdio, eno sporocilo na vrstico. Ta
 * datoteka je cista logika brez diska, omrezja in procesov (zagon: acp-odjemalec.server.ts). Zamisel vodenja agentov: dsh-Go; koda je nasa.
 *
 * ACP sam NI varovalo: agent vprasa samo, ce to zahtevajo njegove nastavitve (izmerjeno 27. 12. 2026: agy z lastnikovimi nastavitvami je brez
 * vprasanja pisal in pognal ukaz; grok brez pravila »ask« je brez vprasanja pognal touch). Zato:
 * - meja je peskovnik (claude-naloge.server.ts ovojAcp), nastavitve agenta v njem napise Lina: vprasaj za vse, razen branja v projektu;
 * - vse, kar pride od agenta, je podatek. Orodje doloci oblika vnosa (dejanjeIzVprasanja), ne agentova oznaka kind ali naslov;
 * - »dovoli« je vedno samo enkrat (allow_once); trajne moznosti agenta (allow_always) Lina nikoli ne izbere;
 * - dejanje, ki ni branje in se konca brez Lininega dovoljenja za ta klic, ali sprememba nacina: agent se ustavi (krsitev);
 * - klicev agenta fs/* in terminal/* Lina ne izvaja: tekli bi zunaj peskovnika z Lininimi pravicami.
 */
import { PROTOKOL_ACP } from "./zed-acp.ts";

/** Najvec nadaljevanj po zavrnitvi (Grok po »ne« konca potezo; brez nadaljevanja ena zavrnitev konca vso nalogo). */
export const NAJVEC_NADALJEVANJ = 3;
export const NADALJUJ_PO_ZAVRNITVI = "Lastnik je zadnje dejanje zavrnil. Ne ponavljaj ga. Nalogo nadaljuj brez njega ali v porocilo napisi, cesa zato nisi mogel narediti.";

export type AgentAcp = "opencode" | "grok";
/** agy ni na seznamu: da njegove ciste nastavitve res vprasajo, ni bilo mogoce izmeriti (kvota racuna); do meritve ostane v terminalu. */
export const AGENTI_ACP: readonly AgentAcp[] = ["opencode", "grok"];
export const jeAgentAcp = (a: string): a is AgentAcp => (AGENTI_ACP as readonly string[]).includes(a);

/**
 * OpenCode 1.19: OPENCODE_PERMISSION velja nad nastavitvami; OPENCODE_DISABLE_PROJECT_CONFIG prezre opencode.json projekta (izmerjeno: projekt
 * z »allow« za vse ni utisal vprasanj). Branje v projektu ni vprasanje (kot pri Claude Code v Lini), branje zunaj mape vprasa sam. Podagenta (task) ni: njegova vprasanja imajo drugo
 * sejo in do Line ne pridejo.
 */
export const OKOLJE_OPENCODE: Readonly<Record<string, string>> = {
  OPENCODE_PERMISSION: JSON.stringify({ "*": "ask", read: "allow", glob: "allow", grep: "allow", list: "allow", todowrite: "allow", todoread: "allow", external_directory: "ask", task: "deny" }),
  OPENCODE_DISABLE_PROJECT_CONFIG: "1",
  OPENCODE_DISABLE_AUTOUPDATE: "1",
};
/** Grok 1.0: pravilo »ask« ima prednost pred vsakim »allow«, tudi iz projekta; brez njega touch in mkdir stececa brez vprasanja (izmerjeno). */
export const NASTAVITVE_GROKA = '[cli]\nauto_update = false\n[ui]\npermission_mode = "ask"\n[permission]\nask = ["Bash", "Edit", "Write", "WebFetch", "WebSearch", "MCPTool"]\n';

export const argvAcp = (agent: AgentAcp): string[] => (agent === "opencode" ? ["acp"] : ["--permission-mode", "default", "--no-subagents", "--no-plan", "agent", "--no-leader", "stdio"]);

type Zapis = Record<string, unknown>;
const zapis = (x: unknown): Zapis | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Zapis) : null);
const niz = (x: unknown): string => (typeof x === "string" ? x : "");

/** Agenti ukaz in pot poimenujejo razlicno (agy: CommandLine). Vec kljucev z razlicno vrednostjo: ne vemo, katerega bo agent uporabil. */
const razlicni = (r: Zapis, kljuci: readonly string[]): boolean => new Set(kljuci.filter((k) => r[k] !== undefined).map((k) => JSON.stringify(r[k]))).size > 1;
/** Prvi prisoten kljuc, tudi ce ni niz (tak vnos je neznano dejanje). */
const KLJUCI_UKAZA = ["command", "CommandLine", "commandLine", "command_line", "cmd"] as const;
const ukazVnosa = (r: Zapis | null): unknown => KLJUCI_UKAZA.map((k) => r?.[k]).find((v) => v !== undefined);
const KLJUCI_POTI = ["file_path", "filepath", "filePath", "path"] as const;
const KLJUCI_VSEBINE = ["content", "new_string", "newString", "diff", "patch", "edits"] as const;

/**
 * Dejanje za Linino vprasanje: ime orodja in CEL vnos, da lastnik vidi vse, kar agent poslje. Odloca oblika vnosa, strozje velja: ukaz je Bash,
 * tudi ce agent pravi »branje«; pot z vsebino je pisanje; branje samo, ce se ujemata oblika in oznaka; vse drugo »acp_neznano« (nevarno).
 * null = vnosa ni, lastniku ni kaj pokazati (Lina zavrne).
 */
export function dejanjeIzVprasanja(klic: unknown): { orodje: string; vnos: Zapis } | null {
  const k = zapis(klic);
  const r = zapis(k?.rawInput);
  if (!k || !r || !Object.keys(r).length) return null;
  const razlike = (Array.isArray(k.content) ? k.content : []).map(zapis).filter((c): c is Zapis => c?.type === "diff");
  const pot = KLJUCI_POTI.map((p) => niz(r[p])).find(Boolean) ?? "";
  const vsebina = KLJUCI_VSEBINE.some((p) => r[p] !== undefined);
  // razlika, ki je v vnosu ni ali kaze na drugo datoteko, gre v prikaz
  const drugam = razlike.some((d) => niz(d.path) !== pot);
  const vnos: Zapis = { ...r, ...(razlike.length && (!vsebina || drugam) ? { razlika: razlike } : {}) };
  const zNaslovom = { ...vnos, naslov: niz(k.title) };
  const ukaz = ukazVnosa(r);
  if (razlicni(r, KLJUCI_UKAZA) || razlicni(r, KLJUCI_POTI)) return { orodje: "acp_neznano", vnos: zNaslovom };
  if (ukaz !== undefined) return typeof ukaz === "string" && ukaz ? { orodje: "Bash", vnos: { command: ukaz, ...vnos } } : { orodje: "acp_neznano", vnos: zNaslovom };
  if (niz(r.url)) return { orodje: "WebFetch", vnos };
  if (pot && (vsebina || razlike.length)) return drugam ? { orodje: "acp_neznano", vnos: zNaslovom } : { orodje: "Write", vnos: { file_path: pot, ...vnos } };
  if (pot && k.kind === "read") return { orodje: "Read", vnos: { file_path: pot, ...vnos } };
  return { orodje: "acp_neznano", vnos: zNaslovom };
}

export type IzidVprasanja = { outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } };
/** Odgovor agentu. Brez ponujene enkratne moznosti »dovoli« ne velja: dovoljeno = false. */
export function izberiMoznost(moznosti: unknown, dovoli: boolean): { dovoljeno: boolean; izid: IzidVprasanja } {
  const vse = (Array.isArray(moznosti) ? moznosti : []).map(zapis);
  const najdi = (vrsta: string) => niz(vse.find((m) => m?.kind === vrsta && niz(m.optionId))?.optionId);
  const da = dovoli ? najdi("allow_once") : "";
  if (da) return { dovoljeno: true, izid: { outcome: { outcome: "selected", optionId: da } } };
  const ne = najdi("reject_once");
  return { dovoljeno: false, izid: { outcome: ne ? { outcome: "selected", optionId: ne } : { outcome: "cancelled" } } };
}

const BRALNE = new Set(["read", "search"]);
/** Agentov lastni seznam opravil: brez ucinka zunaj agenta, agenta ga oznacita kot »other«. */
const SEZNAM_OPRAVIL = /^(?:todo_?(?:write|read)|update_?plan)$/i;

/** OpenCode tako javi klic orodja z napacnimi argumenti: nic se ni izvedlo. */
const NEVELJAVEN = (r: Zapis | null): boolean => !!r && Object.keys(r).length === 2 && typeof r.tool === "string" && typeof r.error === "string";

/**
 * Kaj sme agent po »dovoli« narediti: vsako prikazano polje ostane enako, ukaz, pot in naslov (pod katerimkoli kljucem) tudi. Nova vsebina je
 * dovoljena samo, ce je lastnik videl razliko (OpenCode vprasa z »diff«, dela pa z oldString/newString).
 */
/** OpenCode vprasa z absolutno potjo, v vnosu orodja pa je lahko relativna na delovno mapo. */
const enako = (a: unknown, b: unknown, cwd: string | null): boolean => {
  const cela = (v: unknown) => (cwd !== null && typeof v === "string" && v && !v.startsWith("/") ? `${cwd}/${v.replace(/^(?:\.\/)+/, "")}` : v);
  return JSON.stringify(cela(a)) === JSON.stringify(cela(b));
};
const drugacen = (dovoljen: Zapis, r: Zapis, cwd: string): boolean =>
  Object.keys(r).some((k) => dovoljen[k] !== undefined && JSON.stringify(dovoljen[k]) !== JSON.stringify(r[k])) ||
  [KLJUCI_UKAZA, KLJUCI_POTI, ["url"]].some((s) => {
    const prej = s.map((k) => dovoljen[k]).find((v) => v !== undefined);
    return s.some((k) => r[k] !== undefined && !enako(prej, r[k], s === KLJUCI_POTI ? cwd : null));
  }) ||
  (dovoljen.diff === undefined && KLJUCI_VSEBINE.some((k) => r[k] !== undefined && dovoljen[k] === undefined));

/** Sled klicev orodij ene seje; vrne razlog krsitve ali null. [zacetniNacin] je iz odgovora na session/new. */
export function sledKlicev(): { delovnaMapa: (m: string) => void; zacetniNacin: (n: string) => void; vprasan: (id: string) => void; dovoli: (id: string, vnos: unknown) => void; dogodek: (u: unknown) => string | null } {
  /** true = agent ga je oznacil kot branje, false = ni branje (dokoncno), brez zapisa = se brez oznake. */
  const branja = new Map<string, boolean>();
  /** »Dovoli« velja za en klic: po koncu klica ga ni vec. */
  const dovoljeni = new Map<string, Zapis>();
  const vprasani = new Set<string>();
  const ukazi = new Set<string>();
  let nacin: string | null = null;
  let mapa = "";
  return {
    delovnaMapa: (m) => void (mapa = m),
    zacetniNacin: (n) => void (nacin = n || null),
    vprasan: (id) => void vprasani.add(id),
    dovoli: (id, vnos) => void (id && dovoljeni.set(id, zapis(vnos) ?? {})),
    dogodek: (u0) => {
      const u = zapis(u0);
      if (!u) return null;
      if (u.sessionUpdate === "current_mode_update") {
        const nov = niz(u.currentModeId);
        // brez znanega zacetnega nacina je tudi prva sprememba sprememba
        if (nov !== nacin) return `agent je spremenil nacin dovoljenj (${nov})`;
        return null;
      }
      if (u.sessionUpdate !== "tool_call" && u.sessionUpdate !== "tool_call_update") return null;
      const id = niz(u.toolCallId);
      const r = zapis(u.rawInput);
      const opravila = (SEZNAM_OPRAVIL.test(niz(u.title)) && ukazVnosa(r) === undefined) || NEVELJAVEN(r);
      // Oznaka pride lahko sele v drugem dogodku istega klica (Grok, izmerjeno). Ukaz v vnosu ali druga vrsta jo ovrze za vedno.
      // »other« ne pove nicesar: Grok tako oznaci izpis mape in branje pove v svojem polju read_only
      const bralno = opravila || BRALNE.has(niz(u.kind)) || (u.kind === "other" && zapis(zapis(u._meta)?.["x.ai/tool"])?.read_only === true);
      if (ukazVnosa(r) !== undefined) ukazi.add(id);
      if (ukazVnosa(r) !== undefined || (u.kind !== undefined && u.kind !== "other" && !bralno)) branja.set(id, false);
      else if (bralno && branja.get(id) !== false) branja.set(id, true);
      const ime = niz(u.title) || id || "brez imena";
      const dovoljen = id ? dovoljeni.get(id) : undefined;
      if (dovoljen && r && drugacen(dovoljen, r, mapa)) return `agent je po dovoljenju spremenil dejanje (${ime})`;
      // OpenCode javi in_progress ze pred vprasanjem (izmerjeno), zato steje sele konec
      if (u.status !== "completed" && u.status !== "failed") return null;
      dovoljeni.delete(id);
      const branje = branja.get(id) === true;
      // brez oznake klica ni mogoce vedeti, na kateri klic se nanasa naslednji dogodek
      if (!id) branja.delete(id);
      if (dovoljen || branje) return null;
      // neuspel ukaz brez vprasanja je vseeno tekel; neuspelo urejanje je agent pogosto zavrnil sam, preden bi vprasal
      if (u.status === "failed" && (!ukazi.has(id) || vprasani.has(id))) return null;
      return `agent je brez Lininega dovoljenja izvedel dejanje (${ime})`;
    },
  };
}

/** Lastnikova izbira modela iz opencode.json(c); iz datoteke vzame samo to polje (v njej so lahko kljuci). null = polja ni, "" = neberljivo. */
export function modelIzNastavitev(jsonc: string): string | null {
  try {
    const cisto = jsonc.replace(/^\uFEFF/, "")
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, n?: string) => n ?? "")
      .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, n?: string) => n ?? "");
    const v = zapis(JSON.parse(cisto));
    if (v && v.model === undefined) return null;
    const m = niz(v?.model);
    return /^[^\s/{}\p{Cc}]{1,60}\/[^\s{}\p{Cc}]{1,200}$/u.test(m) ? m : "";
  } catch {
    return "";
  }
}

export type OdvisnostiAcp = {
  /** Poslje eno sporocilo agentu (vrstico zapise strezniski del). */
  poslji: (o: Zapis) => void;
  /** Vprasanje lastniku; vrne samo true za izrecni »dovoli«. */
  vprasaj: (orodje: string, vnos: Zapis) => Promise<boolean>;
  vrstica: (besedilo: string) => void;
  /** Model, ki ga je lastnik izbral v agentovih nastavitvah (Lina jih agentu ne pokaze); null = ni izbran, "" = izbire ni mogoce prebrati. */
  model?: string | null;
  /** Krsitev: agent se ustavi takoj. */
  krsitev: (razlog: string) => void;
};

export type IzidAcp = { uspeh: boolean; razlog: string };

/** En pogovor z agentom: rokovanje, seja, poziv in nadaljevanja po zavrnitvi. sprejmi() dobi vsako vrstico izpisa agenta. */
export function odjemalecAcp(o: OdvisnostiAcp): { sprejmi: (vrstica: string) => void; teci: (cwd: string, poziv: string) => Promise<IzidAcp>; preklici: () => void } {
  let st = 0;
  const cakajo = new Map<number, { da: (v: Zapis) => void; ne: (e: Error) => void }>();
  const sled = sledKlicev();
  let seja = "";
  let zavrnjeno = false;
  let konec = false;
  let besedilo = "";

  const zahteva = (method: string, params: Zapis): Promise<Zapis> =>
    new Promise((da, ne) => {
      const id = ++st;
      cakajo.set(id, { da, ne });
      o.poslji({ jsonrpc: "2.0", id, method, params });
    });
  const izpisi = (vse: boolean) => {
    const deli = besedilo.split("\n");
    besedilo = vse ? "" : (deli.pop() ?? "");
    for (const d of deli) if (d.trim()) o.vrstica(d);
    if (besedilo.length > 2000) {
      o.vrstica(besedilo);
      besedilo = "";
    }
  };
  /** Brez izbire OpenCode sam vzame svoj brezplacni model (izmerjeno: opencode/big-pickle), koda projekta bi sla ponudniku, ki ga lastnik ni izbral. */
  const izberiModel = async (n: Zapis): Promise<string | null> => {
    if (o.model === undefined) return null;
    if (o.model === "") return "modela v nastavitvah OpenCode (opencode.jsonc) ni mogoce prebrati";
    const zdaj = (v: Zapis) => (Array.isArray(v.configOptions) ? niz(v.configOptions.map(zapis).find((c) => c?.id === "model")?.currentValue) : "");
    let model = zdaj(n);
    if (o.model !== null && model !== o.model) {
      model = zdaj(await zahteva("session/set_config_option", { sessionId: seja, configId: "model", value: o.model }));
      if (model !== o.model) return `agent ne uporablja izbranega modela ${o.model}`;
    }
    if (o.model === null && (!model || model.startsWith("opencode/"))) return "v OpenCode ni izbran model: v nastavitve opencode.jsonc dodaj polje model";
    o.vrstica(`Model: ${model}`);
    return null;
  };
  const prekrsi = (razlog: string) => {
    if (konec) return;
    konec = true;
    for (const c of cakajo.values()) c.ne(new Error(razlog));
    cakajo.clear();
    o.krsitev(razlog);
  };

  async function dovoljenje(id: unknown, params: Zapis | null): Promise<void> {
    const klic = zapis(params?.toolCall);
    const dejanje = seja && params?.sessionId === seja ? dejanjeIzVprasanja(klic) : null;
    if (!dejanje) o.vrstica("Lina je zavrnila vprasanje brez vsebine, ki bi jo lahko pokazala.");
    sled.vprasan(niz(klic?.toolCallId));
    const da = dejanje ? await o.vprasaj(dejanje.orodje, dejanje.vnos).catch(() => false) : false;
    const { dovoljeno, izid } = izberiMoznost(params?.options, da === true && !konec);
    if (dovoljeno) sled.dovoli(niz(klic?.toolCallId), klic?.rawInput);
    else zavrnjeno = true;
    if (!konec) o.poslji({ jsonrpc: "2.0", id, result: izid });
  }

  return {
    sprejmi(vrstica) {
      if (konec || !vrstica.trim()) return;
      let m: Zapis | null = null;
      try {
        m = zapis(JSON.parse(vrstica));
      } catch {
        /* ni sporocilo protokola */
      }
      if (!m) return o.vrstica(vrstica);
      if (typeof m.method !== "string") {
        const c = typeof m.id === "number" ? cakajo.get(m.id) : undefined;
        if (!c) return;
        cakajo.delete(m.id as number);
        const n = zapis(m.error);
        // vzrok ponudnika (kvota, prijava) je pogosto samo v data
        const podrobno = niz(n?.data) || niz(zapis(n?.data)?.message) || niz(zapis(n?.data)?.details);
        if (n) c.ne(new Error([niz(n.message), podrobno].filter(Boolean).join(": ").slice(0, 500) || "napaka agenta"));
        else c.da(zapis(m.result) ?? {});
        return;
      }
      const params = zapis(m.params);
      if (m.method === "session/request_permission" && m.id !== undefined) return void dovoljenje(m.id, params);
      if (m.id !== undefined) return o.poslji({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Lina tega klica ne podpira." } });
      if (m.method !== "session/update") return;
      const u = zapis(params?.update);
      const razlog = sled.dogodek(u);
      if (razlog) return prekrsi(razlog);
      if (u?.sessionUpdate === "agent_message_chunk") {
        besedilo += niz(zapis(u.content)?.text);
        izpisi(false);
      } else if (zapis(zapis(u?._meta)?.["opencode/retry"])) {
        o.vrstica("Model agenta ne odgovarja, agent poskusa znova.");
      } else if (u?.sessionUpdate === "tool_call") {
        izpisi(true);
      }
    },
    async teci(cwd, poziv) {
      try {
        const z = await zahteva("initialize", {
          protocolVersion: PROTOKOL_ACP, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "lina", version: "1" },
        });
        if (z.protocolVersion !== PROTOKOL_ACP) return { uspeh: false, razlog: "agent govori drugo razlicico protokola" };
        sled.delovnaMapa(cwd);
        const n = await zahteva("session/new", { cwd, mcpServers: [] });
        sled.zacetniNacin(niz(zapis(n.modes)?.currentModeId));
        seja = niz(n.sessionId);
        if (!seja) return { uspeh: false, razlog: "agent ni odprl seje" };
        const razlogModela = await izberiModel(n);
        if (razlogModela) return { uspeh: false, razlog: razlogModela };
        for (let i = 0; ; i++) {
          zavrnjeno = false;
          const r = await zahteva("session/prompt", { sessionId: seja, prompt: [{ type: "text", text: i ? NADALJUJ_PO_ZAVRNITVI : poziv }] });
          izpisi(true);
          if (r.stopReason === "cancelled" && zavrnjeno && i < NAJVEC_NADALJEVANJ) continue;
          return { uspeh: r.stopReason === "end_turn", razlog: r.stopReason === "end_turn" ? "koncano" : `agent se je ustavil (${niz(r.stopReason) || "brez razloga"})` };
        }
      } catch (e) {
        return { uspeh: false, razlog: e instanceof Error ? e.message : "napaka" };
      } finally {
        konec = true;
      }
    },
    preklici() {
      if (seja && !konec) o.poslji({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: seja } });
      konec = true;
      for (const c of cakajo.values()) c.ne(new Error("ustavljeno"));
      cakajo.clear();
    },
  };
}
