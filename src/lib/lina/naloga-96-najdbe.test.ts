// NALOGA-96: prave, a v nalogi 87 nepopravljene najdbe (POROCILO-87.md). Vsak preizkus pade brez popravka (rdeci tek v porocilu).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, realpath, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import type { Server } from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import { callProvider } from "./providers.ts";
import { lastniZahtevek } from "./lastni-streznik.ts";
import { HRAMBA_KOPIJE_MS, orodjaNaprav, pocistiStareKopije, type IzidLinka, type IzvajalecLinka } from "./naprave-link.server.ts";
import type { KontekstOrodja } from "./orkestrator.ts";
import { AsistentStreznik, NAJDALJSI_ROK_SLIKE_MS, NAJVEC_POVEZAV, NAJVEC_POVEZAV_NA_NASLOV, NAJVEC_ZAHTEV_NA_MINUTO, NAJVEC_ZAHTEV_ODDALJENO_SKUPAJ, POT, POT_SLIKA_KONTROLE } from "./asistent-streznik.server.ts";
import { idIzKljuca, nizSlikeKontrole, nizStanja } from "./kanal-claude.ts";
import net from "node:net";
import { request as httpRequest } from "node:http";
import { pripraviKanal } from "./kanal-claude.server.ts";
import type { Izvajalec } from "./asistent.server.ts";
import { POT_STANJA, izberiRacunalnikZaNalogo, dodajAliPosodobiRacunalnik, posodobiRacunalnike, normirajOdtis, preveriStanjeOddaljenegaRacunalnika, type SeznanjenRacunalnik } from "./racunalniki-mreza.server.ts";
import type { KljucReleja } from "./rele-lina.server.ts";
import { BRSKALNIK_PRIPET, brskalnikiUjemajo, odtisDrevesa, privzeteOdvisnosti } from "./omniroute-namestitev.server.ts";
import { kljucPlatforme } from "./platforma.server.ts";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const praviFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = praviFetch;
});

describe("R4-13: razlicica openline/android", () => {
  it("versionName se ujema z razlicico lupine, versionCode je izracunan iz nje, package-lock ima isto", () => {
    const gradle = readFileSync(path.join(KOREN, "openline/android/app/build.gradle.kts"), "utf8");
    const lupina = JSON.parse(readFileSync(path.join(KOREN, "lupina/package.json"), "utf8")) as { version: string };
    assert.equal(gradle.match(/versionName = "([^"]+)"/)?.[1], lupina.version);
    assert.match(lupina.version, /^\d+\.\d+\.\d+$/);
    const vc = Number(gradle.match(/versionCode = (\d+)/)?.[1]);
    const [major, minor, patch] = lupina.version.split(".").map(Number);
    assert.equal(vc, major! * 10000 + minor! * 100 + patch!, "pozabljen dvig versionCode: Android namestitve ne loci kot novejse");
    const zaklep = JSON.parse(readFileSync(path.join(KOREN, "lupina/package-lock.json"), "utf8")) as { version: string; packages: Record<string, { version?: string }> };
    assert.deepEqual([zaklep.version, zaklep.packages[""]?.version], [lupina.version, lupina.version]);
  });
});

describe("R3-16a: omniroute.ts se preverja s tsc", () => {
  it("brez @ts-nocheck in brez any", () => {
    const izvor = readFileSync(path.join(KOREN, "src/lib/lina/omniroute.ts"), "utf8");
    assert.doesNotMatch(izvor, /@ts-nocheck/);
    assert.doesNotMatch(izvor, /\bany\b/);
  });

  it("nobena datoteka v src nima vklopljenega @ts-nocheck (izjema: ustvarjeni routeTree.gen.ts)", () => {
    // sidro na zacetek vrstice: preizkusi oznako omenjajo tudi v besedilu
    const krsitve = readdirSync(path.join(KOREN, "src"), { recursive: true, encoding: "utf8" })
      .filter((p) => /\.[cm]?tsx?$/.test(p) && p !== "routeTree.gen.ts")
      .filter((p) => /^\s*\/\/\/?\s*@ts-nocheck/m.test(readFileSync(path.join(KOREN, "src", p), "utf8")));
    assert.deepEqual(krsitve, []);
  });
});

