/** Skupno za lov na napake v vmesniku: PRAVI functions.ts in prave strezniske funkcije v zacasni mapi, prave komponente z react-dom.
 *  Zamenjan je samo prenos (createServerFn klice obdelovalec neposredno) in izhod v splet (globalThis.fetch). */
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { klikDogodek, namestiDom, vpisi, izberi, type Element2 } from "./lov-dom.ts";

type Arg = { data?: Record<string, unknown> } | undefined;
type Fn = (a?: Arg) => Promise<unknown>;
export type Prehod = { glave?: Record<string, string>; klici: { ime: string; data: unknown }[]; pred: (ime: string, data: unknown) => Promise<void> | void; po: (ime: string, izid: unknown) => Promise<unknown> | unknown; model: (telo: string, naslov: string) => Promise<string | number> | string | number; splet: (url: string) => Promise<void> | void };
const g = globalThis as unknown as { __prehod?: Prehod };
export const prehod: Prehod = (g.__prehod ??= { klici: [], pred: () => undefined, po: (_i, x) => x, model: () => "NAVADEN ODGOVOR", splet: () => undefined });
export const izpad = () => new TypeError("Failed to fetch");

/** vi.mock("@tanstack/react-start") */
export const zagon = () => ({
  createServerFn: () => {
    let preveri: (d: unknown) => unknown = (d) => d;
    const b = {
      validator(f: typeof preveri) { preveri = f; return b; },
      middleware() { return b; },
      handler(h: (x: { data: unknown }) => unknown) { return async (a?: Arg) => { const data = preveri(a?.data === undefined ? undefined : structuredClone(a.data)); const r = await h({ data }); return r === undefined ? r : structuredClone(r); }; },
    };
    return b;
  },
});
/** vi.mock("@tanstack/react-start/server") */
export const streznik = () => ({
  deleteCookie() { /* nic */ }, getCookie: () => undefined, setCookie() { /* nic */ }, setResponseHeader() { /* nic */ },
  getRequest: () => new Request("http://127.0.0.1:3000/", { headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", ...prehod.glave } }), getRequestIP: () => "127.0.0.1",
});
/** vi.mock("@/lib/lina/functions.ts", async (pravi) => ovij(await pravi())) */
export function ovij(m: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(m).map(([ime, f]) => [ime, async (a?: Arg) => {
    prehod.klici.push({ ime, data: a?.data });
    await prehod.pred(ime, a?.data);
    return prehod.po(ime, await (f as Fn)(a));
  }]));
}

/** Zacasna mapa podatkov in doma, lazno omrezje z enim lastnim streznikom modela. */
export async function okolje() {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-lov-"))), dir = path.join(koren, "d"), dom = path.join(koren, "h");
  await mkdir(dir); for (const m of ["Dokumenti", "Namizje", "Prenosi"]) await mkdir(path.join(dom, m), { recursive: true });
  Object.assign(process.env, { HOME: dom, LINA_DATA: dir });
  const pravi = globalThis.fetch;
  const omrezje: { url: string; telo: string }[] = [];
  globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
    const url = String((u as Request)?.url ?? u), telo = String(init?.body ?? "");
    omrezje.push({ url, telo });
    const prekini = new Promise<never>((_r, z) => { const p = init?.signal; if (p?.aborted) z(p.reason); p?.addEventListener("abort", () => z(p.reason), { once: true }); }); prekini.catch(() => undefined);
    if (!url.startsWith("http://127.0.0.1:3192/")) { await Promise.race([prehod.splet(url), prekini]); throw new TypeError("fetch failed"); }
    const orodje = /"name":"(presoja_narocila|razberi_urnik|vprasanje_o_sporedu)"/.exec(telo)?.[1];
    if (orodje) { const a = orodje === "razberi_urnik" ? { ponavljanje: false } : orodje === "vprasanje_o_sporedu" ? { drugo: true, spored: false } : { zadrzek: true, naroceno: false }; return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: "k", type: "function", function: { name: orodje, arguments: JSON.stringify(a) } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 }); }
    const r = await Promise.race([prehod.model(telo, url), prekini]);
    if (typeof r === "number") return new Response(JSON.stringify({ error: { message: "x" } }), { status: r });
    return new Response(JSON.stringify({ choices: [{ message: { content: r }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 });
  }) as typeof fetch;
  return { koren, dir, dom, omrezje, vrniFetch: () => { globalThis.fetch = pravi; }, zapisi: (ime: string, v: unknown) => writeFile(path.join(dir, ime), typeof v === "string" ? v : JSON.stringify(v)) };
}
/** Lasten streznik modela na 127.0.0.1:3192 kot mozgani pogovora (prava funkcija nastavitev). */
export async function mozgani(dir: string) {
  const { odpriLokalnoSejo } = await import("./auth.server.ts");
  const { shraniLastniStreznik } = await import("./keys.server.ts");
  const token = await odpriLokalnoSejo({ naslov: "127.0.0.1", glave: {} } as never).catch(() => null);
  void token;
  const f = (await import("@/lib/lina/functions.ts")) as unknown as Record<string, Fn>;
  await f.authStatus!();
  return { shraniLastniStreznik, f, dir };
}

