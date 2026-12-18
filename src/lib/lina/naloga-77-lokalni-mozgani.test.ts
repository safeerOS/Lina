/**
 * NALOGA-77 tocke 1-6: ocena racunalnika, pripeti viri, argumenti streznika, namestitev z laznim prenosom in laznim strezikom,
 * zagon na zahtevo, odstranitev samo Linine namestitve, meritev in moc iz meritve. Nikjer pravega omrezja ali procesa.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ChildProcess } from "node:child_process";
import { setupOwner } from "./auth.server.ts";
import { oceniModel } from "./izbira-mozganov.ts";
import { pogovorBrain, shraniLastniStreznik } from "./keys.server.ts";
import {
  argumentiStreznika,
  izvajalnikZa,
  jeDovoljenGostiteljPrenosa,
  MODELI,
  nacinKlica,
  oceniRacunalnik,
  predlogLokalnihZaZasebno,
  urlModela,
  type Dejstva,
  type ModelLokalni,
} from "./lokalni-mozgani.ts";
import {
  gpuIzSysfs,
  korenLokalnih,
  mocIzMeritve,
  namestiLokalne,
  odstraniLokalne,
  pocakajNamestitevLokalnih,
  prenesiPreverjeno,
  razberiNvidiaSmi,
  stanjeLokalnih,
  ustaviLokalne,
  zagotoviLokalne,
  obnoviPrekinjenoZamenjavo,
  zamenjajMapo,
  type Odvisnosti,
} from "./lokalni-mozgani.server.ts";
import { lastniOdgovor } from "./lastni-streznik.ts";
import { jeMojaNaprava, potrdiMojoNapravo, pozabiPotrjenoNapravo } from "./moje-naprave.server.ts";
import { callProvider } from "./providers.ts";

const GB = 1024 ** 3;
/** Lastnikov prenosnik (lscpu, lspci, free 29. 11. 2026): i5-1135G7, Intel Iris Xe (vgrajena), 19 GB RAM, ~11 GB prostih. */
const PRENOSNIK: Dejstva = { ram: 19 * GB, ramProst: 11 * GB, disk: 444 * GB, jedra: 8, cpu: "11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz", gpu: [{ vrsta: "intel", ime: "INTEL", vram: 0 }] };

describe("NALOGA-77 (1): ocena racunalnika", () => {
  it("lastnikov prenosnik (vgrajena grafika) je posteno prešibak, z razlogom in priporocilom oblaka", () => {
    const o = oceniRacunalnik(PRENOSNIK);
    assert.equal(o.zmore, false);
    if (!o.zmore) {
      assert.equal(o.razlog, "presibak");
      assert.match(o.besedilo, /prešibak/);
      assert.match(o.besedilo, /oblak/);
    }
  });

  it("namenska grafika 12 GB zmore 14B, 8 GB zmore 8B (hitrost oznacena kot ocena)", () => {
    const z12 = oceniRacunalnik({ ...PRENOSNIK, gpu: [{ vrsta: "nvidia", ime: "RTX 3060", vram: 12 * GB }] });
    assert.equal(z12.zmore && z12.model.id, "qwen3-14b");
    assert.equal(z12.zmore && z12.pospesevanje, "vulkan");
    const z8 = oceniRacunalnik({ ...PRENOSNIK, gpu: [{ vrsta: "amd", ime: "RX 6600", vram: 8 * GB }] });
    assert.equal(z8.zmore && z8.model.id, "qwen3-8b");
    assert.match(z8.zmore ? z8.besedilo : "", /zmore model Qwen3 8B.*ocenjena hitrost/);
  });

  it("premalo diska in nepodprt sistem: posten razlog", () => {
    const d = oceniRacunalnik({ ...PRENOSNIK, disk: 1 * GB, gpu: [{ vrsta: "nvidia", ime: "RTX", vram: 12 * GB }] });
    assert.equal(!d.zmore && d.razlog, "disk");
    const p = oceniRacunalnik({ ...PRENOSNIK, gpu: [{ vrsta: "nvidia", ime: "RTX", vram: 12 * GB }] }, false);
    assert.equal(!p.zmore && p.razlog, "platforma");
  });

  it("razclenitev nvidia-smi in sysfs: AMD APU z majhnim odrezkom je vgrajen", () => {
    assert.deepEqual(razberiNvidiaSmi("NVIDIA GeForce RTX 3060, 12288\n"), [{ vrsta: "nvidia", ime: "NVIDIA GeForce RTX 3060", vram: 12288 * 1024 ** 2 }]);
    assert.deepEqual(gpuIzSysfs([{ vendor: "0x1002\n", vram: 512 * 1024 ** 2 }, { vendor: "0x8086", vram: null }]).map((g) => [g.vrsta, g.vram]), [["amd", 0], ["intel", 0]]);
  });
});