describe("R3-16b: vhod lastnega streznika in prehoda ni tiho odrezan na 4000", () => {
  const dolgo = "a".repeat(9000);

  it("lastniZahtevek uposteva najvecVhoda; brez nje ostane 4000", () => {
    const vsebina = (r: { init: RequestInit }) => (JSON.parse(String(r.init.body)) as { messages: Array<{ role: string; content: string }> }).messages.at(-1)!.content;
    assert.equal(vsebina(lastniZahtevek({ naslov: "http://127.0.0.1:11434/v1", model: "m", key: "", text: dolgo, najvecVhoda: 9000 })).length, 9000);
    assert.equal(vsebina(lastniZahtevek({ naslov: "http://127.0.0.1:11434/v1", model: "m", key: "", text: dolgo })).length, 4000);
  });

  it("slepi pregled #6: najvecVhoda NaN ne izprazni vhoda (privzeto 4000)", async () => {
    const telesa: Array<Record<string, unknown>> = [];
    globalThis.fetch = zajemi(telesa);
    // neposredna pot (prej slice(0, NaN) = prazen vhod) in lasten streznik
    const brezPrehoda = { vklop: false, naslov: "", klici: false, kljuc: "" };
    assert.equal((await callProvider({ provider: "openai", model: "gpt-6-luna", key: "sk-1", vsebinaKlica: false, text: dolgo, najvecVhoda: Number.NaN, prehod: brezPrehoda })).ok, true);
    assert.equal((await callProvider({ provider: "custom", model: "lokalni", key: "", naslov: "http://127.0.0.1:11434/v1", vsebinaKlica: false, text: dolgo, najvecVhoda: Number.NaN })).ok, true);
    assert.equal(telesa.length, 2);
    assert.equal(zadnja(telesa[0]!).length, 4000);
    assert.equal(zadnja(telesa[1]!).length, 4000);
  });

  function zajemi(telesa: Array<Record<string, unknown>>): typeof fetch {
    return (async (_u: string | URL | Request, init?: RequestInit) => {
      telesa.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  }
  const zadnja = (t: Record<string, unknown>) => (t.messages as Array<{ content: string }>).at(-1)!.content;

  it("callProvider custom z najvecVhoda 9000 poslje vseh 9000 znakov (kontrola: brez meje 4000)", async () => {
    const telesa: Array<Record<string, unknown>> = [];
    globalThis.fetch = zajemi(telesa);
    const r = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov: "http://127.0.0.1:11434/v1", vsebinaKlica: false, text: dolgo, najvecVhoda: 9000 });
    assert.equal(r.ok, true);
    const r2 = await callProvider({ provider: "custom", model: "lokalni", key: "", naslov: "http://127.0.0.1:11434/v1", vsebinaKlica: false, text: dolgo });
    assert.equal(r2.ok, true);
    assert.equal(telesa.length, 2, "oba klica sta sla skozi lazni fetch");
    assert.equal(zadnja(telesa[0]!).length, 9000);
    assert.equal(zadnja(telesa[1]!).length, 4000);
  });

  it("klic prek prehoda OmniRoute uposteva najvecVhoda", async () => {
    const telesa: Array<Record<string, unknown>> = [];
    globalThis.fetch = zajemi(telesa);
    const r = await callProvider({
      provider: "openai", model: "gpt-6-luna", key: "sk-1", vsebinaKlica: false, text: dolgo, najvecVhoda: 9000,
      prehod: { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "k-prehoda" },
    });
    assert.equal(r.ok, true);
    assert.equal(telesa.length, 1, "en klic, prek prehoda");
    assert.equal(zadnja(telesa[0]!).length, 9000);
  });
});

