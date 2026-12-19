/**
 * brskaj_splet (lastnik 16. 12. 2026: »1 in uporabi vec iz Freefall«): Lina brska po javni strani prek TinyFish TinyAgent
 * (agent.tinyfish.ai/v1/automation/run, docs.tinyfish.ai 16. 12. 2026). Zamisel Freefall (github.com/walidboulanouar/freefall, MIT):
 * agent se ustavi samo pred tem, cesar ni mogoce razveljaviti (posiljanje, brisanje, placilo, prijava/geslo) - tu je
 * tak cilj na tuji strani prepovedan, ker Lina tam ne more pokazati potrditve. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { sifrirajSkrivnost } from "./keys.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { zahtevaPotrditev } from "./orkestrator.ts";
import { readJsonFile, writeJson } from "./store.server.ts";
import {
  brskajPrekTinyFish,
  MESECNA_MEJA_KORAKOV,
  NAJVEC_KORAKOV_TEKA,
  tveganjeCilja,
  type ZahtevaTinyFish,
} from "./tinyfish.server.ts";

async function okolje(sKljucem = true) {
  const root = await mkdtemp(path.join(tmpdir(), "lina-brskaj-"));
  if (sKljucem) await writeJson(root, "tinyfish.json", await sifrirajSkrivnost("tf-kljuc-za-preizkus-1234567", root));
  return root;
}

function lazniTinyFish(odgovor: { status: number; json: unknown }) {
  const klici: { url: string; telo: Record<string, unknown>; glave: Record<string, string> }[] = [];
  const zahteva: ZahtevaTinyFish = async (url, init) => {
    klici.push({ url, telo: init.body ? JSON.parse(init.body) : {}, glave: init.headers });
    return odgovor;
  };
  return { klici, zahteva };
}

const USPEH = { status: 200, json: { run_id: "r1", status: "COMPLETED", num_of_steps: 7, result: { cena: "12,90 EUR" }, error: null } };

describe("tveganjeCilja (Freefall: samo nepovratno je nevarno)", () => {
  it("posiljanje, brisanje, placilo, prijava in geslo so tvegani (sl in en)", () => {
    for (const c of [
      "poslji sporocilo prodajalcu", "oddaj obrazec za ponudbo", "izbrisi moj komentar", "kupi najcenejso ponudbo",
      "plačaj račun", "naroči 2 kosa", "prijavi se v moj racun", "vpiši geslo", "registriraj nov racun", "objavi oceno",
      "send an email to support", "submit the form", "delete the post", "buy the cheapest", "checkout", "log in with my account",
      "enter the password", "sign up", "pay the invoice",
    ]) assert.ok(tveganjeCilja(c), c);
  });
  it("ECC 16. 12.: pregibne oblike, sinonimi, prijava/registracija, obrazci in Unicode obvodi so tvegani", () => {
    for (const c of [
      "pošiljam ponudbo", "sends the message", "sending a note", "buying shoes", "bought it", "purchases the item", "deleting the file",
      "izbrišem vnos", "paying the bill", "make the payment", "plačilo izvedi", "submits the form", "pošiljanje obrazca", "uredi narocnino",
      "rezerviraj mizo", "book a table", "reserve a room", "add to cart", "dodaj v košarico", "odstrani izdelek", "subscribe to the newsletter",
      "post a review", "napiši oceno", "upload the file", "sign-in with google", "log-in", "create an account", "ustvari račun", "odpri račun",
      "izpolni obrazec", "fill in the form", "vnesi svoj email", "type your email", "complete order",
      "Ｓｅｎｄ the message", "s​end the message", "BUY NOW",
    ]) assert.ok(tveganjeCilja(c), c);
  });
  it("ECC 16. 12. (2. krog): dodatna dejanja in znakovni obvodi so tvegani", () => {
    for (const c of [
      "add to bag", "dodaj v vozicek", "order now", "order pizza", "donate 5 eur", "doniraj", "transfer money", "nakazi denar",
      "unsubscribe me", "cancel my order", "apply for the job", "enroll in the course", "vpisi se na tecaj",
      "confirm the booking", "potrdi rezervacijo", "approve the request", "accept the terms", "sprejmi pogoje",
      "message the seller", "contact the seller", "napisi sporocilo", "email them", "reply to the post", "odgovori na komentar",
      "share the article", "deli objavo", "vote for option 2", "glasuj za", "rate this product", "oceni izdelek", "follow the account",
      "like the post", "install the extension", "download the installer", "prenesi datoteko", "change my address", "update profile",
      "spremeni nastavitve", "edit the entry", "uredi profil", "p0slji sporocilo", "s-end the form", "deleтe the post",
    ]) assert.ok(tveganjeCilja(c), c);
  });
  it("ECC 16. 12. (2. krog): branje z istimi besedami ni tvegano", () => {
    for (const c of [
      "compare payment methods accepted", "who sent this message", "read the reservation policy", "what color is the cart icon",
      "enter the site and list products", "what does the privacy policy say about comments", "list the order of steps",
    ]) assert.equal(tveganjeCilja(c), null, c);
  });
  it("branje, iskanje in primerjava niso tvegani", () => {
    for (const c of [
      "poisci ceno izdelka X in vrni tabelo", "preberi uradne ure", "primerjaj tri ponudbe na strani", "pojdi na naslednjo stran rezultatov",
      "find the opening hours", "extract the product list with prices", "read the reviews of the product", "follow the link to the price list",
      "load more results", "naloži več rezultatov", "what does the page look like",
    ]) assert.equal(tveganjeCilja(c), null, c);
  });
});

describe("brskajPrekTinyFish", () => {
  it("poslje cilj na agent.tinyfish.ai z omejitvijo korakov in trajanja ter navodilom samo za branje; vrne rezultat", async () => {
    const root = await okolje();
    const tf = lazniTinyFish(USPEH);
    const r = await brskajPrekTinyFish("https://trgovina.si/izdelki", "poisci ceno izdelka X", root, tf.zahteva, new Date("2026-12-16T10:00:00Z"));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.ok ? r.besedilo : "", /12,90 EUR/);
    assert.equal(tf.klici.length, 1);
    const k = tf.klici[0];
    assert.equal(k.url, "https://agent.tinyfish.ai/v1/automation/run");
    assert.equal(k.glave["X-API-Key"], "tf-kljuc-za-preizkus-1234567");
    assert.equal(k.telo.url, "https://trgovina.si/izdelki");
    assert.match(String(k.telo.goal), /poisci ceno izdelka X/);
    assert.match(String(k.telo.goal), /do not log in/i);
    // 17. 12. 2026 zivo: agent_config.max_steps vrne 403 »not enabled for custom max steps yet« (samo beta) - ne posiljamo ga
    assert.equal((k.telo.agent_config as { max_steps?: number }).max_steps, undefined);
    assert.ok((k.telo.agent_config as { max_duration_seconds: number }).max_duration_seconds <= 180);
    assert.equal(k.telo.use_vault, false, "shranjenih prijav TinyFish izrecno ne uporabimo");
    // poraba = dejanski koraki (7), ne rezervacija
    const p = await readJsonFile<{ mesec: string; korakov: number }>(root, "tinyfish-poraba.json");
    assert.deepEqual(p, { mesec: "2026-12", korakov: 7 });
  });

  it("403 ni napacen kljuc: Lina pokaze sporocilo TinyFish (npr. funkcija samo za beta)", async () => {
    const root = await okolje();
    const r = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root,
      lazniTinyFish({ status: 403, json: { error: { code: "FORBIDDEN", message: "Your account is not enabled for custom max steps yet." } } }).zahteva);
    assert.equal(r.ok, false);
    assert.doesNotMatch(r.ok ? "" : r.napaka, /kljuca ni sprejel/i);
    assert.match(r.ok ? "" : r.napaka, /not enabled for custom max steps/);
  });

  it("tek brez nase meje korakov: poraba steje dejanske korake, tudi nad rezervacijo", async () => {
    const root = await okolje();
    const r = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root,
      lazniTinyFish({ status: 200, json: { run_id: "r2", status: "COMPLETED", num_of_steps: NAJVEC_KORAKOV_TEKA + 12, result: "x", error: null } }).zahteva, new Date("2026-12-16T10:00:00Z"));
    assert.equal(r.ok, true);
    const p = await readJsonFile<{ korakov: number }>(root, "tinyfish-poraba.json");
    assert.equal(p?.korakov, NAJVEC_KORAKOV_TEKA + 12);
  });

  it("odgovor oblike {result: besedilo} vrne golo besedilo (oblika zivega TinyFish 17. 12. 2026)", async () => {
    const root = await okolje();
    const r = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root,
      lazniTinyFish({ status: 200, json: { run_id: "r3", status: "COMPLETED", num_of_steps: 3, result: { result: "Cena: 5 EUR" }, error: null } }).zahteva);
    assert.equal(r.ok ? r.besedilo : "", "Cena: 5 EUR");
  });

  it("tvegan cilj zavrne BREZ klica TinyFish", async () => {
    const root = await okolje();
    const tf = lazniTinyFish(USPEH);
    const r = await brskajPrekTinyFish("https://trgovina.si/", "kupi najcenejsi izdelek", root, tf.zahteva);
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /prepovedan/i);
    assert.equal(tf.klici.length, 0);
  });

  it("zasebni ali ne-https naslov zavrne brez klica", async () => {
    const root = await okolje();
    const tf = lazniTinyFish(USPEH);
    for (const n of ["http://trgovina.si/", "https://192.168.0.1/", "https://localhost/", "https://[::1]/", "ftp://x.si/"]) {
      const r = await brskajPrekTinyFish(n, "preberi stran", root, tf.zahteva);
      assert.equal(r.ok, false, n);
    }
    assert.equal(tf.klici.length, 0);
  });

  it("brez kljuca: razumljiva napaka brez klica", async () => {
    const root = await okolje(false);
    const tf = lazniTinyFish(USPEH);
    const r = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root, tf.zahteva);
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /kljuc|TinyFish/i);
    assert.equal(tf.klici.length, 0);
  });

  it("mesecna meja korakov: ko ne bi bilo prostora za cel tek, ne klice", async () => {
    const root = await okolje();
    await writeJson(root, "tinyfish-poraba.json", { mesec: "2026-12", korakov: MESECNA_MEJA_KORAKOV - NAJVEC_KORAKOV_TEKA + 1 });
    const tf = lazniTinyFish(USPEH);
    const r = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root, tf.zahteva, new Date("2026-12-20T10:00:00Z"));
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.napaka, /meja/i);
    assert.equal(tf.klici.length, 0);
    // nov mesec: stevec se zacne znova
    const r2 = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root, tf.zahteva, new Date("2027-01-02T10:00:00Z"));
    assert.equal(r2.ok, true, JSON.stringify(r2));
  });

  it("neuspel tek (FAILED) brez num_of_steps steje celo rezervacijo; zavrnjena zahteva (401/402/5xx) ne porabi nic", async () => {
    const root = await okolje();
    const zdaj = new Date("2026-12-16T10:00:00Z");
    const f = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root,
      lazniTinyFish({ status: 200, json: { status: "FAILED", result: null, error: { message: "Site blocked" } } }).zahteva, zdaj);
    assert.equal(f.ok, false);
    assert.match(f.ok ? "" : f.napaka, /Site blocked/);
    for (const [status, vzorec] of [[402, /dobroimetj/i], [401, /kljuca/i], [503, /HTTP 503/], [403, /TinyFish zavrnil/i]] as const) {
      const k = await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root,
        lazniTinyFish({ status, json: { error: { code: "X", message: "" } } }).zahteva, zdaj);
      assert.equal(k.ok, false);
      assert.match(k.ok ? "" : k.napaka, vzorec);
    }
    const p = await readJsonFile<{ korakov: number }>(root, "tinyfish-poraba.json");
    assert.equal(p?.korakov, NAJVEC_KORAKOV_TEKA, "samo FAILED tek steje (morda je tekel); zavrnjene zahteve ne zaklenejo meseca");
    // 5xx z run_id: tek je morda stekel -> rezervacija ostane
    await brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root, lazniTinyFish({ status: 502, json: { run_id: "r9" } }).zahteva, zdaj);
    const p2 = await readJsonFile<{ korakov: number }>(root, "tinyfish-poraba.json");
    assert.equal(p2?.korakov, 2 * NAJVEC_KORAKOV_TEKA);
  });

  it("hkratna teka blizu meje: natanko eden dobi rezervacijo", async () => {
    const root = await okolje();
    const zdaj = new Date("2026-12-16T10:00:00Z");
    await writeJson(root, "tinyfish-poraba.json", { mesec: "2026-12", korakov: MESECNA_MEJA_KORAKOV - NAJVEC_KORAKOV_TEKA });
    const pocasi: ZahtevaTinyFish = async () => (await new Promise((r) => setTimeout(r, 20)), { status: 200, json: { status: "COMPLETED", result: "x" } });
    const izidi = await Promise.all([1, 2].map(() => brskajPrekTinyFish("https://trgovina.si/", "preberi ceno", root, pocasi, zdaj)));
    assert.equal(izidi.filter((i) => i.ok).length, 1, JSON.stringify(izidi));
  });

  it("notranja imena (.internal, .lan, .home.arpa, .corp, .local) se ne posljejo", async () => {
    const root = await okolje();
    const tf = lazniTinyFish(USPEH);
    for (const n of ["https://nas.internal/", "https://router.lan/", "https://x.home.arpa/", "https://intranet.corp/", "https://tiskalnik.local/"]) {
      const r = await brskajPrekTinyFish(n, "preberi stran", root, tf.zahteva);
      assert.equal(r.ok, false, n);
    }
    assert.equal(tf.klici.length, 0);
  });
});

describe("orodje brskaj_splet v orkestratorju", () => {
  it("je zunanje, brez potrditve, po vbrizgu caka lastnika; izid je od TinyFish", async () => {
    const root = await okolje();
    const klici: [string, string][] = [];
    const o = orodjaLine(root, { brskaj: async (naslov, cilj) => (klici.push([naslov, cilj]), { ok: true, besedilo: "Cena: 12,90 EUR" }) })
      .find((x) => x.definicija.ime === "brskaj_splet");
    assert.ok(o, "orodje obstaja");
    assert.equal(o.razred, "zunanje");
    assert.equal(zahtevaPotrditev(o, false, true), false);
    assert.equal(zahtevaPotrditev(o, true, true), true, "okuzena naloga caka lastnika");
    assert.ok((o.rokMs ?? 0) >= 150_000, "TinyFish tek traja do nekaj minut");
    const r = await o.izvedi({ naslov: "https://trgovina.si/", cilj: "poisci ceno" }, {} as never);
    assert.ok("ok" in r && r.ok && r.rezultat.includes("12,90 EUR"), JSON.stringify(r));
    assert.deepEqual(klici, [["https://trgovina.si/", "poisci ceno"]]);
  });
});