describe("NALOGA-77 (2, 6): viri in streznik", () => {
  it("izvajalnik: Linux nikoli zip/.exe, Windows zip, macOS ni ponujen; vse vsote 64 hex", () => {
    const l = izvajalnikZa("linux-x64", "cpu");
    assert.match(l?.url ?? "", /^https:\/\/github\.com\/ggml-org\/llama\.cpp\/releases\/download\/b12843\/llama-b12843-bin-ubuntu-x64\.tar\.gz$/);
    assert.equal(izvajalnikZa("win32-x64", "vulkan")?.arhiv, "zip");
    assert.equal(izvajalnikZa("darwin-arm64", "cpu"), null);
    for (const k of ["linux-x64", "win32-x64"]) for (const p of ["cpu", "vulkan"] as const) assert.match(izvajalnikZa(k, p)!.sha256, /^[a-f0-9]{64}$/);
    for (const m of MODELI) {
      assert.match(m.sha256, /^[a-f0-9]{64}$/);
      assert.match(urlModela(m), /^https:\/\/huggingface\.co\/Qwen\/Qwen3-[0-9.]+B-GGUF\/resolve\/[a-f0-9]{40}\//);
    }
  });

  it("dovoljeni gostitelji prenosa: uradni in njihovi CDN, nic drugega", () => {
    for (const u of ["https://github.com/x", "https://release-assets.githubusercontent.com/x", "https://huggingface.co/x", "https://us.aws.cdn.hf.co/x", "https://cas-bridge.xethub.hf.co/x"]) assert.equal(jeDovoljenGostiteljPrenosa(u), true, u);
    for (const u of ["http://github.com/x", "https://evil.com/x", "https://hf.co.evil.com/x", "https://evilhf.co/x", "https://github.com:8443/x", "https://u:p@github.com/x", "nic"]) assert.equal(jeDovoljenGostiteljPrenosa(u), false, u);
  });

  it("lastniOdgovor: razmislek z le zakljucnim </think> (llama-server + Qwen3) ni odgovor", () => {
    assert.deepEqual(lastniOdgovor('{"choices":[{"message":{"content":"Razmislim ... Ljubljana.\\n</think>\\n\\nLjubljana"},"finish_reason":"stop"}]}'), { ok: true, text: "Ljubljana" });
  });

  it("argumenti streznika: samo 127.0.0.1, brez spletnega vmesnika in /slots, kljuc iz datoteke, brez omrezja", () => {
    const a = argumentiStreznika({ model: "/m.gguf", vrata: 18480, datotekaKljuca: "/k", niti: 7, gpu: false });
    assert.equal(a[a.indexOf("--host") + 1], "127.0.0.1");
    for (const z of ["--no-webui", "--no-slots", "--offline", "--api-key-file"]) assert.ok(a.includes(z), z);
    assert.equal(a[a.indexOf("--chat-template-kwargs") + 1], '{"enable_thinking":false}');
    assert.ok(!a.includes("0.0.0.0"));
    assert.ok(!a.some((x) => x === "--api-key"), "kljuc ni v ukazni vrstici");
    assert.throws(() => argumentiStreznika({ model: "/m", vrata: 80, datotekaKljuca: "/k", niti: 1, gpu: false }));
  });

  it("nacin klica (8): hiter odziv = zivo, pocasen = posteno pove in ponudi povzetek ali oblak", () => {
    assert.equal(nacinKlica(900).zivo, true);
    const p = nacinKlica(4200);
    assert.equal(p.zivo, false);
    assert.match(p.besedilo, /povzetek/);
    assert.match(p.besedilo, /oblak/);
    assert.equal(nacinKlica(null).zivo, false);
  });

  it("predlog lokalnih za zasebne podatke (4): samo ko je obdelal oblak in so lokalni namesceni", () => {
    assert.equal(predlogLokalnihZaZasebno("custom", true, "sl"), null);
    assert.equal(predlogLokalnihZaZasebno("gemini", false, "sl"), null);
    assert.match(predlogLokalnihZaZasebno("gemini", true, "sl") ?? "", /lokalne možgane/);
  });

  it("moc iz meritve (4), ne iz imena", () => {
    assert.equal(mocIzMeritve([{ stopnja: "preprosto", uspeh: true }, { stopnja: "srednje", uspeh: false }]), 1);
    assert.equal(mocIzMeritve([{ stopnja: "preprosto", uspeh: true }, { stopnja: "srednje", uspeh: true }, { stopnja: "zahtevno", uspeh: false }]), 2);
    assert.equal(oceniModel("custom", "lina-lokalni").cena, 0);
  });
});

// ---- Namestitev z laznim prenosom ------------------------------------------------------------------------------------------

const VSEBINA_IZV = Buffer.from("lazen arhiv izvajalnika");
const VSEBINA_MODELA = Buffer.from("lazen model gguf ".repeat(100));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const IZV = { datoteka: "llama-lazen.tar.gz", sha256: sha(VSEBINA_IZV), velikost: VSEBINA_IZV.length, url: "https://github.com/ggml-org/llama.cpp/releases/download/b1/llama-lazen.tar.gz", arhiv: "tar.gz" as const, pospesevanje: "cpu" as const };
const MODEL: ModelLokalni = { id: "lazen", ime: "Lazen 0.1B", parametri: 0.1, repo: "Qwen/Lazen-GGUF", revizija: "a".repeat(40), datoteka: "lazen.gguf", sha256: sha(VSEBINA_MODELA), velikost: VSEBINA_MODELA.length, preizkusni: true };

type Lazno = { zagoni: string[][]; ubiti: number; zahteve: string[]; pokvarjenZagon?: boolean };

function lazneOdvisnosti(l: Lazno, prekrsek: Partial<{ shaModela: string; preusmeriNa: string }> = {}): Odvisnosti {
  return {
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      l.zahteve.push(u);
      if (u === IZV.url) return new Response(null, { status: 302, headers: { location: prekrsek.preusmeriNa ?? "https://release-assets.githubusercontent.com/x" } });
      if (u.startsWith("https://release-assets.githubusercontent.com/")) return new Response(VSEBINA_IZV);
      if (u.startsWith("https://huggingface.co/")) return new Response(null, { status: 302, headers: { location: "https://us.aws.cdn.hf.co/m" } });
      if (u === "https://us.aws.cdn.hf.co/m") return new Response(VSEBINA_MODELA);
      if (u.endsWith("/health")) return new Response('{"status":"ok"}');
      if (u.endsWith("/v1/models")) {
        const k = (init?.headers as Record<string, string> | undefined)?.authorization ?? "";
        return new Response("{}", { status: /^Bearer .{20,}/.test(k) ? 200 : 401 });
      }
      if (u.endsWith("/chat/completions")) {
        const telo = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ content?: string }> };
        assert.match(String((init?.headers as Record<string, string>)?.authorization), /^Bearer .{20,}/);
        void telo;
        return new Response(JSON.stringify({ choices: [{ message: { content: "Da." }, finish_reason: "stop" }], timings: { predicted_per_second: 12 } }));
      }
      return new Response("ni", { status: 404 });
    }) as typeof fetch,
    zazeni: (_ukaz, args) => {
      l.zagoni.push(args);
      const o = new EventEmitter() as unknown as ChildProcess & { exitCode: number | null };
      (o as { exitCode: number | null }).exitCode = l.pokvarjenZagon ? 1 : null;
      (o as { signalCode: string | null }).signalCode = null;
      (o as unknown as { kill: (s?: string) => boolean }).kill = () => {
        l.ubiti++;
        (o as { exitCode: number | null }).exitCode = 0;
        (o as unknown as EventEmitter).emit("exit", 0);
        return true;
      };
      return o;
    },
    razpakiraj: async (_ukaz, args) => {
      const cilj = args[args.indexOf("-C") + 1];
      mkdirSync(path.join(cilj, "llama-b1"), { recursive: true });
      writeFileSync(path.join(cilj, "llama-b1", "llama-server"), "#!/bin/sh\n", { mode: 0o700 });
      return true;
    },
    dejstva: async () => PRENOSNIK,
    platforma: "linux",
    arh: "x64",
    vrata: 18499,
    rokZagonaMs: 3000,
    izvajalnik: () => IZV,
    modeli: [{ ...MODEL, ...(prekrsek.shaModela ? { sha256: prekrsek.shaModela } : {}) }],
  };
}