describe("R1-12b: zasebne kopije posiljanja (posiljanje/p-*)", () => {
  const NALOGA = "o-0123456789abcdef";
  const NAPRAVE = { ok: true, devices: [{ id: "tel-2", name: "Testni telefon", platform: "phone", kind: "screen", capabilities: ["text", "file"], this: false }] };
  const k: KontekstOrodja = { nalogaId: NALOGA, signal: new AbortController().signal, potrjeno: true };

  async function pripravi(send: IzidLinka) {
    const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n96-")));
    const dovoljena = path.join(baza, "dovoljena");
    const posiljanje = path.join(baza, "posiljanje");
    await mkdir(dovoljena);
    await writeFile(path.join(dovoljena, "zapis.txt"), "navadno besedilo\n");
    const klici: string[][] = [];
    const izvedi: IzvajalecLinka = async (_p, args) => {
      klici.push(args);
      if (args[0] === "devices") return { koda: 0, stdout: JSON.stringify(NAPRAVE), potekel: false, ni: false };
      if (args[0] === "send") return send;
      throw new Error(`nepricakovan podukaz ${args[0]}`);
    };
    const dovoljenaPot = async (_r: string, p: unknown) => (typeof p === "string" && p.startsWith(dovoljena + path.sep) ? { pot: await realpath(p) } : { napaka: "ni" });
    const o = new Map(orodjaNaprav("/nikjer", dovoljenaPot, { najdi: () => "/lazni/safeerctl", izvedi, jeNalogaLastnika: async (id) => id === NALOGA, jezik: async () => "sl", mapaPosiljanja: () => posiljanje }).map((x) => [x.definicija.ime, x]));
    await o.get("naprave_seznam")!.izvedi({ namen: "seznam" }, { ...k, potrjeno: false });
    const poslji = () => o.get("naprava_poslji_datoteko")!.izvedi({ naprava: "tel-2", ime_naprave: "Testni telefon", pot: path.join(dovoljena, "zapis.txt") }, k) as Promise<{ ok: boolean; napaka?: string }>;
    const kopija = () => klici.filter((a) => a[0] === "send").at(-1)?.[5];
    return { baza, posiljanje, poslji, kopija };
  }

  it("dokoncna zavrnitev Controla (berljiv odgovor z napako): kopija se odstrani takoj", async () => {
    const p = await pripravi({ koda: 1, stdout: JSON.stringify({ ok: false, code: "ni_naprave" }), potekel: false, ni: false });
    assert.equal((await p.poslji()).ok, false);
    const kopija = p.kopija();
    assert.ok(kopija?.startsWith(p.posiljanje + path.sep), String(kopija));
    assert.equal(existsSync(kopija!), false, "kopija po dokoncni napaki ostala");
    assert.equal(existsSync(path.dirname(kopija!)), false);
  });

  it("kontrola: rok in neberljiv odgovor (Control jo morda se ima v vrsti) kopijo pustita", async () => {
    for (const send of [{ koda: null, stdout: "", potekel: true, ni: false }, { koda: 1, stdout: "Segmentation fault", potekel: false, ni: false },
      // slepi pregled #3: berljiv JSON z neznano kodo (npr. vmesna vrstica, nato sesutje) ni dokoncna zavrnitev
      { koda: 1, stdout: JSON.stringify({ ok: false, code: "neznana_koda" }), potekel: false, ni: false }]) {
      const p = await pripravi(send);
      assert.equal((await p.poslji()).ok, false);
      assert.equal(existsSync(p.kopija()!), true, JSON.stringify(send));
    }
  });

  it("pocistiStareKopije odstrani samo lastne mape p-XXXXXX, starejse od 25 h; povezave, datoteke in tuja imena ostanejo", async () => {
    assert.equal(HRAMBA_KOPIJE_MS, 25 * 3600_000);
    const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n96-c-")));
    const zdaj = Date.now();
    const staro = new Date(zdaj - 26 * 3600_000);
    const mlado = new Date(zdaj - 24 * 3600_000);
    const tarca = path.join(baza, "tarca");
    await mkdir(tarca);
    await writeFile(path.join(tarca, "lastnikova.txt"), "x");
    for (const [ime, cas] of [["p-Ab12Cd", staro], ["p-Ef34Gh", mlado], ["tuje", staro]] as const) {
      await mkdir(path.join(baza, ime), { mode: 0o700 });
      await writeFile(path.join(baza, ime, "a.txt"), "a");
      await utimes(path.join(baza, ime), cas, cas);
    }
    await writeFile(path.join(baza, "p-Ij56Kl"), "datoteka");
    await utimes(path.join(baza, "p-Ij56Kl"), staro, staro);
    await symlink(tarca, path.join(baza, "p-Mn78Op"));
    await utimes(tarca, staro, staro);
    assert.deepEqual(await pocistiStareKopije(baza, zdaj), ["p-Ab12Cd"]);
    for (const ostane of ["p-Ef34Gh", "tuje", "p-Ij56Kl", "p-Mn78Op", "tarca/lastnikova.txt"]) assert.equal(existsSync(path.join(baza, ostane)), true, ostane);
    assert.equal(existsSync(path.join(baza, "p-Ab12Cd")), false);
  });

  it("slepi pregled #2: v mapi z dovoljenji skupine ali drugih pocistiStareKopije ne brise nicesar", async (t) => {
    if (process.platform === "win32") return t.skip("dovoljenja POSIX");
    const baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-n96-d-")));
    await mkdir(path.join(baza, "p-Ab12Cd"));
    const staro = new Date(Date.now() - 26 * 3600_000);
    await utimes(path.join(baza, "p-Ab12Cd"), staro, staro);
    await chmod(baza, 0o770);
    assert.deepEqual(await pocistiStareKopije(baza), []);
    assert.equal(existsSync(path.join(baza, "p-Ab12Cd")), true);
    await chmod(baza, 0o700);
    await chmod(path.join(baza, "p-Ab12Cd"), 0o707);
    assert.deepEqual(await pocistiStareKopije(baza), []);
    await chmod(path.join(baza, "p-Ab12Cd"), 0o700);
    assert.deepEqual(await pocistiStareKopije(baza), ["p-Ab12Cd"], "kontrola: zasebna mapa se pocisti");
  });

  it("posiljanje samo pocisti stare lastne kopije prejsnjih neznanih izidov", async () => {
    const p = await pripravi({ koda: 0, stdout: JSON.stringify({ ok: true, id: "tel-2" }), potekel: false, ni: false });
    await mkdir(path.join(p.posiljanje, "p-Qr90St"), { recursive: true, mode: 0o700 });
    await chmod(p.posiljanje, 0o700);
    const staro = new Date(Date.now() - 26 * 3600_000);
    await utimes(path.join(p.posiljanje, "p-Qr90St"), staro, staro);
    assert.equal((await p.poslji()).ok, true);
    assert.equal(existsSync(path.join(p.posiljanje, "p-Qr90St")), false);
  });
});

// ------------------------------------------------------------------ strezniki asistentke (R1-11d, R1-3a, R1-13c, R1-9a)