export async function izrisi(otrok: () => Promise<unknown>) {
  const { document, okno } = namestiDom();
  const { createRoot } = await import("react-dom/client");
  const { act } = await import("react");
  const vsebnik = document.createElement("div");
  document.body.appendChild(vsebnik);
  const napake: unknown[] = [];
  const koren = createRoot(vsebnik as never, { onUncaughtError: (e: unknown) => napake.push(e) });
  const el = await otrok();
  await act(async () => { koren.render(el as never); });
  const pocakaj = async (ms = 20) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
  await pocakaj();
  const besedilo = () => vsebnik.textContent;
  const dokler = async (pogoj: () => boolean, ms = 8000, kaj = "") => { const k = Date.now() + ms; while (!pogoj()) { if (Date.now() > k) throw new Error(`Cas je potekel ${kaj}. Okno: ${vsebnik.textContent.slice(0, 1500)}`); await pocakaj(15); } };
  const gumbi = () => (document.documentElement.querySelectorAll("button,[role=\"button\"],summary,a") as Element2[]);
  const napis = (x: Element2) => (x.getAttribute("aria-label") ?? x.textContent).trim();
  const najdi = (ime: string | RegExp) => gumbi().filter((x) => { const k = [x.textContent.trim(), x.getAttribute("aria-label") ?? "", x.getAttribute("title") ?? ""]; return k.some((y) => (typeof ime === "string" ? y === ime : ime.test(y))); });
  const gumb = (ime: string | RegExp, i = 0) => { const n = najdi(ime); if (!n[i]) throw new Error(`Ni gumba ${String(ime)}; gumbi: ${gumbi().map(napis).join(" | ").slice(0, 1500)}`); return n[i]!; };
  const klik = async (e: Element2) => { let r = false; await act(async () => { r = klikDogodek(e); await new Promise((x) => setTimeout(x, 5)); }); return r; };
  /** dva klika v razmaku 60 ms (navaden dvojni klik) */
  const dvojni = async (e: () => Element2 | undefined) => { await act(async () => { klikDogodek(e()!); }); await pocakaj(60); const d = e(); if (d) await act(async () => { klikDogodek(d); }); await pocakaj(); return Boolean(d); };
  return { document, okno, vsebnik, act, pocakaj, dokler, gumb, gumbi, najdi, napis, klik, dvojni, besedilo, napake,
    vpisi: async (e: Element2, b: string) => { await act(async () => { vpisi(e, b); }); }, izberi: async (e: Element2, v: string) => { await act(async () => { izberi(e, v); }); await pocakaj(); },
    odmontiraj: async () => { await act(async () => { koren.unmount(); }); }, izrisi: async (e: unknown) => { await act(async () => { koren.render(e as never); }); await pocakaj(); } };
}

/** vi.mock("@tanstack/react-router") */
export const usmerjevalnik = () => ({ useRouter: () => (globalThis as unknown as { __router: unknown }).__router });

