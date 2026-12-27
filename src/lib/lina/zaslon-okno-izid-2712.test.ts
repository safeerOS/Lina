/**
 * Lastnik 27. 12. 2026 (potrditve na obeh napravah), tocka C: ko okno racunalnika odgovori na vprasanje zanke zaslona, telefonsko vprasanje
 * v shrambi in dnevniku odlocitev nosi RESNICNI izid in napravo (»dovoli«/»okno«), ne »zavrni/preklic«. S pravo zanko (lazni so okno, model, klik).
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { naVprasanja, stanjeVprasanjZaRoot, type DogodekVprasanja } from "./vprasanja-agentov.server.ts";
import { DNEVNIK_ODLOCITEV } from "./vprasanja-agentov.ts";
import { poveziZaslonSTelefonom, type StanjeZaslona, type VmesnikZanke } from "./zaslon-telefon.server.ts";

type PravaZanka = VmesnikZanke & { zankaZa: (root: string, odv: unknown) => { stanje: () => StanjeZaslona; tek: Promise<void> } };
const zanka = (await import("./zanka-zaslona.server.ts")) as unknown as PravaZanka;
const DREVO = { okno: "Pismo", kljuc: "101", elementi: [{ id: "g", vloga: "push button", ime: "Pošlji", obseg: null, polje: false, klik: true }] };

async function sPravoZanko(odgovor: "dovoli" | "zavrni", ustavi = false): Promise<{ id: string; stanje: string; kdo: string | null; dnevnik: Array<[string, string]>; dogodki: DogodekVprasanja[]; izvedeno: number }> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-zoi-"));
  const izvedeno: unknown[] = [];
  const dogodki: DogodekVprasanja[] = [];
  let i = 0;
  const z = zanka.zankaZa(root, {
    beriDrevo: async () => ({ ...DREVO, elementi: [...DREVO.elementi, { id: "s", vloga: "label", ime: `Stanje ${izvedeno.length}`, obseg: null, polje: false }] }),
    model: async () => (i++ === 0 ? "[[korak: klik 1]]" : "[[korak: konec 2 | Narejeno.]]"),
    izvedi: async (k: unknown) => (izvedeno.push(k), { ok: true, opis: "ok" }),
    nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
    premor: async () => undefined,
  });
  const odjavi = naVprasanja(root, (d) => void dogodki.push(d));
  const odklopi = poveziZaslonSTelefonom(root, { naZanko: zanka.naZanko, ukazZanke: zanka.ukazZanke, predogledZanke: zanka.predogledZanke });
  const dokler = async (pogoj: () => unknown, kaj: string) => {
    for (let n = 0; n < 800; n++) {
      if (pogoj()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail(`${kaj}; faza ${z.stanje().faza}`);
  };
  const vsa = () => stanjeVprasanjZaRoot(root).vprasanja;
  try {
    await zanka.ukazZanke(root, { vrsta: "cilj", besedilo: "Pošlji pismo", kdo: "okno" });
    await dokler(() => vsa().some((v) => v.stanje === "caka"), "vprasanje v shrambi");
    const id = vsa().find((v) => v.stanje === "caka")!.id;
    const izid = ustavi ? await zanka.ukazZanke(root, { vrsta: "ustavi", kdo: "okno" }) : await zanka.ukazZanke(root, { vrsta: "odgovor", odgovor, zeton: z.stanje().vprasanje!.zeton, kdo: "okno" });
    assert.equal(izid.izid, "sprejeto");
    await dokler(() => vsa().find((v) => v.id === id)?.stanje !== "caka", "vprasanje se zapre");
    await dokler(() => ["koncano", "ustavljeno"].includes(z.stanje().faza), "naloga se konca");
    await new Promise((r) => setTimeout(r, 30));
    const v = vsa().find((x) => x.id === id)!;
    const dnevnik = (await readFile(path.join(root, DNEVNIK_ODLOCITEV), "utf8")).split("\n").filter(Boolean).map((x) => JSON.parse(x) as { id: string; odlocitev: string; kdo: string }).filter((x) => x.id === id).map((x) => [x.odlocitev, x.kdo] as [string, string]);
    return { id, stanje: v.stanje, kdo: v.kdo, dnevnik, dogodki, izvedeno: izvedeno.length };
  } finally {
    await zanka.ukazZanke(root, { vrsta: "ustavi", kdo: "okno" });
    odklopi();
    odjavi();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

test("C: okno DOVOLI -> shramba, dnevnik in dogodek povedo »dovoli« in »okno«; korak izveden natanko enkrat", async () => {
  const r = await sPravoZanko("dovoli");
  assert.deepEqual([r.stanje, r.kdo], ["dovoljeno", "okno"]);
  assert.deepEqual(r.dnevnik, [["dovoli", "okno"]]);
  assert.deepEqual(r.dogodki.filter((d) => d.vrsta === "zaprto" && d.id === r.id).map((d) => d.vrsta === "zaprto" && [d.izid, d.kdo]), [["dovoljeno", "okno"]]);
  assert.equal(r.izvedeno, 1);
});

test("C: okno ZAVRNE -> »zavrni« in »okno«; korak ni izveden", async () => {
  const r = await sPravoZanko("zavrni");
  assert.deepEqual([r.stanje, r.kdo], ["zavrnjeno", "okno"]);
  assert.deepEqual(r.dnevnik, [["zavrni", "okno"]]);
  assert.equal(r.izvedeno, 0);
});

test("C: ustavitev brez odgovora ostane »zavrni/preklic« (brez dokaza nikoli »dovoli«)", async () => {
  const r = await sPravoZanko("dovoli", true);
  assert.deepEqual([r.stanje, r.dnevnik], ["zavrnjeno", [["zavrni", r.kdo]]]);
  assert.ok(r.kdo === "preklic" || r.kdo === "konec", String(r.kdo));
  assert.equal(r.izvedeno, 0);
});
