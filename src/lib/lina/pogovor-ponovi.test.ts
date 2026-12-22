/** F4: ponovno generiranje in urejanje zadnjega sporocila: umik brez izgube, zavrnitve ob podvojenem ucinku. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { writeJson } from "./store.server.ts";
import { DATOTEKA_ZAVRZENO, pripraviPonovitev } from "./pogovor-ponovi.server.ts";

const s = (vloga: "lastnik" | "lina", besedilo: string, cas: string, dod: object = {}) => ({ vloga, besedilo, cas, ...dod });
const zacetek = async () => { const dir = await mkdtemp(path.join(os.tmpdir(), "lina-ponovi-")); return { dir, token: await setupOwner("geslo-ponovi-1234", dir) }; };

describe("F4: ponovitev zadnje izmenjave", () => {
  it("umakne zadnje vprasanje in odgovor v zavrzeno, zgodovina pred njima ostane; novo besedilo ga nadomesti", async () => {
    const { dir, token } = await zacetek();
    try {
      await writeJson(dir, "asistent.json", [s("lastnik", "prvo", "2026-12-13T09:00:00.000Z"), s("lina", "odg1", "2026-12-13T09:00:05.000Z"), s("lastnik", "drugo", "2026-12-13T09:01:00.000Z"), s("lina", "odg2", "2026-12-13T09:01:05.000Z")]);
      const r1 = await pripraviPonovitev(token, dir);
      assert.equal(r1.ok, true);
      if (!r1.ok) return;
      assert.equal(r1.besedilo, "drugo");
      assert.deepEqual(r1.zgodovina.map((x) => x.besedilo), ["prvo", "odg1"]);
      const zavrzeno = (await readFile(path.join(dir, DATOTEKA_ZAVRZENO), "utf8")).trim().split("\n").map((l) => JSON.parse(l).besedilo);
      assert.deepEqual(zavrzeno, ["drugo", "odg2"], "nic ni izgubljeno");
      const r2 = await pripraviPonovitev(token, dir, "  popravljeno prvo  ");
      assert.equal(r2.ok && r2.besedilo, "popravljeno prvo");
      assert.deepEqual(r2.ok && r2.zgodovina, []);
    } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });

  it("zavrne: priponke, odgovor caka potrditev, prazno besedilo, ni sporocila; nic se ne spremeni", async () => {
    const { dir, token } = await zacetek();
    try {
      assert.equal((await pripraviPonovitev(token, dir)).ok, false);
      const zg = [s("lastnik", "poglej\n📎 a.pdf", "2026-12-13T09:00:00.000Z"), s("lina", "ok", "2026-12-13T09:00:05.000Z")];
      await writeJson(dir, "asistent.json", zg);
      const a = await pripraviPonovitev(token, dir);
      assert.deepEqual(!a.ok && a.razlog, "priponke");
      await writeJson(dir, "asistent.json", [s("lastnik", "naredi", "2026-12-13T09:00:00.000Z"), s("lina", "Potrdite", "2026-12-13T09:00:05.000Z", { cakaPotrditev: true })]);
      assert.deepEqual((await pripraviPonovitev(token, dir) as { razlog?: string }).razlog, "caka-potrditev");
      await writeJson(dir, "asistent.json", [s("lastnik", "vprasanje", "2026-12-13T09:00:00.000Z")]);
      assert.deepEqual((await pripraviPonovitev(token, dir, "   ") as { razlog?: string }).razlog, "prazno");
    } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });

  it("zavrne razveljavitev (stavek in odgovor na Linino ponudbo): ponovitev bi lahko razveljavila se eno dejanje; drugo sporocilo za ponudbo se ponovi", async () => {
    const { dir, token } = await zacetek();
    try {
      const [sl, en] = ["Pred tem sem zapisala: /p/a.txt (1. 1.). Ali naj to razveljavim? Odgovorite »da«.", "Before that I wrote: /p/a.txt (Jan 1). Shall I undo this? Reply \"yes\"."];
      for (const [vprasanje, zadnje, razlog] of [
        ["", "Razveljavi zadnje.", "razveljavitev"], ["", "undo last file move", "razveljavitev"], [sl, "Da.", "razveljavitev"], [sl, "ne", "razveljavitev"], [en, "yes", "razveljavitev"],
        [sl, "dodaj AAPL 10 v moje naložbe", ""], [sl, "nadaljuj", ""], ["Ali naj odprem stran?", "da", ""],
      ] as const) {
        const zg = [s("lastnik", "prej", "2026-12-13T09:00:00.000Z"), s("lina", vprasanje || "V redu.", "2026-12-13T09:00:05.000Z"),
          s("lastnik", zadnje, "2026-12-13T09:01:00.000Z"), s("lina", "Razveljavljeno.", "2026-12-13T09:01:05.000Z"), s("lina", "Naloga je končana.", "2026-12-13T09:02:00.000Z")];
        await writeJson(dir, "asistent.json", zg);
        const r = await pripraviPonovitev(token, dir);
        assert.deepEqual([r.ok ? "" : r.razlog, r.zgodovina.length], [razlog, razlog ? zg.length : 2], `${vprasanje} ${zadnje}`);
      }
      // vmesnik pove pravi razlog
      assert.match(await readFile(path.join(import.meta.dirname, "../../components/lina2/pogovor.tsx"), "utf8"), /r\.razlog === "razveljavitev" \? "pogovorPonoviRazveljavitev"/);
    } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });

  it("zavrne, ce je od sporocila nastala naloga orkestratorja (ponovitev bi jo podvojila)", async () => {
    const { dir, token } = await zacetek();
    const staroDom = process.env.HOME; process.env.HOME = dir;
    try {
      const { orkestrator } = await import("./orkestrator.server.ts");
      const ork = orkestrator(dir);
      const cas = new Date(Date.now() - 60_000).toISOString();
      await writeJson(dir, "asistent.json", [s("lastnik", "naredi nalogo", cas), s("lina", "Zagnano.", cas)]);
      const orig = ork.seznam.bind(ork);
      (ork as { seznam: typeof ork.seznam }).seznam = async () => [{ zacetek: new Date().toISOString() } as never];
      const r = await pripraviPonovitev(token, dir);
      (ork as { seznam: typeof ork.seznam }).seznam = orig;
      assert.deepEqual(!r.ok && r.razlog, "naloga-nastala");
      assert.equal(r.zgodovina.length, 2, "zgodovina nedotaknjena");
    } finally { process.env.HOME = staroDom; await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });
});