const premor = (ms: number) => new Promise((r) => setTimeout(r, ms));
const IZVAJALEC: Izvajalec = { ime: "lazni", razpolozljiv: async () => true, zacni: async () => {}, odobri: async () => {}, ustavi: async () => {} };
function naprava() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kljuc = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  return { id: idIzKljuca(kljuc), kljuc, zasebni: privateKey };
}
const ANA = naprava();
async function zazeni(o: Partial<ConstructorParameters<typeof AsistentStreznik>[0]> = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n96-as-"));
  await pripraviKanal([{ id: ANA.id, kljuc: ANA.kljuc }], dir);
  const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, ...o });
  const z = await s.zazeni();
  return { s, dir, ...z };
}
/** Surova TLS vticnica (preizkus nadzira hitrost telesa); zapre() vrne cas do zaprtja s strani streznika. */
function vticnica(vrata: number): Promise<{ t: TLSSocket; odgovor: () => string; zaprta: Promise<number> }> {
  return new Promise((ok, ne) => {
    const t0 = Date.now();
    let izpis = "";
    const t = tlsConnect({ host: "127.0.0.1", port: vrata, rejectUnauthorized: false }, () => ok({ t, odgovor: () => izpis, zaprta }));
    const zaprta = new Promise<number>((z) => t.on("close", () => z(Date.now() - t0)));
    t.on("data", (d) => (izpis += String(d)));
    t.on("error", () => undefined);
    t.once("error", ne);
  });
}
function glaveSlike(bajti: Buffer): string {
  const z = createHash("sha256").update(bajti).digest("hex");
  const cas = Date.now();
  const e = randomBytes(16).toString("base64url");
  const podpis = sign("sha256", Buffer.from(nizSlikeKontrole(ANA.id, cas, e, z)), ANA.zasebni).toString("base64");
  return `POST ${POT_SLIKA_KONTROLE} HTTP/1.1\r\nHost: lina\r\nContent-Type: image/jpeg\r\nContent-Length: ${bajti.length}\r\n` +
    `x-lina-posiljatelj: ${ANA.id}\r\nx-lina-cas: ${cas}\r\nx-lina-enkratni: ${e}\r\nx-lina-podpis: ${podpis}\r\nx-lina-zgostitev: ${z}\r\n\r\n`;
}
async function pocasi(t: TLSSocket, bajti: Buffer, kos: number, presledekMs: number): Promise<void> {
  for (let i = 0; i < bajti.length && !t.destroyed; i += kos) {
    t.write(bajti.subarray(i, i + kos));
    await premor(presledekMs);
  }
}

describe("R1-11d: rok sprejema telesa po velikosti fotografije", () => {
  it("najdaljsi rok fotografije je 10 s + 16 MiB pri 32 KiB/s, streznik ga ima kot zgornjo mejo Noda (prej 10 s, rez sele ob 30 s)", async () => {
    assert.equal(NAJDALJSI_ROK_SLIKE_MS, 10_000 + 512_000);
    const a = await zazeni();
    try {
      assert.equal((a.s as unknown as { streznik: Server }).streznik.requestTimeout, 522_000);
    } finally {
      await a.s.ustavi();
    }
  });

  it("JSON telo, ki ne pride, se prekine v svojem roku (kontrola: rok ostane kratek)", async () => {
    const a = await zazeni({ rokZahteve: 400 });
    try {
      const v = await vticnica(a.vrata);
      v.t.write(`POST ${POT}/naloga HTTP/1.1\r\nHost: lina\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"id":`);
      const ms = await Promise.race([v.zaprta, premor(5000).then(() => -1)]);
      assert.ok(ms > 0 && ms < 3000, `zaprto po ${ms} ms`);
    } finally {
      await a.s.ustavi();
    }
  });

  it("slepi pregled #1: zavrnjena zahteva (403 pred omejitvijo) s pocasnim telesom se prekine v roku", async () => {
    const a = await zazeni({ rokZahteve: 400 });
    try {
      const v = await vticnica(a.vrata);
      v.t.write(`POST ${POT}/naloga HTTP/1.1\r\nHost: lina\r\nContent-Type: application/json\r\nContent-Length: 100000\r\nx-lina-prehod: x\r\nx-lina-vir: y\r\n\r\n`);
      const kaplja = setInterval(() => { if (!v.t.destroyed) v.t.write("a"); }, 100);
      const ms = await Promise.race([v.zaprta, premor(4000).then(() => -1)]);
      clearInterval(kaplja);
      assert.match(v.odgovor(), /^HTTP\/1\.1 403/, "kontrola: zahteva je bila zavrnjena");
      assert.ok(ms > 0 && ms < 2500, `zaprto po ${ms} ms`);
    } finally {
      await a.s.ustavi();
    }
  });

  it("drugi slepi krog: dokoncana zahteva ni prekinjena po roku (ista povezava keep-alive dobi drugi odgovor)", async () => {
    const a = await zazeni({ rokZahteve: 300 });
    try {
      const v = await vticnica(a.vrata);
      const zahtevaj = () => v.t.write(`GET ${stanjeUrl()} HTTP/1.1\r\nHost: lina\r\n\r\n`);
      zahtevaj();
      await premor(900);
      assert.equal(v.t.destroyed, false, "povezava po roku zaprta");
      zahtevaj();
      await premor(500);
      assert.equal((v.odgovor().match(/HTTP\/1\.1 200/g) ?? []).length, 2, v.odgovor().slice(0, 300));
      v.t.destroy();
    } finally {
      await a.s.ustavi();
    }
  });

  it("svetovalec: vecje JSON telo (/sinhron) na pocasnem omrezju dobi rok po velikosti (prej trd rez po osnovnem roku)", async () => {
    // rok = 400 ms + 64 KiB / 16 KiB/s = 4,4 s; prenos ~2,1 s; telo ni veljaven podpis, zato streznik odgovori z napako PO branju
    const a = await zazeni({ rokZahteve: 400, pretokSlike: 16 * 1024 });
    try {
      const telo = Buffer.from(JSON.stringify({ x: "a".repeat(64 * 1024 - 10) }));
      const v = await vticnica(a.vrata);
      v.t.write(`POST ${POT}/sinhron HTTP/1.1\r\nHost: lina\r\nContent-Type: application/json\r\nContent-Length: ${telo.length}\r\n\r\n`);
      await pocasi(v.t, telo, 8 * 1024, 260);
      await Promise.race([new Promise((r) => v.t.once("data", r)), premor(3000)]);
      assert.match(v.odgovor(), /^HTTP\/1\.1 [45]\d\d/, `odgovor po branju telesa: ${v.odgovor().slice(0, 80)}`);
    } finally {
      await a.s.ustavi();
    }
  });

  it("podpisana fotografija, pocasnejsa od osnovnega roka, a v roku po velikosti, je sprejeta; prepocasna se prekine", async () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64 * 1024 - 4)]);
    // rok = 400 ms + 64 KiB / 16 KiB/s = 4,4 s; prenos ~2,1 s (8 KiB na 260 ms) - petkrat dlje od osnovnega roka
    const a = await zazeni({ rokZahteve: 400, pretokSlike: 16 * 1024 });
    try {
      const v = await vticnica(a.vrata);
      v.t.write(glaveSlike(jpg));
      await pocasi(v.t, jpg, 8 * 1024, 260);
      await Promise.race([new Promise((r) => v.t.once("data", r)), premor(3000)]);
      assert.match(v.odgovor(), /^HTTP\/1\.1 200/, v.odgovor().slice(0, 200));
      v.t.destroy();
    } finally {
      await a.s.ustavi();
    }
    // rok = 400 ms + 64 KiB / 64 KiB/s = 1,4 s; prenos ~4,2 s
    const b = await zazeni({ rokZahteve: 400, pretokSlike: 64 * 1024 });
    try {
      const v = await vticnica(b.vrata);
      v.t.write(glaveSlike(jpg));
      void pocasi(v.t, jpg, 4 * 1024, 260);
      const ms = await Promise.race([v.zaprta, premor(6000).then(() => -1)]);
      assert.ok(ms > 1000 && ms < 3500, `zaprto po ${ms} ms`);
      assert.doesNotMatch(v.odgovor(), /^HTTP\/1\.1 200/);
    } finally {
      await b.s.ustavi();
    }
  });
});

