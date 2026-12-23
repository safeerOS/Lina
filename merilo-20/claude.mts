/**
 * Program »claude«, kot ga v peskovniku merila najde Lina (~/.local/bin). Zapise vsak klic modela. Lazni model odgovori po poteku naloge
 * (lazni-model.ts), pravi pa vprasanje preda po vticnici zaganjalniku zunaj peskovnika, ki poklice lastnikov prijavljeni CLI. Pri pravem
 * modelu je to edina datoteka merila, ki ostane v peskovniku: pravih odgovorov ne sme vsebovati.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import type { Model } from "./peskovnik.ts";

const MAPA = "/tmp/m";
const n = JSON.parse(readFileSync(`${MAPA}/model.json`, "utf8")) as Model;
const vhod = readFileSync(0, "utf8");
const id = `${process.pid}-${Date.now()}`;
const args = process.argv.slice(2);
const razlicica = args.join() === "--version"; // Lina preveri, ali program dela: to ni klic modela
const zapisi = (v: object) => { if (!razlicica) appendFileSync(`${MAPA}/klici.jsonl`, `${JSON.stringify({ id, ...v })}\n`); };
zapisi({ zacetek: Date.now() });
let izid: { koda: number; izhod: string; napaka: string };
if (n.vrsta === "lazni") izid = { koda: 0, izhod: razlicica ? "2.1.0 (lazni model merila)" : (await import("./lazni-model.ts")).odgovori(n.naloga, vhod, n.pokvari), napaka: "" };
else {
  izid = await new Promise((r) => {
    const kosi: Buffer[] = [];
    const s = connect(`${MAPA}/most.sock`);
    s.on("data", (d: Buffer) => kosi.push(d));
    s.on("error", (e) => r({ koda: 1, izhod: "", napaka: `most do svetovalca: ${e.message}` }));
    s.on("close", () => { try { r(JSON.parse(Buffer.concat(kosi).toString("utf8"))); } catch { r({ koda: 1, izhod: "", napaka: "most do svetovalca je vrnil neveljaven odgovor" }); } });
    s.end(JSON.stringify({ args, vhod }));
  });
}
zapisi({ konec: Date.now() });
appendFileSync(`${MAPA}/model.txt`, `===== KLIC ${id} ${args.join(" ")}\n${vhod}\n===== ODGOVOR (koda ${izid.koda}) ${izid.napaka}\n${izid.izhod}\n`);
process.stderr.write(izid.napaka);
process.stdout.write(izid.izhod, () => process.exit(izid.koda));
