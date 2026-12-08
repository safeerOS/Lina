/**
 * Naloga 71 (lastnik 29. 11. 2026: »to mora uporabnik resiti brez terminala«): potekla prijava Google in zavrnjen kljuc Gemini.
 * Celota v zacasnem HOME s pokvarjeno izmisljeno ADC in nadomestkom gcloud: Lina pove »potekla«, en gumb zazene prijavo, po
 * uspehu sama preveri (print-access-token) in javi »deluje«. Brez omrezja, brez pravih kljucev; komentarji brez sumnikov.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n71-"));
const DOM = path.join(KOREN, "dom");
const PODATKI = path.join(KOREN, "podatki");
mkdirSync(path.join(DOM, ".config", "gcloud"), { recursive: true });
mkdirSync(PODATKI, { recursive: true });
// Zacasni HOME in podatki: pravi lastnikov ADC in prave nastavitve Line ostanejo nedotaknjeni.
process.env.HOME = DOM;
// naloga 88: os.homedir() na Windows bere USERPROFILE, ne HOME
process.env.USERPROFILE = DOM;
process.env.LINA_DATA = PODATKI;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
after(() => rmSync(KOREN, { recursive: true, force: true }));

const { ADC_MANJKA, PRIJAVA_POTEKLA, vrstaNapakePrijave, zabeleziZdravjePrijave, zdravjePrijave } = await import("./google-prijava-stanje.ts");
const adc = await import("./adc.server.ts");
const { loginOwner, setupOwner } = await import("./auth.server.ts");
const racun = await import("./google-racun.server.ts");
const { callProvider, callProviderZOrodji } = await import("./providers.ts");
const { izberiDelujocModel } = await import("./samodejni-model.server.ts");
const ORODJA = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object", properties: { pot: { type: "string" } }, required: ["pot"] } }] as never;
const { jePrehodnaNapaka, opisPrehodne } = await import("./izbira-mozganov.ts");
const { klicZNadomestnim } = await import("./izbira-mozganov.server.ts");
const { STOPNJE } = await import("./izbira-mozganov.ts");
const { pocistiIzlocitve } = await import("./preklop-ponudnikov.ts");

const pocakaj = async (pogoj: () => Promise<boolean>, ms = ROK_CAKANJA_PREIZKUSA_MS) => {
  const do_ = Date.now() + ms;
  while (!(await pogoj()) && Date.now() < do_) await new Promise((r) => setTimeout(r, 50));
};

describe("razvrstitev napak prijave (izmerjeno z google-auth-library 29. 11. 2026)", () => {
  it("zavrnjen osvezitveni zeton, pokvarjena datoteka, manjkajoca datoteka, omrezje", () => {
    const zavrnjen = Object.assign(new Error("invalid_grant"), { response: { status: 400, data: { error: "invalid_grant" } } });
    assert.equal(vrstaNapakePrijave(zavrnjen), "potekla");
    assert.equal(vrstaNapakePrijave(Object.assign(new Error("x"), { response: { data: { error: "invalid_client" } } })), "potekla");
    assert.equal(vrstaNapakePrijave(new SyntaxError("Expected double-quoted property name in JSON")), "potekla");
    assert.equal(vrstaNapakePrijave(new Error("Invalid JSON key file: Expected double-quoted property name in JSON at position 27")), "potekla");
    assert.equal(vrstaNapakePrijave(new Error("Could not load the default credentials. Browse to ...")), "manjka");
    assert.equal(vrstaNapakePrijave(new Error("fetch failed")), null);
    assert.equal(vrstaNapakePrijave(new Error("Rok prijave Google Cloud je potekel.")), null);
  });
  it("besedila za uporabnika nimajo ukaza za terminal", () => {
    for (const b of [ADC_MANJKA, PRIJAVA_POTEKLA]) {
      assert.doesNotMatch(b, /gcloud|Poženi|terminal|application-default/i);
      assert.match(b, /Prijava z Google/);
    }
    assert.equal(adc.ADC_MANJKA, ADC_MANJKA);
  });
});

describe("vertexAccessToken: potekla prijava ima svoje besedilo in stanje", () => {
  it("invalid_grant -> PRIJAVA_POTEKLA in zdravje potekla; nato uspeh -> deluje", async () => {
    adc.pozabiZeton();
    const zavrnjen = Object.assign(new Error("invalid_grant"), { response: { status: 400, data: { error: "invalid_grant" } } });
    await assert.rejects(adc.vertexAccessToken(async () => Promise.reject(zavrnjen)), (e: Error) => e.message === PRIJAVA_POTEKLA);
    assert.equal(zdravjePrijave(), "potekla");
    await assert.rejects(adc.vertexAccessToken(async () => Promise.reject(new Error("fetch failed"))), /ni uspela/);
    assert.equal(zdravjePrijave(), "potekla", "omrezna napaka ne spremeni stanja prijave");
    adc.pozabiZeton();
    assert.equal(await adc.vertexAccessToken(async () => ({ token: "izmisljen-dostopni", pretece: null })), "izmisljen-dostopni");
    assert.equal(zdravjePrijave(), "deluje");
  });
});

describe("mozgani: potekla prijava preklopi na drug kljuc ali pove, da cakajo prijavo", () => {
  it("callProvider vertex s potekla prijavo vrne vzrok prijava brez omrezja", async () => {
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
    const prej = globalThis.fetch;
    let klicev = 0;
    globalThis.fetch = (async () => {
      klicev += 1;
      throw new Error("omrezje v preizkusu ni dovoljeno");
    }) as typeof fetch;
    try {
      const r = await callProvider({ provider: "vertex", model: "gemini-3-flash-preview", key: "", project: "izmisljen-projekt", location: "global", text: "Pozdrav" });
      assert.deepEqual(r, { ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava" });
      assert.equal(klicev, 0);
      assert.equal(jePrehodnaNapaka(r), true);
      assert.match(opisPrehodne(r), /prijava v Google/);
    } finally {
      globalThis.fetch = prej;
      adc.nastaviPridobitevZaPreizkus(null);
      adc.pozabiZeton();
    }
  });
  it("klic z orodji (orkestrator) ob potekli prijavi vrne vzrok prijava", async () => {
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
    try {
      const r = await callProviderZOrodji(
        { provider: "vertex", model: "gemini-3-flash-preview", key: "", project: "izmisljen-projekt", location: "global" },
        [{ vloga: "uporabnik", besedilo: "Pozdrav" }] as never,
        ORODJA,
      );
      // prijava pade pred fetch: klic ni šel v omrežje (N8, ne šteje se v porabo)
      assert.deepEqual(r, { ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava", brezOmrezja: true });
      assert.equal(jePrehodnaNapaka(r), true);
    } finally {
      adc.nastaviPridobitevZaPreizkus(null);
      adc.pozabiZeton();
    }
  });
  it("samodejna izbira modela (zamenjava med delovanjem) ohrani vzrok prijava za preklop", async () => {
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(new Error("Could not load the default credentials.")));
    const prej = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("omrezje v preizkusu ni dovoljeno");
    }) as typeof fetch;
    try {
      const izid = await izberiDelujocModel({ provider: "vertex", key: "", project: "izmisljen-projekt", location: "global", zaKlice: true });
      assert.equal(izid.ok, false);
      assert.ok(!izid.ok && izid.vzrok === "prijava");
      assert.ok(!izid.ok && /prijava v Google ni veljavna/.test(izid.sporocilo) && !/gcloud/.test(izid.sporocilo));
    } finally {
      globalThis.fetch = prej;
      adc.nastaviPridobitevZaPreizkus(null);
      adc.pozabiZeton();
    }
  });
  it("klicZNadomestnim: ob potekli prijavi odgovori drug enako mocen kljuc", async () => {
    // Drug kljuc = drug ponudnik z istim modelom (Gemini AI Studio); Vertex nima kljuca, ampak prijavo.
    const m = (provider: string) => ({ provider, model: "gemini-3-flash-preview", key: provider === "gemini" ? "izmisljen" : "" }) as never;
    const nacrt = { stopnja: STOPNJE[0]!, razlog: "preizkus", red: [m("vertex"), m("gemini")] };
    const izid = await klicZNadomestnim(nacrt, async (x: { provider: string }) =>
      x.provider === "gemini" ? { ok: true, text: "da" } : { ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava" },
    );
    assert.equal(izid.rezultat.ok, true);
    assert.equal(izid.mozgani.preklop, true);
  });
  it("po zavrnjeni prijavi ostali kandidati Vertex niso klicani (ista prijava), drug ponudnik je", async () => {
    // NALOGA-95: stanje prijave in izlocitve so v pomnilniku procesa; prejsnji preizkusi v datoteki pustijo »potekla«
    zabeleziZdravjePrijave("neznano");
    pocistiIzlocitve();
    const m = (provider: string, oznaka: string) => ({ provider, model: "gemini-3-flash-preview", key: "", oznaka }) as never;
    const klicani: string[] = [];
    const izid = await klicZNadomestnim({ stopnja: STOPNJE[0]!, razlog: "preizkus", red: [m("vertex", "a"), m("vertex", "b"), m("gemini", "c")] }, async (x: { provider: string; oznaka?: string }) => {
      klicani.push(`${x.provider}:${x.oznaka}`);
      return x.provider === "vertex" ? { ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava" } : { ok: true, text: "da" };
    });
    assert.deepEqual(klicani.filter((k) => k.startsWith("vertex")), ["vertex:a"]);
    assert.ok(klicani.includes("gemini:c"));
    assert.equal(izid.rezultat.ok, true);
  });
  it("brez drugega kljuca jasno pove, da caka prijavo", async () => {
    // NALOGA-95: stanje prijave in izlocitve so v pomnilniku procesa; prejsnji preizkusi v datoteki pustijo »potekla«
    zabeleziZdravjePrijave("neznano");
    pocistiIzlocitve();
    const m = { provider: "vertex", model: "gemini-3-flash-preview", key: "" } as never;
    const izid = await klicZNadomestnim({ stopnja: STOPNJE[0]!, razlog: "preizkus", red: [m] }, async () => ({ ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava" }));
    assert.equal(izid.rezultat.ok, false);
    assert.match(izid.rezultat.ok ? "" : (izid.rezultat.sporocilo ?? ""), /čakam, da se znova prijavite/);
  });
});

describe("kljuc Gemini: vzrok iz details[].reason, navodilo s povezavo, kljuc nikoli v besedilu", () => {
  const KLJUC = "AIzaIzmisljenKljucZaPreizkus0123456789ab";
  const odgovor = (status: number, reason: string | null, st = "PERMISSION_DENIED") =>
    new Response(JSON.stringify({ error: { code: status, message: `izmisljeno ${KLJUC}`, status: st, details: reason ? [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason }] : [] } }), {
      status,
      headers: { "content-type": "application/json" },
    });
  const klic = async (r: Response) => {
    const prej = globalThis.fetch;
    globalThis.fetch = (async () => r) as typeof fetch;
    try {
      return await callProvider({ provider: "gemini", model: "gemini-2.5-flash", key: KLJUC, text: "Pozdrav" });
    } finally {
      globalThis.fetch = prej;
    }
  };
  it("403 API_KEY_SERVICE_BLOCKED -> omejitve kljuca v Credentials", async () => {
    const r = await klic(odgovor(403, "API_KEY_SERVICE_BLOCKED"));
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.vzrok, "kljuc");
    assert.match(r.sporocilo, /API_KEY_SERVICE_BLOCKED/);
    assert.match(r.sporocilo, /https:\/\/console\.cloud\.google\.com\/apis\/credentials/);
    assert.ok(!r.sporocilo.includes(KLJUC) && !r.sporocilo.includes("izmisljeno"));
  });
  it("400 API_KEY_INVALID -> nov kljuc v AI Studio", async () => {
    const r = await klic(odgovor(400, "API_KEY_INVALID", "INVALID_ARGUMENT"));
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.vzrok, "kljuc");
    assert.match(r.sporocilo, /https:\/\/aistudio\.google\.com\/apikey/);
    assert.ok(!r.sporocilo.includes(KLJUC));
  });
  it("klic z orodji (orkestrator): 403 API_KEY_SERVICE_BLOCKED -> isto navodilo", async () => {
    const prej = globalThis.fetch;
    globalThis.fetch = (async () => odgovor(403, "API_KEY_SERVICE_BLOCKED")) as typeof fetch;
    try {
      const r = await callProviderZOrodji({ provider: "gemini", model: "gemini-2.5-flash", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "Pozdrav" }] as never, ORODJA);
      assert.equal(r.ok, false);
      if (r.ok) return;
      assert.equal(r.vzrok, "kljuc");
      assert.match(r.sporocilo, /API_KEY_SERVICE_BLOCKED/);
      assert.ok(!r.sporocilo.includes(KLJUC));
    } finally {
      globalThis.fetch = prej;
    }
  });
  it("429 RESOURCE_EXHAUSTED -> kvota, vzrok omejitev (preklop na drug kljuc)", async () => {
    const r = await klic(odgovor(429, null, "RESOURCE_EXHAUSTED"));
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.vzrok, "omejitev");
    assert.match(r.sporocilo, /kvota/);
    assert.ok(!r.sporocilo.includes(KLJUC));
  });
});

describe("celota: zacasni HOME s pokvarjeno ADC, en gumb, nadomestek gcloud, »Prijava deluje«", () => {
  const GCLOUD = path.join(PODATKI, "gcloud", "google-cloud-sdk", "bin", "gcloud");
  const nadomestek = (tokenUspe: boolean, zamikS = 0) => {
    mkdirSync(path.dirname(GCLOUD), { recursive: true });
    writeFileSync(
      GCLOUD,
      `#!/bin/sh
case "$*" in
  *"application-default login"*)
    mkdir -p "$CLOUDSDK_CONFIG"
    printf '%s' '{"type":"authorized_user","client_id":"izmisljen","client_secret":"izmisljen","refresh_token":"izmisljen"}' > "$CLOUDSDK_CONFIG/application_default_credentials.json"
    exit 0 ;;
  *"print-access-token"*)
    sleep ${zamikS}
    ${tokenUspe ? 'test -f "$CLOUDSDK_CONFIG/application_default_credentials.json" && echo "ya29.izmisljen-dostopni-zeton" && exit 0' : 'echo "ERROR: invalid_grant" 1>&2'}
    exit 1 ;;
esac
exit 2
`,
    );
    chmodSync(GCLOUD, 0o755);
  };

  it("potekla -> en gumb -> preverba -> deluje; zeton nikjer v stanju", { skip: process.platform === "win32" }, async () => {
    // Pokvarjena izmisljena privzeta ADC v zacasnem HOME (brez omrezja: knjiznica vrze SyntaxError).
    writeFileSync(path.join(DOM, ".config", "gcloud", "application_default_credentials.json"), '{"type":"authorized_user", pokvarjeno');
    nadomestek(true);
    adc.nastaviPridobitevZaPreizkus(null);
    adc.pozabiZeton();
    // Ob zagonu Line stanje ni znano (prejsnji preizkus v tem procesu ga je pustil »deluje«).
    zabeleziZdravjePrijave("neznano");
    const zeton = await setupOwner("geslo-preizkus-71", PODATKI);

    // Pravi klic Vertex (mozgani) prebere pokvarjeno privzeto ADC: Lina ve, da je prijava potekla.
    const klic = await callProvider({ provider: "vertex", model: "gemini-3-flash-preview", key: "", project: "izmisljen-projekt", location: "global", text: "Pozdrav" });
    assert.deepEqual(klic, { ok: false, sporocilo: PRIJAVA_POTEKLA, vzrok: "prijava" });
    const prej = await racun.stanjeGoogleRacuna(zeton, PODATKI);
    assert.equal(prej.zdravje, "potekla");
    assert.equal(prej.prijavljen, false);
    assert.equal(prej.gcloudNajden, true);
    assert.equal(prej.preverba, "mirno");
    // Potekle prijave Lina ne preverja znova ob vsakem osvezevanju zaslona (brez klica Googla vsako minuto).
    let poskusov = 0;
    adc.nastaviPridobitevZaPreizkus(async () => {
      poskusov += 1;
      throw new Error("ne bi smel klicati");
    });
    assert.equal((await racun.stanjeGoogleRacuna(zeton, PODATKI)).zdravje, "potekla");
    assert.equal(poskusov, 0);
    adc.nastaviPridobitevZaPreizkus(null);

    const zacetek = await racun.zacniGooglePrijavo(zeton, PODATKI);
    assert.ok(["caka", "uspeh"].includes(zacetek.prijava.faza));
    let zadnje = zacetek;
    await pocakaj(async () => (zadnje = await racun.stanjeGoogleRacuna(zeton, PODATKI)).preverba === "deluje");
    assert.equal(zadnje.preverba, "deluje");
    assert.equal(zadnje.zdravje, "deluje");
    assert.equal(zadnje.prijavljen, true);
    assert.ok(existsSync(path.join(PODATKI, "google-prijava", "application_default_credentials.json")));
    assert.ok(!JSON.stringify(zadnje).includes("ya29"));
  });

  it("preverba po prijavi ne uspe -> napaka, ne »deluje«", { skip: process.platform === "win32" }, async () => {
    nadomestek(false);
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    await racun.zacniGooglePrijavo(z, PODATKI);
    let zadnje = await racun.stanjeGoogleRacuna(z, PODATKI);
    await pocakaj(async () => (zadnje = await racun.stanjeGoogleRacuna(z, PODATKI)).preverba === "napaka");
    assert.equal(zadnje.preverba, "napaka");
  });
});

describe("slepi pregled (29. 11. 2026): najdbe 1-4", { skip: process.platform === "win32" }, () => {
  const GCLOUD = path.join(PODATKI, "gcloud", "google-cloud-sdk", "bin", "gcloud");
  const nadomestek = (zamikS: number) => {
    writeFileSync(
      GCLOUD,
      `#!/bin/sh
case "$*" in
  *"application-default login"*)
    mkdir -p "$CLOUDSDK_CONFIG"
    printf '%s' '{"type":"authorized_user","client_id":"izmisljen","client_secret":"izmisljen","refresh_token":"izmisljen"}' > "$CLOUDSDK_CONFIG/application_default_credentials.json"
    exit 0 ;;
  *"print-access-token"*) sleep ${zamikS}; echo "ya29.izmisljen-dostopni-zeton"; exit 0 ;;
esac
exit 2
`,
    );
    chmodSync(GCLOUD, 0o755);
  };
  const zavrnjen = () => Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } });

  it("4: brez omrezja stanje ne caka ob vsaki zahtevi (najvec en poskus na minuto)", async () => {
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    assert.ok(existsSync(path.join(PODATKI, "google-prijava", "application_default_credentials.json")));
    zabeleziZdravjePrijave("neznano");
    adc.pozabiZeton();
    let poskusov = 0;
    adc.nastaviPridobitevZaPreizkus(async () => {
      poskusov += 1;
      throw new Error("fetch failed");
    });
    try {
      await racun.stanjeGoogleRacuna(z, PODATKI);
      const s2 = await racun.stanjeGoogleRacuna(z, PODATKI);
      assert.equal(s2.zdravje, "neznano");
      assert.equal(poskusov, 1);
    } finally {
      adc.nastaviPridobitevZaPreizkus(null);
    }
  });

  it("1: »Prijava deluje« ne skrije kasnejsega poteka", async () => {
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    nadomestek(0);
    await racun.zacniGooglePrijavo(z, PODATKI);
    let st = await racun.stanjeGoogleRacuna(z, PODATKI);
    await pocakaj(async () => (st = await racun.stanjeGoogleRacuna(z, PODATKI)).preverba === "deluje");
    assert.equal(st.preverba, "deluje");
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(zavrnjen()));
    try {
      await assert.rejects(adc.vertexAccessToken(), (e: Error) => e.message === PRIJAVA_POTEKLA);
      st = await racun.stanjeGoogleRacuna(z, PODATKI);
      assert.equal(st.zdravje, "potekla");
      assert.notEqual(st.preverba, "deluje");
    } finally {
      adc.nastaviPridobitevZaPreizkus(null);
    }
  });

  it("2: pozabi racun med preverbo - pozen izid ne javi »deluje«", async () => {
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    nadomestek(2);
    await racun.zacniGooglePrijavo(z, PODATKI);
    let st = await racun.stanjeGoogleRacuna(z, PODATKI);
    await pocakaj(async () => (st = await racun.stanjeGoogleRacuna(z, PODATKI)).preverba === "tece");
    assert.equal(st.preverba, "tece");
    await racun.pozabiGoogleRacun(z, PODATKI);
    await new Promise((r) => setTimeout(r, 2600));
    st = await racun.stanjeGoogleRacuna(z, PODATKI);
    assert.equal(st.preverba, "mirno");
    assert.notEqual(st.zdravje, "deluje");
    assert.equal(st.prijavljen, false);
  });

  it("2: pozen izid zetona po pozabi ne prepise stanja prijave", async () => {
    zabeleziZdravjePrijave("potekla");
    adc.pozabiZeton();
    const tek = adc.vertexAccessToken(async () => {
      await new Promise((r) => setTimeout(r, 100));
      return { token: "izmisljen", pretece: null };
    });
    adc.pozabiZeton();
    await tek;
    assert.equal(zdravjePrijave(), "potekla");
  });

  it("3: stara privzeta ADC drugega orodja brez klica Vertex ne sprozi obvestila", async () => {
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    assert.ok(!existsSync(path.join(PODATKI, "google-prijava", "application_default_credentials.json")));
    assert.ok(existsSync(path.join(DOM, ".config", "gcloud", "application_default_credentials.json")));
    zabeleziZdravjePrijave("neznano");
    adc.pozabiZeton();
    let poskusov = 0;
    adc.nastaviPridobitevZaPreizkus(async () => {
      poskusov += 1;
      throw zavrnjen();
    });
    try {
      const st = await racun.stanjeGoogleRacuna(z, PODATKI);
      assert.equal(st.zdravje, "neznano");
      assert.equal(poskusov, 0);
    } finally {
      adc.nastaviPridobitevZaPreizkus(null);
    }
  });

  it("pokvarjena LININA prijava (keyFilename, prava knjiznica) -> potekla in obvestilo", async () => {
    const z = await loginOwner("geslo-preizkus-71", PODATKI);
    mkdirSync(path.join(PODATKI, "google-prijava"), { recursive: true });
    writeFileSync(path.join(PODATKI, "google-prijava", "application_default_credentials.json"), '{"type":"authorized_user", pokvarjeno');
    zabeleziZdravjePrijave("neznano");
    adc.nastaviPridobitevZaPreizkus(null);
    adc.pozabiZeton();
    const st = await racun.stanjeGoogleRacuna(z, PODATKI);
    assert.equal(st.zdravje, "potekla");
    assert.equal(st.prijavljen, true);
  });
});