describe("R1-9a: preverba stanja oddaljenega racunalnika (podpis, pripet odtis)", () => {
  const RAC = naprava();
  const kljuc: KljucReleja = { javni: RAC.kljuc, id: RAC.id, podpisi: (d) => sign("sha256", d, RAC.zasebni).toString("base64") };
  const OBREMENITEV = { ime: "Delovni", jedra: 8, obremenitev5: 1.5, prostMb: 6000 };
  async function oddaljeni(naSeznamu: boolean) {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n96-rac-"));
    await pripraviKanal(naSeznamu ? [{ id: RAC.id, kljuc: RAC.kljuc }] : [{ id: ANA.id, kljuc: ANA.kljuc }], dir);
    const s = new AsistentStreznik({ root: dir, izvajalec: IZVAJALEC, dnevnik: () => {}, obremenitev: () => OBREMENITEV });
    const z = await s.zazeni();
    let zahtev = 0;
    (s as unknown as { streznik: Server }).streznik.on("request", () => zahtev++);
    const r = (o: Partial<SeznanjenRacunalnik> = {}): SeznanjenRacunalnik => ({ id: "n-0123456789abcdef", ime: "Drugi", odtis: z.odtis, naslov: "127.0.0.1", vrata: z.vrata, kljuc: ANA.kljuc, ...o });
    return { s, r, odtis: z.odtis, zahtev: () => zahtev };
  }

  it("pot je prava pot streznika asistentke", () => {
    assert.equal(POT_STANJA, `${POT}/stanje`);
  });

  it("racunalnik na seznamu: dosegljiv z obremenitvijo iz podpisanega odgovora (odtis z dvopicji in velikimi crkami)", async () => {
    const o = await oddaljeni(true);
    try {
      const zDvopicji = o.odtis.toUpperCase().match(/../g)!.join(":");
      assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(o.r({ odtis: zDvopicji }), 5000, { kljuc }), { dosegljiv: true, obremenitev5: 1.5, prostMb: 6000, jedra: 8 });
      assert.equal(o.zahtev(), 1);
    } finally {
      await o.s.ustavi();
    }
  });

  it("racunalnik ni na seznamu: razlog ni-seznanjen (NALOGA-102: prej ni-dovoljenja; ne »nedosegljiv«)", async () => {
    const o = await oddaljeni(false);
    try {
      assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(o.r(), 5000, { kljuc }), { dosegljiv: false, razlog: "ni-seznanjen" });
      assert.equal(o.zahtev(), 1);
    } finally {
      await o.s.ustavi();
    }
  });

  it("napacen odtis: razlog odtis, streznik ne dobi nobene zahteve (podpis ne odide)", async () => {
    const o = await oddaljeni(true);
    try {
      assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(o.r({ odtis: "ab".repeat(32) }), 5000, { kljuc }), { dosegljiv: false, razlog: "odtis" });
      assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(o.r({ odtis: "odtis-tezki" }), 5000, { kljuc }), { dosegljiv: false, razlog: "odtis" });
      await premor(100);
      assert.equal(o.zahtev(), 0);
    } finally {
      await o.s.ustavi();
    }
  });

  it("samo Global Link: razlog rele brez omrezja; zaprta vrata: nedosegljiv", async () => {
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika({ id: "n-1", ime: "x", odtis: "ab".repeat(32), releId: "rele-1234", kljuc: "k" }, 500, { kljuc }), { dosegljiv: false, razlog: "rele" });
    const o = await oddaljeni(true);
    const vrata = o.r().vrata;
    await o.s.ustavi();
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika(o.r({ vrata }), 2000, { kljuc }), { dosegljiv: false, razlog: "nedosegljiv" });
  });

  it("slepi pregled #5: napaka lokalnega kljuca ne vrze (preverba ostalih racunalnikov tece naprej)", async () => {
    const datoteka = path.join(await mkdtemp(path.join(tmpdir(), "lina-n96-k-")), "ni-mapa");
    await writeFile(datoteka, "x");
    assert.deepEqual(await preveriStanjeOddaljenegaRacunalnika({ id: "n-1", ime: "x", odtis: "ab".repeat(32), naslov: "127.0.0.1", vrata: 1, kljuc: "k" }, 500, { dir: datoteka }), { dosegljiv: false, razlog: "nedosegljiv" });
  });

  it("slepi pregled #8: isti odtis z dvopicji in velikimi crkami posodobi obstojeci racunalnik", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n96-dv-"));
    await dodajAliPosodobiRacunalnik({ id: "n-star", ime: "Star", odtis: "AB:".repeat(31) + "AB", naslov: "192.168.1.70" }, dir);
    const sez = await dodajAliPosodobiRacunalnik({ id: "n-abababababababab", ime: "Nov", odtis: "ab".repeat(32), naslov: "192.168.1.70" }, dir);
    assert.equal(sez.length, 1);
    assert.equal(sez[0]!.ime, "Nov");
  });

  it("normirajOdtis sprejme samo SHA-256", () => {
    assert.equal(normirajOdtis("AB:".repeat(31) + "AB"), "ab".repeat(32));
    for (const x of ["", "ab".repeat(31), "zz".repeat(32), 5, null]) assert.equal(normirajOdtis(x), null);
  });

  it("razdelitev dela: dosegljiv racunalnik brez izmerjene obremenitve ni izbran (prej je stel kot 0)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n96-izb-"));
    await dodajAliPosodobiRacunalnik({ id: "n-brez", ime: "Brez meritve", odtis: "ab".repeat(32), naslov: "192.168.1.60", dovoliPredajo: true, kljuc: "k" }, dir);
    // NALOGA-102: izbira bere shranjeno meritev (dosegljiv, a brez obremenitve)
    await posodobiRacunalnike((sez) => sez.map((r) => ({ ...r, zadnjaObremenitev: { dosegljiv: true, preverjenoOb: new Date().toISOString() } })), dir);
    const izbira = await izberiRacunalnikZaNalogo(dir, {
      lokalnaObremenitev: () => ({ ime: "Ta", jedra: 4, obremenitev5: 6, prostMb: 4000 }),
    });
    assert.equal(izbira.cilj, "lokalno");
  });
});

