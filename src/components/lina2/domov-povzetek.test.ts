/**
 * Domov po skici lastnika (20. 12. 2026): vrstica povzetka s PRAVIMI stevili, vrstica stanja pod pozdravom in naslednji dogodek.
 * Cista logika; izris je v domov.tsx. Komentarji brez sumnikov.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { delPozdrava } from "../../lib/lina/motivacija.ts";
import { cipiDomova, delPozdravaDomov, klicevDanes, naslednjiDogodek, vrsticaStanja } from "./domov-povzetek.ts";

// 20. 12. 2026 ob 10:00 v Ljubljani (UTC+1)
const ZDAJ = new Date(Date.UTC(2026, 11, 20, 9, 0));

test("klici danes: ljubljanski dan, brez vaj in brez pokvarjenih datumov", () => {
  const klici = [
    { updatedAt: "2026-12-20T08:30:00.000Z" },
    { updatedAt: "2026-12-19T23:30:00.000Z" }, // 00:30 v Ljubljani = danes
    { updatedAt: "2026-12-19T22:30:00.000Z" }, // 23:30 vceraj
    { updatedAt: "2026-12-20T08:40:00.000Z", vaja: true },
    { updatedAt: "ni datum" },
  ];
  assert.equal(klicevDanes(klici, ZDAJ), 2);
  assert.equal(klicevDanes([], ZDAJ), 0);
});

test("cipi: neznano stevilo ostane null (ni 0), stran samo, ce obstaja", () => {
  const c = cipiDomova({ klicev: 3, dogodkov: null, tekocih: 1, vnosov: null, strani: ["domov", "klic"] });
  assert.deepEqual(c.map((x) => [x.id, x.stevilo, x.stran]), [
    ["klici", 3, "klic"],
    ["dogodki", null, null], // koledarja ni v meniju tega nacina: cip ni povezava
    ["naloge", 1, "racunalnik"], // pogled Naloge je vedno veljavna stran (okvir-meni.ts SKRITE)
    ["vnos", null, null], // »caka nate« odpre kartico na Domovu, ne druge strani
  ]);
  assert.equal(cipiDomova({ klicev: 0, dogodkov: 2, tekocih: 0, vnosov: 0 })[1]!.stran, "koledar", "brez seznama strani so vse veljavne");
});

test("vrstica stanja: najprej kar caka lastnika, nato delo na Lininem zaslonu, sicer vprasanje brez trditve o zdravju", () => {
  assert.deepEqual(vrsticaStanja({ vnosov: 2, faza: "dela", cilj: "Uredi mapo" }), { kljuc: "domStanjeCaka", n: 2 });
  assert.deepEqual(vrsticaStanja({ vnosov: 0, faza: "dela", cilj: "Uredi mapo" }), { kljuc: "domStanjeDela", cilj: "Uredi mapo" });
  assert.deepEqual(vrsticaStanja({ vnosov: 0, faza: "dela" }), { kljuc: "domStanjeDelaBrez" });
  assert.deepEqual(vrsticaStanja({ vnosov: null, faza: "miruje" }), { kljuc: "domStanjeMirno" });
  assert.deepEqual(vrsticaStanja({ vnosov: 0, faza: "koncano" }), { kljuc: "domStanjeMirno" });
});

test("naslednji dogodek: prvi danasnji po trenutni uri; mimo ali brez ure = null", () => {
  const v = [
    { cas: "2026-12-20T09:00", naslov: "Mimo" },
    { cas: "2026-12-20T14:30", naslov: "Razvojni sestanek" },
    { cas: "2026-12-20T18:00", naslov: "Fitnes" },
    { cas: null, naslov: "Brez ure" },
  ];
  assert.deepEqual(naslednjiDogodek(v, "2026-12-20T10:00"), { cas: "2026-12-20T14:30", naslov: "Razvojni sestanek" });
  assert.equal(naslednjiDogodek(v, "2026-12-20T19:00"), null);
  assert.equal(naslednjiDogodek([], "2026-12-20T10:00"), null);
});

// motivacija.ts (vir ure za misel dneva) uvozi modul streznika (node:crypto), zato ga Domov v brskalniku ne sme uvoziti; ta preizkus
// drzi oba izracuna skupaj za vsako uro, pozimi in poleti.
test("pozdrav na Domovu: ista meja ur kot delPozdrava (motivacija.ts), po ljubljanski uri", () => {
  for (const [mesec, odmik] of [[10, 1], [6, 2]] as const) {
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 59]) {
        const t = new Date(Date.UTC(2026, mesec, 25, h - odmik, m));
        assert.equal(delPozdravaDomov(t), delPozdrava(t), `mesec ${mesec + 1}, ura ${h}:${m}`);
      }
    }
  }
  assert.equal(delPozdravaDomov(new Date(Date.UTC(2026, 10, 25, 3, 6))), "noc", "04:06 s posnetka lastnika 25. 11. 2026");
});

test("pregled delte 2: ura Domova se osvezuje (pozdrav, »Klici danes« in starost poste cez polnoc); napaka branja koledarja ni »0 dogodkov«", () => {
  // cez polnoc: isti klic je »danes« samo do konca dneva, zato mora `zdaj` teci
  const klic = [{ updatedAt: "2026-12-20T22:30:00.000Z" }];
  assert.equal(klicevDanes(klic, new Date("2026-12-20T22:45:00.000Z")), 1);
  assert.equal(klicevDanes(klic, new Date("2026-12-20T23:05:00.000Z")), 0, "00:05 v Ljubljani je nov dan");
  const domov = readFileSync(new URL("./domov.tsx", import.meta.url), "utf8");
  assert.match(domov, /setZdaj\(new Date\(\)\);\s*\n\s*return intervalVidno\(\(\) => setZdaj\(new Date\(\)\), 60_000\);/, "na minuto in ob vrnitvi v okno");
  // neznano stevilo dogodkov je null (izris »…«), ne 0
  assert.equal(cipiDomova({ klicev: 0, dogodkov: null, tekocih: 0, vnosov: 0, strani: undefined }).find((c) => c.id === "dogodki")?.stevilo, null);
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(pogovor, /catch\(\(\) => setZapisi\(\[\]\)\)/, "napaka branja ne sme postati prazen dan");
});