/** Cela Lina: Lina2Okvir z istim nalagalnikom podatkov kot src/routes/index.tsx. */
export async function celaLina(F: Record<string, (a?: unknown) => Promise<any>>, hash = "") {
  const { createElement } = await import("react");
  const nalozi = async () => {
    const auth = await F.authStatus!();
    const [line, calls, brain, storage, pravila, vrzeli] = await Promise.all([F.readLine!(), F.listCalls!(), F.readBrainFn!(), F.readStorageFn!(), F.readPravilaFn!(), F.listVrzeliFn!()]);
    return { line, calls, brain, storage, pravila, vrzeli, llm: auth.llm, brezGesla: auth.brezGesla };
  };
  let Okvir: unknown;
  let ponovno: () => Promise<void> = async () => undefined;
  (globalThis as Record<string, unknown>).__router = { invalidate: () => ponovno() };
  const o = await izrisi(async () => {
    if (hash) (globalThis as unknown as { location: { hash: string } }).location.hash = hash;
    Okvir = ((await import("@/components/lina2/okvir.tsx")) as Record<string, unknown>).Lina2Okvir;
    return createElement(Okvir as never, await nalozi() as never);
  });
  ponovno = async () => { const p = await nalozi(); await o.izrisi(createElement(Okvir as never, p as never)); };
  const meni = async (ime: string | RegExp) => { await o.klik(o.document.documentElement.querySelectorAll(".lina2-nav-gumb").find((x) => (typeof ime === "string" ? x.textContent.trim().startsWith(ime) : ime.test(x.textContent)))!); await o.pocakaj(50); };
  return { ...o, meni, ponovno: () => ponovno() };
}

type Strezniske = Record<string, (a?: unknown) => Promise<any>>;
let konec: (() => Promise<void> | void)[] = [];
/** afterEach */
export async function pospravi() { for (const k of konec.reverse()) await k(); konec = []; prehod.pred = () => undefined; prehod.po = (_i, x) => x; prehod.model = () => "NAVADEN ODGOVOR"; prehod.splet = () => undefined; prehod.klici.length = 0; }
/** Cela Lina v zacasni mapi; `priprava` zapise podatke pred prvim izrisom. */
export async function lina(m: { hash?: string; mozgani?: boolean; priprava?: (s: Awaited<ReturnType<typeof okolje>>, F: Strezniske) => Promise<unknown> } = {}) {
  const { readFile } = await import("node:fs/promises");
  const s = await okolje(); konec.push(s.vrniFetch);
  const F = (await import("@/lib/lina/functions.ts")) as unknown as Strezniske;
  await F.authStatus!();
  if (m.mozgani !== false) await F.potrdiNapravoVOmrezjuFn!({ data: { naslov: "http://127.0.0.1:3192/v1", model: "auto" } });
  await m.priprava?.(s, F);
  // stanje modulov prejsnjega preizkusa (izloceni ponudniki, sporocilo v vrsti, osnutek) ne sme pomagati ali motiti
  (await import("./preklop-ponudnikov.ts")).pocistiIzlocitve();
  (await import("@/components/lina2/vrsta-sporocila.ts")).shraniVrsto(null);
  (await import("@/components/lina2/spomin.ts")).zapomniSi({ osnutek: "", stran: null }); // brez tega se na pocasnem stroju odpre stran prejsnjega preizkusa
  const o = await celaLina(F, m.hash ?? "");
  konec.push(o.odmontiraj);
  await o.pocakaj(400);
  const beri = async <T>(ime: string, prazno: T) => JSON.parse(await readFile(path.join(s.dir, ime), "utf8").catch(() => JSON.stringify(prazno))) as T;
  const zapis = async () => (await beri<{ vloga: string; besedilo: string }[]>(["asistent", "json"].join("."), [])).map((x) => `${x.vloga}: ${x.besedilo}`);
  const klici = (re: RegExp) => prehod.klici.map((k) => k.ime).filter((x) => re.test(x));
  return { s, F, o, beri, zapis, klici };
}