describe("R3-7: brskalnik za brezplacne modele s pripetim odtisom", () => {
  it("pripet odtis velja za playwright iz zaklepa OmniRoute; mape so revizije iz browsers.json playwright-core 1.62.1", () => {
    const zaklep = JSON.parse(readFileSync(path.join(KOREN, "src/lib/lina/omniroute-zaklep.json"), "utf8")) as { packages: Record<string, { version?: string }> };
    assert.equal(zaklep.packages["node_modules/playwright"]?.version, BRSKALNIK_PRIPET.playwright);
    assert.equal(zaklep.packages["node_modules/playwright-core"]?.version, BRSKALNIK_PRIPET.playwright);
    // dogovorjene vrednosti (browsers.json 1.62.1: chromium-headless-shell 1234, ffmpeg 1011), ne izracun iz kode
    assert.equal(BRSKALNIK_PRIPET.playwright, "1.62.1");
    assert.deepEqual(Object.keys(BRSKALNIK_PRIPET.odtisi["linux-x64"]!).sort(), ["chromium_headless_shell-1234", "ffmpeg-1011"]);
    for (const o of Object.values(BRSKALNIK_PRIPET.odtisi["linux-x64"]!)) assert.match(o, /^[0-9a-f]{64}$/);
  });

  it("privzete odvisnosti: odtisi te platforme (linux-x64 in win32-x64 pripeta, druga platforma brez preverbe)", () => {
    const b = privzeteOdvisnosti().brskalnik;
    assert.deepEqual(b?.odtisi ?? null, BRSKALNIK_PRIPET.odtisi[kljucPlatforme()] ?? null);
    assert.equal(BRSKALNIK_PRIPET.odtisi["darwin-arm64"], undefined);
  });

  it("NALOGA-108: win32-x64 ima tri mape (Playwright na Windows namesti tudi winldd) z dogovorjenimi odtisi uradnih arhivov", () => {
    // dogovorjene vrednosti (arhivi cdn.playwright.dev = Google CfT oz. ESRP po bajtih, POROCILO-108.md), ne izracun iz kode
    assert.deepEqual(BRSKALNIK_PRIPET.odtisi["win32-x64"], {
      "chromium_headless_shell-1234": "acc64da683d25cc6df141978fe50b28f853e7a3c705f6a260521609dee445c68",
      "ffmpeg-1011": "9f08a435b956954b83402dd005319f873d7c9675090a25ded3d5be817f5bad03",
      "winldd-1007": "17d9ea7dcd4077bfcb41ec1f136f983b4082ade52b410676b31024c445c560d9",
    });
  });

  it("NALOGA-108: brskalnikiUjemajo - pravi odtisi sprejem; napacen odtis, manjkajoca ali dodatna mapa zavrnitev; pomozni vnosi ne stejejo", async () => {
    const k = await mkdtemp(path.join(tmpdir(), "lina-n108-br-"));
    for (const [m, v] of [["a-1", "ena"], ["b-2", "dva"]]) {
      await mkdir(path.join(k, m));
      await writeFile(path.join(k, m, "x.bin"), v);
    }
    await mkdir(path.join(k, ".links"));
    const odtis = (v: string) => createHash("sha256").update(`"x.bin"\t${createHash("sha256").update(v).digest("hex")}\n`).digest("hex");
    const pravi = { "a-1": odtis("ena"), "b-2": odtis("dva") };
    assert.equal(await brskalnikiUjemajo(k, pravi), true);
    assert.equal(await brskalnikiUjemajo(k, { ...pravi, "b-2": odtis("tri") }), false);
    assert.equal(await brskalnikiUjemajo(k, { ...pravi, "c-3": odtis("ena") }), false);
    assert.equal(await brskalnikiUjemajo(k, { "a-1": pravi["a-1"] }), false);
    assert.equal(await brskalnikiUjemajo(path.join(k, "ni"), pravi), false);
  });

  it("odtisDrevesa: vsebina in imena stejejo, oznake Playwrighta ne; povezava je napaka", async () => {
    const m = await mkdtemp(path.join(tmpdir(), "lina-n96-br-"));
    await mkdir(path.join(m, "chrome"));
    await writeFile(path.join(m, "chrome", "a.txt"), "lazni brskalnik");
    const pricakovan = createHash("sha256").update(`"chrome/a.txt"\t${createHash("sha256").update("lazni brskalnik").digest("hex")}\n`).digest("hex");
    assert.equal(await odtisDrevesa(m), pricakovan);
    await writeFile(path.join(m, "INSTALLATION_COMPLETE"), "");
    await writeFile(path.join(m, "DEPENDENCIES_VALIDATED"), "");
    assert.equal(await odtisDrevesa(m), pricakovan);
    await writeFile(path.join(m, "chrome", "b.so"), "");
    assert.notEqual(await odtisDrevesa(m), pricakovan);
    await symlink("/etc/hostname", path.join(m, "chrome", "c"));
    await assert.rejects(odtisDrevesa(m));
  });

  it("odtisi platforme se ujemajo z namescenim brskalnikom, ce je na tem racunalniku (sicer preskok z razlogom)", async (t) => {
    const koren = process.env.LINA_N96_BRSKALNIK;
    if (!koren || !existsSync(koren)) return t.skip("ni namescenega brskalnika (LINA_N96_BRSKALNIK)");
    // NALOGA-108: LINA_N96_PLATFORMA (npr. win32-x64) preveri razsirjene uradne arhive druge platforme
    const odtisi = BRSKALNIK_PRIPET.odtisi[process.env.LINA_N96_PLATFORMA || kljucPlatforme()]!;
    for (const [mapa, odtis] of Object.entries(odtisi)) assert.equal(await odtisDrevesa(path.join(koren, mapa)), odtis, mapa);
    assert.equal(await brskalnikiUjemajo(koren, odtisi), true);
    const [prva] = Object.keys(odtisi);
    assert.equal(await brskalnikiUjemajo(koren, { ...odtisi, [prva!]: "0".repeat(64) }), false, "napacen odtis = zavrnitev");
  });
});

