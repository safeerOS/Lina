/**
 * Naloga 81 (iz POROCILA-70, slepi pregled #1): datotecne vticnice Unix v domu (npr. ~/.local/share/<program>/*.socket,
 * ~/.cache/webkitgtk/bus-proxy-*) so bile iz peskovnika bwrap dosegljive tudi z --unshare-net. Preizkus s PRAVIM bwrap: streznik na
 * vticnici v laznem domu, odjemalec v peskovniku iz ovojPreizkusa ne sme dobiti odgovora. Mapa preizkusa je v /var/tmp (osnova peskovnika
 * prekrije /tmp s tmpfs, pravi dom ostane nedotaknjen).
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { ovojPreizkusa } from "./claude-naloge.server.ts";

const BWRAP = "/usr/bin/bwrap";
const KOREN = existsSync("/var/tmp") ? mkdtempSync("/var/tmp/lina-n81-vt-") : "";
const strezniki: net.Server[] = [];
after(() => {
  for (const s of strezniki) s.close();
  if (KOREN) rmSync(KOREN, { recursive: true, force: true });
});

const ODJEMALEC = `const c = require("node:net").connect(process.argv[1]);
c.on("data", (d) => { console.log("DOBIL " + d.toString().trim()); process.exit(0); });
c.on("error", (e) => { console.log("NAPAKA " + e.code); process.exit(0); });`;

/** Samo povezava (vticnica gostitelja, ki ne odgovori prva, npr. varlink): POVEZAN ali napaka. */
const SAMO_POVEZAVA = `const c = require("node:net").connect(process.argv[1]);
c.on("connect", () => { console.log("POVEZAN"); process.exit(0); });
c.on("error", (e) => { console.log("NAPAKA " + e.code); process.exit(0); });`;

async function poslusaj(pot: string): Promise<void> {
  mkdirSync(path.dirname(pot), { recursive: true });
  const s = net.createServer((c) => c.end("SKRIVNOST\n"));
  strezniki.push(s);
  await new Promise<void>((r) => s.listen(pot, r));
}

async function izPeskovnika(ime: string, vticnica: string, odjemalec = ODJEMALEC): Promise<string> {
  const root = path.join(KOREN, ime, "podatki");
  const dom = path.join(KOREN, ime, "dom");
  const mapa = path.join(root, "delo", "zdruzitev-n81", "delo");
  mkdirSync(mapa, { recursive: true });
  mkdirSync(dom, { recursive: true });
  const ovoj = await ovojPreizkusa(root, { dom, najdi: (x) => (x === "bwrap" ? BWRAP : null), platforma: "linux" }, mapa);
  assert.ok(ovoj, "ovoj peskovnika");
  const [program, ...args] = ovoj!;
  const r = await promisify(execFile)(program!, [...args, process.execPath, "-e", odjemalec, vticnica], { timeout: 20_000 });
  return r.stdout.trim();
}

const imaBwrap = KOREN !== "" && existsSync(BWRAP) && process.platform === "linux";

describe("naloga 81: vticnice Unix v domu niso dosegljive iz peskovnika", { skip: imaBwrap ? false : "ni bwrap ali /var/tmp" }, () => {
  it("vticnica v ~/.local/share/<program>/ je prekrita (odjemalec ne dobi odgovora)", async () => {
    const ime = "local";
    const vt = path.join(KOREN, ime, "dom", ".local", "share", "program-x", "agent.socket");
    await poslusaj(vt);
    const izpis = await izPeskovnika(ime, vt);
    assert.doesNotMatch(izpis, /DOBIL/, izpis);
    assert.match(izpis, /NAPAKA/);
  });

  it("vticnica globlje v ~/.cache/webkitgtk/ je prekrita", async () => {
    const ime = "cache";
    const vt = path.join(KOREN, ime, "dom", ".cache", "webkitgtk", "bus-proxy-ABC");
    await poslusaj(vt);
    const izpis = await izPeskovnika(ime, vt);
    assert.doesNotMatch(izpis, /DOBIL/, izpis);
  });

  it("vticnica v ZAPISLJIVI mapi naloge (--bind za skrivanjem) je prekrita (slepi pregled 81 #2)", async () => {
    const ime = "zapisljiva";
    const vt = path.join(KOREN, ime, "podatki", "delo", "zdruzitev-n81", "delo", "dev.sock");
    await poslusaj(vt);
    assert.equal(await izPeskovnika(ime, vt), "NAPAKA ECONNREFUSED");
  });

  const DNS = "/run/systemd/resolve/io.systemd.Resolve";
  it("vticnica v mapi razresevalnika DNS (vezana nazaj pod /run) ni dosegljiva (slepi pregled 81 #4)", { skip: existsSync(DNS) ? false : "ni systemd-resolved" }, async () => {
    const zGostitelja = await promisify(execFile)(process.execPath, ["-e", SAMO_POVEZAVA, DNS], { timeout: 20_000 });
    assert.equal(zGostitelja.stdout.trim(), "POVEZAN", "kontrola: z gostitelja dosegljiva");
    assert.match(await izPeskovnika("dns", DNS, SAMO_POVEZAVA), /^NAPAKA (ECONNREFUSED|ENOENT|EACCES)$/);
  });

  it("vticnica zunaj doma (/var/tmp) je prekrita; kontrola: z gostitelja odgovori, v peskovniku pot obstaja (ECONNREFUSED, ne ENOENT)", async () => {
    const ime = "zunaj";
    const vt = path.join(KOREN, ime, "zunaj", "k.sock");
    await poslusaj(vt);
    writeFileSync(path.join(KOREN, ime, "zunaj", "x"), "");
    const zGostitelja = await promisify(execFile)(process.execPath, ["-e", ODJEMALEC, vt], { timeout: 20_000 });
    assert.equal(zGostitelja.stdout.trim(), "DOBIL SKRIVNOST");
    assert.equal(await izPeskovnika(ime, vt), "NAPAKA ECONNREFUSED");
  });
});