const staroOkolje = process.env.LINA_DATA;
const praviFetch = globalThis.fetch;
let dir = "";
let token = "";

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "lina-n77-lok-"));
  process.env.LINA_DATA = dir;
  token = await setupOwner("geslo-test-1234", dir);
});

afterEach(async () => {
  await ustaviLokalne();
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
  rmSync(dir, { recursive: true, force: true });
});

describe("NALOGA-77 (2, 3, 5): namestitev, zagon na zahtevo, odstranitev", () => {
  it("brez potrditve ali lastnika ne prenese nicesar", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    await assert.rejects(namestiLokalne({}, token, dir, lazneOdvisnosti(l)), /potrditve/);
    await assert.rejects(namestiLokalne({ soglasje: true }, null, dir, lazneOdvisnosti(l)));
    assert.equal(l.zahteve.length, 0);
  });

  it("prenesiPreverjeno: preusmeritev na tuj gostitelj in napacna vsota se zavrneta, datoteka ne ostane", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const cilj = path.join(dir, "a.bin");
    await assert.rejects(prenesiPreverjeno(lazneOdvisnosti(l, { preusmeriNa: "https://evil.example/x" }), IZV.url, cilj, IZV), /nedovoljen/);
    await assert.rejects(prenesiPreverjeno(lazneOdvisnosti(l), IZV.url, cilj, { ...IZV, sha256: "0".repeat(64) }), /SHA-256/);
    assert.equal(existsSync(cilj), false);
    await prenesiPreverjeno(lazneOdvisnosti(l), IZV.url, cilj, IZV);
    assert.deepEqual(readFileSync(cilj), VSEBINA_IZV);
  });

  it("od zacetka do konca: namesti, izmeri, nastavi kot asistentko (naprava lina), zazene ob klicu, odstrani samo svoje", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const odv = lazneOdvisnosti(l);
    globalThis.fetch = odv.fetch;
    await namestiLokalne({ soglasje: true, model: "lazen" }, token, dir, odv);
    await pocakajNamestitevLokalnih();
    const st = await stanjeLokalnih(token, dir, odv);
    assert.equal(st.napaka, null);
    assert.equal(st.faza, "koncano");
    assert.equal(st.namescen, true);
    assert.equal(st.naslov, "http://127.0.0.1:18499/v1");
    assert.equal(st.meritev?.besedS, 6);
    assert.ok(st.klic !== null);
    assert.equal(l.zagoni.length, 1);
    assert.equal(l.zagoni[0][l.zagoni[0].indexOf("--host") + 1], "127.0.0.1");
    assert.equal(await jeMojaNaprava(st.naslov, dir), true);
    const b = await pogovorBrain(dir);
    assert.equal(b?.provider, "custom");
    assert.equal(b?.naslov, st.naslov);
    const kljuc = readFileSync(path.join(korenLokalnih(dir), "kljuc-api.txt"), "utf8").trim();
    assert.ok(!JSON.stringify(l.zagoni).includes(kljuc), "kljuc ni v argumentih procesa");
    // ustavitev in zagon na zahtevo ob klicu modela
    await ustaviLokalne();
    assert.equal(l.ubiti, 1);
    const r = await callProvider({ ...b!, text: "Pozdravljena", vsebinaKlica: false });
    assert.equal(r.ok, true);
    assert.equal(l.zagoni.length, 2, "klic je zagnal streznik");
    await zagotoviLokalne("http://127.0.0.1:9999/v1", dir);
    assert.equal(l.zagoni.length, 2, "tuj naslov ne zazene nicesar");
    // slepi pregled 77 #2: Linin naslov, strežnik se ne zažene -> klic ne gre nikamor (ne ključ ne vsebina)
    await ustaviLokalne();
    l.pokvarjenZagon = true;
    const prej = l.zahteve.filter((z) => z.endsWith("/chat/completions")).length;
    const ne = await callProvider({ ...b!, text: "Zasebno", vsebinaKlica: false });
    assert.deepEqual(ne, { ok: false, sporocilo: "Lokalni strežnik ni dosegljiv (ni se zagnal), zato klica nisem poslala." });
    assert.equal(l.zahteve.filter((z) => z.endsWith("/chat/completions")).length, prej);
    l.pokvarjenZagon = false;
    // tuja datoteka zraven Linine mape ostane
    writeFileSync(path.join(dir, "tuje.txt"), "x");
    await odstraniLokalne(token, dir);
    assert.equal(existsSync(korenLokalnih(dir)), false);
    assert.equal(existsSync(path.join(dir, "tuje.txt")), true);
    assert.equal(await jeMojaNaprava(st.naslov, dir), false);
    assert.equal((await pogovorBrain(dir))?.provider ?? null, null);
    assert.ok(l.ubiti >= 2);
  });

  it("naloga 87 (R3-5): vrata drzi drug uporabnik - kljuc API ne gre na /v1/models, namestitev javi napako", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const odv = { ...lazneOdvisnosti(l), tujPoslusalec: async () => true };
    globalThis.fetch = odv.fetch;
    await namestiLokalne({ soglasje: true, model: "lazen" }, token, dir, odv);
    await pocakajNamestitevLokalnih();
    assert.equal(l.zahteve.filter((z) => z.endsWith("/v1/models")).length, 0, "kljuc je sel tujemu poslusalcu");
    assert.equal((await stanjeLokalnih(token, dir, odv)).faza, "napaka");
  });

  it("naloga 87 (R1-10a, R1-10b): drugi klic med zagonom pocaka pripravljenost; neberljiv kljuc ne zazene otroka", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const osnova = lazneOdvisnosti(l);
    let pocasi = false;
    const odv: Odvisnosti = { ...osnova, fetch: (async (u: string | URL | Request, init?: RequestInit) => {
      if (pocasi && String(u).endsWith("/health")) await new Promise((r) => setTimeout(r, 300));
      return osnova.fetch(u, init);
    }) as typeof fetch };
    globalThis.fetch = odv.fetch;
    await namestiLokalne({ soglasje: true, model: "lazen" }, token, dir, odv);
    await pocakajNamestitevLokalnih();
    const st = await stanjeLokalnih(token, dir, odv);
    assert.equal(st.faza, "koncano", st.napaka ?? "");
    await ustaviLokalne();
    pocasi = true;
    const zagonov = l.zagoni.length;
    const prvi = zagotoviLokalne(st.naslov!, dir);
    for (let i = 0; i < 100 && l.zagoni.length === zagonov; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(l.zagoni.length, zagonov + 1, "otrok se zaganja");
    const modeliPred = l.zahteve.filter((z) => z.endsWith("/v1/models")).length;
    let pripravljenObDrugem = false;
    const drugi = zagotoviLokalne(st.naslov!, dir).then((v) => { pripravljenObDrugem = l.zahteve.filter((z) => z.endsWith("/v1/models")).length > modeliPred; return v; });
    assert.deepEqual(await Promise.all([prvi, drugi]), [true, true]);
    assert.equal(pripravljenObDrugem, true, "drugi klic je dobil »tece« pred pripravljenostjo");
    // R1-10b: kljuc API ni berljiv (mapa namesto datoteke) - otrok se ne zazene (prej je ostal ziv brez mirovanja)
    await ustaviLokalne();
    pocasi = false;
    const pot = path.join(korenLokalnih(dir), "kljuc-api.txt");
    rmSync(pot);
    mkdirSync(pot);
    const zagonovPred = l.zagoni.length;
    assert.equal(await zagotoviLokalne(st.naslov!, dir), false);
    assert.equal(l.zagoni.length, zagonovPred, "otrok je bil zagnan brez kljuca");
  });

  it("ostanki neuspele namestitve brez oznake: odstranitev pobrise samo Linino mapo", async () => {
    mkdirSync(path.join(korenLokalnih(dir), "modeli"), { recursive: true });
    writeFileSync(path.join(korenLokalnih(dir), "modeli", "x.gguf.delno"), "x");
    writeFileSync(path.join(dir, "tuje.txt"), "x");
    await odstraniLokalne(token, dir);
    assert.equal(existsSync(korenLokalnih(dir)), false);
    assert.equal(existsSync(path.join(dir, "tuje.txt")), true);
  });

  it("napacna vsota modela: namestitev se ustavi z razlogom, nic ni nastavljeno", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const odv = lazneOdvisnosti(l, { shaModela: "1".repeat(64) });
    await namestiLokalne({ soglasje: true, model: "lazen" }, token, dir, odv);
    await pocakajNamestitevLokalnih();
    const st = await stanjeLokalnih(token, dir, odv);
    assert.equal(st.faza, "napaka");
    assert.match(st.napaka ?? "", /SHA-256/);
    assert.equal(st.namescen, false);
    assert.equal(l.zagoni.length, 0);
    assert.equal(await pogovorBrain(dir), null);
  });

  it("prenosnik brez izbranega modela: namestitev posteno zavrne (presibak)", async () => {
    const l: Lazno = { zagoni: [], ubiti: 0, zahteve: [] };
    const odv = lazneOdvisnosti(l);
    await namestiLokalne({ soglasje: true }, token, dir, odv);
    await pocakajNamestitevLokalnih();
    const st = await stanjeLokalnih(token, dir, odv);
    assert.match(st.napaka ?? "", /prešibak/);
    assert.equal(l.zahteve.length, 0);
  });
});