/** Podpisana poizvedba stanja (kot telefon). */
function stanjeUrl(): string {
  const cas = Date.now();
  const e = randomBytes(16).toString("base64url");
  const podpis = sign("sha256", Buffer.from(nizStanja(ANA.id, cas, e)), ANA.zasebni).toString("base64");
  return `${POT}/stanje?posiljatelj=${ANA.id}&cas=${cas}&enkratni=${e}&podpis=${encodeURIComponent(podpis)}`;
}

/** Kanal releja brez releja: par vticnic na zanki, strezniska stran gre v sprejmiOddaljeno (vir "rele" kot AgentReleja). */
async function kanalReleja(s: AsistentStreznik): Promise<{ get: (pot: string) => Promise<number>; zapri: () => void } | null> {
  const posrednik = net.createServer();
  await new Promise<void>((ok) => posrednik.listen(0, "127.0.0.1", ok));
  const streznik = new Promise<net.Socket>((ok) => posrednik.once("connection", ok));
  const odjemalec = net.connect((posrednik.address() as net.AddressInfo).port, "127.0.0.1");
  const sv = await streznik;
  posrednik.close();
  if (!s.sprejmiOddaljeno(sv, "rele")) { odjemalec.destroy(); return null; }
  const t = tlsConnect({ socket: odjemalec, rejectUnauthorized: false });
  await new Promise<void>((ok, ne) => { t.once("secureConnect", () => ok()); t.once("error", ne); });
  const get = (pot: string) => new Promise<number>((ok) => {
    const r = httpRequest({ createConnection: () => t, method: "GET", path: pot, headers: { connection: "keep-alive" } }, (res) => { res.resume(); res.on("end", () => ok(res.statusCode ?? 0)); });
    r.on("error", () => ok(0));
    r.end();
  });
  return { get, zapri: () => { t.destroy(); odjemalec.destroy(); } };
}

