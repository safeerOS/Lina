/**
 * Naloga 97d/9 (zunanji pregled: »drugi hkratni klic dobi zasedeno in se zapre«): kaj drugi klicatelj SLISI na poti Twilio.
 * Gather: napoved »Linija je trenutno zasedena ...« z razkritjem UI, nato <Hangup/>; prvi klic tece naprej.
 * Live: med preverbo zasedenosti in zasedbo linije sta await (glas, posnetek pozdrava) - dva hkratna /incoming ne smeta oba dobiti <Connect>.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { stalniStavki } from "./glas.ts";
import { nastaviSintezoZaPreizkus, pocakajDnevnikGlasu, pocakajGlas, pripraviStalne, pripravljeniKljuci, ustaviCiscenjeZvoka } from "./glas.server.ts";
import { t } from "./besedila.ts";
import { zRazkritjem } from "./povzetek.ts";
import { defaultPravila, loadPravila } from "./pravila.server.ts";
import { writeJson } from "./store.server.ts";
import type { Catalog } from "./types.ts";
import { handleVoiceRequest, klicTeceZdaj } from "./voice.server.ts";

process.env.LINA_LLM = "0";
const KOREN = mkdtempSync(path.join(tmpdir(), "lina-97d-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const dirs: string[] = [];
afterEach(async () => {
  nastaviSintezoZaPreizkus(null);
  delete process.env.TWILIO_AUTH_TOKEN;
  while (dirs.length) {
    const dir = dirs.pop() as string;
    await pocakajGlas(dir);
    await pocakajDnevnikGlasu(dir);
    ustaviCiscenjeZvoka(dir);
  }
});

const katalog: Catalog = {
  company: { name: "Podjetje Primer", trade: "", phone: "+386 1 555 09 00", address: "", hours: "", about: "" },
  materials: [],
  products: [],
  zapiski: [],
  znanje: "Delamo mize.",
};

async function nov(pravila: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  dirs.push(dir);
  await writeJson(dir, "line.json", { open: true, catalog: katalog, updatedAt: null });
  await writeJson(dir, "pravila.json", { ...defaultPravila(), prevzem: "vsi", ...pravila });
  return dir;
}

async function klic(dir: string, pot: string, params: Record<string, string>): Promise<string> {
  process.env.TWILIO_AUTH_TOKEN = "zeton-preizkusa";
  const url = `https://lina.primer${pot}`;
  const podpis = createHmac("sha1", "zeton-preizkusa").update(Object.keys(params).sort().reduce((a, k) => a + k + params[k], url)).digest("base64");
  const r = await handleVoiceRequest(
    new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": podpis }, body: new URLSearchParams(params).toString() }),
    dir,
  );
  return r.text();
}

const ZASEDENO = /Linija je trenutno zasedena\. Pokličite, prosim, čez nekaj minut\./;

describe("naloga 97d/9: drugi hkratni klic", () => {
  it("Gather: drugi klicatelj slisi razkritje UI in napoved zasedenosti, nato konec; prvi klic tece naprej", async () => {
    const dir = await nov({});
    const a = await klic(dir, "/api/voice/incoming", { CallSid: "CA-97D-A", From: "+38640000001" });
    assert.doesNotMatch(a, ZASEDENO);
    const b = await klic(dir, "/api/voice/incoming", { CallSid: "CA-97D-B", From: "+38640000002" });
    // brez posnetkov rezerva <Say> (nikoli tiho), razkritje UI pred napovedjo
    const govor = /<Say[^>]*>([^<]+)<\/Say>/.exec(b)?.[1] ?? "";
    assert.match(govor, ZASEDENO, b);
    assert.match(govor.split(/(?<=[.!?])\s/)[0] ?? "", /umetn/i, "razkritje UI je prvi stavek");
    assert.match(b, /<Hangup\/><\/Response>$/);
    assert.doesNotMatch(b, /<Gather|<Dial|<Connect/);
    // 97d/8: nadgradnja OmniRoute caka konec klica - zapis brez osvezitve 120 s ne steje (izgubljen konec klica)
    assert.equal(klicTeceZdaj(dir), true);
    assert.equal(klicTeceZdaj(dir, Date.now() + 121_000), false);
    const a2 = await klic(dir, "/api/voice/turn?obr=1", { CallSid: "CA-97D-A", From: "+38640000001", SpeechResult: "Rad bi naročil mizo." });
    assert.doesNotMatch(a2, ZASEDENO, "prvi klic ne dobi zasedenosti");
  });

  it("Live: dva hkratna /incoming - natanko en <Connect>, drugi slisi zasedenost in konec", async () => {
    const dir = await nov({ naPot: "live" });
    await writeJson(dir, "kljuci.json", { provider: "vertex", model: "m", project: "izmisljen-projekt" }); // pot Live zahteva mozgane Vertex
    nastaviSintezoZaPreizkus(async () => Buffer.alloc(4800));
    // posnetek pozdrava z razkritjem mora biti pripravljen (sicer klic ostane na poti Gather)
    await pripraviStalne(dir, stalniStavki(await loadPravila(dir), katalog.company.name, katalog));
    const [a, b] = await Promise.all([
      klic(dir, "/api/voice/incoming", { CallSid: "CA-97D-LA", From: "+38640000001" }),
      klic(dir, "/api/voice/incoming", { CallSid: "CA-97D-LB", From: "+38640000002" }),
    ]);
    const connect = [a, b].filter((x) => /<Connect>/.test(x));
    assert.equal(connect.length, 1, `en klic na Live, drugi zasedeno:\nA: ${a}\nB: ${b}`);
    const drugi = connect[0] === a ? b : a;
    // 97e #5 (CodeRabbit): drugi slisi PRAV razkritje UI in napoved zasedenosti (ne kakrsno koli opravicilo), nato konec
    const besedilo = zRazkritjem(await loadPravila(dir), t("linijaZasedena"));
    assert.match(besedilo, ZASEDENO);
    // slepi pregled 97e P6: posnetki so v tem preizkusu pripravljeni (pripraviStalne), zato je pot <Play> obvezna - brez veje, ki bi tiho izbrala <Say>
    const kljuci = await pripravljeniKljuci(besedilo, dir);
    assert.ok(kljuci && kljuci.length > 0, "napoved zasedenosti mora biti med pripravljenimi posnetki");
    const predvajano = [...drugi.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1]!);
    assert.equal(predvajano.length, kljuci.length, drugi);
    kljuci.forEach((k, i) => assert.ok(predvajano[i]!.includes(k), `posnetek ${i + 1} ni del napovedi zasedenosti: ${predvajano[i]}`));
    assert.match(drugi, /<Hangup\/><\/Response>$/);
  });

  it("naPot live, glas je, mozgani pa niso Vertex: klic ostane na poti Gather (most Live bi ga zavrnil z opravicilom)", async () => {
    const dir = await nov({ naPot: "live" });
    await writeJson(dir, "kljuci.json", { provider: "nvidia", model: "qwen/qwen4-35b-a3b" });
    nastaviSintezoZaPreizkus(async () => Buffer.alloc(4800));
    await pripraviStalne(dir, stalniStavki(await loadPravila(dir), katalog.company.name, katalog));
    const x = await klic(dir, "/api/voice/incoming", { CallSid: "CA-97D-NV", From: "+38640000003" });
    assert.doesNotMatch(x, /<Connect>/);
    assert.match(x, /<Gather/);
  });
});