describe("pozabi potrjeno napravo", () => {
  it("odstrani potrditev in strežnik na tem naslovu; brez lastnika ne", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pozabi-"));
    try {
      const token = await setupOwner("geslo-test-1234", dir);
      const naslov = "http://127.0.0.1:35190/v1";
      await shraniLastniStreznik({ naslov, model: "m", key: "kljuc-izmisljen-123" }, token, dir);
      await potrdiMojoNapravo(naslov, token, dir);
      await assert.rejects(pozabiPotrjenoNapravo(null, dir));
      assert.equal(await jeMojaNaprava(naslov, dir), true);
      await pozabiPotrjenoNapravo(token, dir);
      assert.equal(await jeMojaNaprava(naslov, dir), false);
      assert.equal((await pogovorBrain(dir))?.provider === "custom", false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Pregled 0250 N4: zamenjava izvajalnika", () => {
  it("zamenjava pade: prejsnji izvajalnik ostane; uspeh: nov izvajalnik na mestu", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "lina-n4-"));
    try {
      const koncna = path.join(d, "izvajalnik");
      const nova = path.join(d, "nova");
      mkdirSync(koncna);
      writeFileSync(path.join(koncna, "llama-server"), "staro");
      mkdirSync(nova);
      writeFileSync(path.join(nova, "llama-server"), "novo");
      const pade = async () => { throw new Error("zamenjava ni uspela"); };
      await assert.rejects(zamenjajMapo(nova, koncna, path.join(d, "staro"), { preimenuj: pade }), /ni uspela/);
      assert.equal(readFileSync(path.join(koncna, "llama-server"), "utf8"), "staro");
      await zamenjajMapo(nova, koncna, path.join(d, "staro2"));
      assert.equal(readFileSync(path.join(koncna, "llama-server"), "utf8"), "novo");
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("sesutje med zamenjavo: ob naslednjem zagonu se stari izvajalnik vrne iz namestitev-*/staro", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "lina-n4b-"));
    try {
      mkdirSync(path.join(d, "namestitev-abcd", "staro"), { recursive: true });
      writeFileSync(path.join(d, "namestitev-abcd", "staro", "llama-server"), "staro");
      await obnoviPrekinjenoZamenjavo(d);
      assert.equal(readFileSync(path.join(d, "izvajalnik", "llama-server"), "utf8"), "staro");
      assert.equal(existsSync(path.join(d, "namestitev-abcd")), false);
      // izvajalnik obstaja: ostanek se samo pobrise, izvajalnik ostane
      mkdirSync(path.join(d, "namestitev-ef01", "staro"), { recursive: true });
      await obnoviPrekinjenoZamenjavo(d);
      assert.equal(readFileSync(path.join(d, "izvajalnik", "llama-server"), "utf8"), "staro");
      assert.equal(existsSync(path.join(d, "namestitev-ef01")), false);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