describe("R1-3a: skupni proracun releja", () => {
  it("en kanal ne izcrpa drugega: kanal po 120 zahtevah dobi 429, drug kanal se vedno 200; sele 5 polnih kanalov izcrpa skupni proracun", async () => {
    assert.equal(NAJVEC_ZAHTEV_NA_MINUTO, 120);
    assert.equal(NAJVEC_ZAHTEV_ODDALJENO_SKUPAJ, 600);
    const a = await zazeni({ omogociOddaljeno: true, rele: () => "n-0123456789abcdef" });
    const kanali: Array<NonNullable<Awaited<ReturnType<typeof kanalReleja>>>> = [];
    try {
      const prvi = (await kanalReleja(a.s))!;
      kanali.push(prvi);
      const statusi: number[] = [];
      for (let i = 0; i < 121; i++) statusi.push(await prvi.get(stanjeUrl()));
      assert.deepEqual([statusi.filter((x) => x === 200).length, statusi.at(-1)], [120, 429]);
      const drugi = (await kanalReleja(a.s))!;
      kanali.push(drugi);
      assert.equal(await drugi.get(stanjeUrl()), 200, "drug kanal ima svoj proracun");
      // kontrola meje zasnove: stirje polni kanali skupaj s prvima porabijo 600 -> naslednji kanal dobi 429
      for (let k = 0; k < 3; k++) {
        const c = (await kanalReleja(a.s))!;
        kanali.push(c);
        for (let i = 0; i < 120; i++) await c.get(stanjeUrl());
      }
      for (let i = 0; i < 119; i++) await drugi.get(stanjeUrl());
      const zadnji = (await kanalReleja(a.s))!;
      kanali.push(zadnji);
      assert.equal(await zadnji.get(stanjeUrl()), 429);
    } finally {
      for (const k of kanali) k.zapri();
      await a.s.ustavi();
    }
  });

  it("vticnice releja: 8 kanalov naenkrat (NAJVEC_POVEZAV_NA_NASLOV), deveti zavrnjen; zaprt kanal sprosti mesto", async () => {
    assert.equal(NAJVEC_POVEZAV_NA_NASLOV, 8);
    const a = await zazeni({ omogociOddaljeno: true, rele: () => "n-0123456789abcdef" });
    const kanali: Array<NonNullable<Awaited<ReturnType<typeof kanalReleja>>>> = [];
    try {
      for (let i = 0; i < 8; i++) kanali.push((await kanalReleja(a.s))!);
      assert.equal(kanali.every(Boolean), true);
      assert.equal(await kanalReleja(a.s), null);
      kanali.shift()!.zapri();
      await premor(200);
      const nov = await kanalReleja(a.s);
      assert.ok(nov);
      kanali.push(nov!);
      assert.equal(await nov!.get(stanjeUrl()), 200);
    } finally {
      for (const k of kanali) k.zapri();
      await a.s.ustavi();
    }
  });
});

describe("R1-13c: meja povezav po naslovu in skupna meja", () => {
  it("menjava naslovov ne preseze skupne meje 64 vticnic procesa (T1-S2); naslov ostane pri 8", async () => {
    assert.equal(NAJVEC_POVEZAV, 64);
    const a = await zazeni();
    const vticnice: net.Socket[] = [];
    try {
      // 10 naslovov x 8 = 80 poskusov (kot gost, ki menja naslove IPv6 v /64 - na zanki 127.0.0.x)
      for (let n = 2; n < 12; n++) {
        for (let i = 0; i < 9; i++) {
          const v = net.connect({ host: "127.0.0.1", port: a.vrata, localAddress: `127.0.0.${n}` });
          v.on("error", () => undefined);
          vticnice.push(v);
        }
      }
      await premor(800);
      const odprte = vticnice.filter((v) => !v.destroyed && v.readyState === "open");
      const odprtihS = (await new Promise<number>((ok) => (a.s as unknown as { streznik: Server }).streznik.getConnections((_e, c) => ok(c))));
      assert.ok(odprtihS <= 64, `streznik drzi ${odprtihS}`);
      const naNaslov = new Map<string, number>();
      for (const v of odprte) naNaslov.set(v.localAddress!, (naNaslov.get(v.localAddress!) ?? 0) + 1);
      assert.ok(Math.max(...naNaslov.values()) <= 8, JSON.stringify([...naNaslov]));
      assert.ok(odprtihS >= 56, `skupna meja mora biti dosezena (kontrola poskusa): ${odprtihS}`);
    } finally {
      for (const v of vticnice) v.destroy();
      await a.s.ustavi();
    }
  });
});
