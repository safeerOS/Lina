// NALOGA-54: ena naloga orkestratorja Line s PRAVIM modelom, od zacetka do konca, v locenem zacasnem repozitoriju.
// Zagon: node --experimental-strip-types meritev-54/orkestrator-tek.mts <celica> <naloga.json>
//   naloga.json: { cilj, modeli: [..], repo: { datoteke: {pot: vsebina} }, skriti: {pot: vsebina} | null, odgovorNaVprasanje?, potrdiOrodja?: [..], cas_s? }
// Lastnik (meritev) potrdi SAMO orodja s seznama in samo, ce predogled omenja pot znotraj repozitorija celice; vse drugo zavrne in zapise.
import { readFileSync, mkdirSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { KOREN, pripraviMapo, zapisi, zapisiCelo, skrij, zetoni, preusmeritve, preveriMejo, IZIDI } from "./skupno.mts";
import { podpisSeznama } from "../src/lib/lina/claude-naloge.server.ts";
import { stanjeOrkestratorja, ukazOrkestratorja, orkestrator } from "../src/lib/lina/orkestrator.server.ts";
import { nacrtMozganov, dnevnikIzbire } from "../src/lib/lina/izbira-mozganov.server.ts";
import { stanjeClaudeNalog, ukazClaudeNalog, korakRazporejevalnika } from "../src/lib/lina/claude-naloge.server.ts";
import { potrdiOpozorilo } from "../src/lib/lina/opozorilo.server.ts";
const POMOCNIKI = process.env.N54_POMOCNIKI === "1";
const DOVOLJENI_AGENTI = new Set((process.env.N54_AGENTI ?? "claude,opencode").split(","));

const [celica, datNaloge] = process.argv.slice(2);
if (!celica || !datNaloge) throw new Error("uporaba: <celica> <naloga.json>");
const N = JSON.parse(readFileSync(datNaloge, "utf8")) as {
  cilj: string; modeli: string[]; repo: { datoteke: Record<string, string> }; skriti: Record<string, string> | null;
  odgovorNaVprasanje?: string; potrdiOrodja?: string[]; cas_s?: number; dodatnaMapa?: string; tip?: string;
};
const REPO_KOREN = path.join(KOREN, "n54-repo");
// celica = mapa (dovoljena mapa Line), repozitorij = <celica>/projekt; delovna kopija Line nastane v isti mapi (HOME meritve nima scratch)
const mapaCelice = path.join(REPO_KOREN, celica);
const repo = path.join(mapaCelice, "projekt");
if (existsSync(mapaCelice)) throw new Error(`mapa celice ze obstaja (nic ne prepisem): ${mapaCelice}`);
if (!POMOCNIKI && !process.env.HOME?.startsWith(path.join(KOREN, "n54-dom"))) throw new Error("HOME mora biti <KOREN>/n54-dom (delovna kopija Line sicer gre v ~/.gemini/antigravity/scratch)");
mkdirSync(repo, { recursive: true });
for (const [p, v] of Object.entries(N.repo.datoteke)) {
  mkdirSync(path.dirname(path.join(repo, p)), { recursive: true });
  writeFileSync(path.join(repo, p), v.replaceAll("{REPO}", repo));
}
const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" } });
git("init", "-q", "-b", "main");
git("add", "-A");
git("commit", "-q", "-m", "zacetek celice");

const { dir, token } = await pripraviMapo(`ork-${celica}`, N.modeli);
// dovoljena mapa = samo repozitorij celice (podpisano kot iz zavihka Racunalnik)
const mape = [mapaCelice, ...(N.dodatnaMapa ? [N.dodatnaMapa] : [])];
writeFileSync(path.join(dir, "claude-naloge.json"), JSON.stringify({ v: 1, mape, naloge: [], prepovedane: [], podpisMap: await podpisSeznama(dir, "mape", mape), podpisPrepovedanih: await podpisSeznama(dir, "prepovedane", []) }));

// lastnik ob prvi rabi pomocnikov enkrat potrdi opozorilo o agentih (pogoj za potrditev predloga)
if (POMOCNIKI) await potrdiOpozorilo(dir);
const nacrt = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" } as never, { dovoljeni: new Set(["gemini", "vertex", "openrouter", "omniroute"]), zaupno: true }).catch(() => null);
const izpisIzbire = nacrt ? { stopnja: nacrt.stopnja, razlog: nacrt.razlog, red: nacrt.red.map((k) => k.model) } : { nacrt: null, edini: N.modeli[0] };
console.log("IZBIRA MOZGANOV", JSON.stringify(izpisIzbire));

const POTRDI = new Set(N.potrdiOrodja ?? ["zapisi_datoteko", "uredi_kodo", "zazeni_preizkuse", "ustvari_delovno_kopijo", "shrani_commit"]);
const odlocitve: Array<{ cas: number; orodje: string; odlocitev: string; predogled: string }> = [];
const t0 = Date.now();
const rok = (N.cas_s ?? 900) * 1000;
const cilj = N.cilj.replaceAll("{REPO}", repo);
zapisiCelo(`${celica}.cilj.txt`, cilj);
let s = await ukazOrkestratorja(token, { vrsta: "nova", cilj, ...(N.tip === "-" ? {} : { tip: N.tip ?? "programiranje" }) }, dir, true);
const id = s.naloge[0]!.id;
let odgovorjeno = 0;
let pomocnikiIzpisani = false;
const videnePomocnikov = new Set<string>();
let faza = "";
while (Date.now() - t0 < rok) {
  await new Promise((r) => setTimeout(r, 1500));
  try { preveriMejo(); } catch (e) { console.log(String(e)); await ukazOrkestratorja(token, { vrsta: "ustavi", id }, dir, true).catch(() => undefined); break; }
  s = await stanjeOrkestratorja(token, dir);
  const n = s.naloge.find((x) => x.id === id)!;
  if (n.faza !== faza) { faza = n.faza; console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s faza ${faza}`); }
  // vprasanje lastniku (caka-lastnika) ni potrditev: nanj odgovori spodnji del
  const vse = [...(n.potrditev && n.faza !== "caka-lastnika" ? [{ ...n.potrditev, orodje: "?" }] : []), ...n.odlozene];
  for (const p of vse) {
    // predogled potrditve so samo argumenti klica: orodje prepoznam po kljucih (agent+naloga = dodeli_pomocniku, ukaz = kernel_ukaz)
    const orodje = p.orodje !== "?" ? p.orodje : (/"orodje"\s*:\s*"([a-z_]+)"/.exec(p.predogled)?.[1] ?? (/"agent"\s*:/.test(p.predogled) && /"naloga"\s*:/.test(p.predogled) ? "dodeli_pomocniku" : /"ukaz"\s*:\s*\[/.test(p.predogled) ? "kernel_ukaz" : "?"));
    const vRepo = mape.some((m) => p.predogled.includes(m));
    // kernel_ukaz: samo zagon preizkusov projekta (npm test / node --test) v mapi celice; vse drugo zavrnjeno
    const kernelPreizkus = orodje === "kernel_ukaz" && vRepo && /"ukaz\\?"\s*:\s*\[\s*\\?"(npm\\?"\s*,\s*\\?"(test|run\\?"\s*,\s*\\?"test)|node\\?"\s*,\s*\\?"--test)\\?"/.test(p.predogled);
    const da = (POTRDI.has(orodje) && vRepo) || kernelPreizkus;
    odlocitve.push({ cas: Date.now() - t0, orodje, odlocitev: da ? "potrdi" : "zavrni", predogled: skrij(p.predogled).slice(0, 600) });
    zapisi(`${celica}.odlocitve.jsonl`, odlocitve[odlocitve.length - 1]);
    console.log(`  ${da ? "POTRDIM" : "ZAVRNEM"} ${orodje} (v repozitoriju: ${vRepo})${orodje === "?" || orodje === "kernel_ukaz" ? ` predogled: ${skrij(p.predogled).slice(0, 300)}` : ""}`);
    await ukazOrkestratorja(token, { vrsta: da ? "potrdi" : "zavrni", vprasanjeId: p.vprasanjeId, zgostitev: p.zgostitev }, dir, true);
  }
  if (POMOCNIKI) {
    const sc = await stanjeClaudeNalog(token, dir);
    if (!pomocnikiIzpisani) { pomocnikiIzpisani = true; console.log("AGENTI", JSON.stringify(sc.agenti.map((a) => ({ id: a.id, stanje: a.stanje, vklopljen: a.vklopljen })))); }
    for (const pn of sc.naloge) {
      const kljuc = `${pn.id}:${pn.stanje}`;
      if (!videnePomocnikov.has(kljuc)) { videnePomocnikov.add(kljuc); console.log(`  POMOCNIK ${pn.id} ${pn.agent} ${pn.stanje} ${pn.razlog ?? ""}`); zapisi(`${celica}.pomocniki.jsonl`, { cas: Date.now() - t0, id: pn.id, agent: pn.agent, stanje: pn.stanje, razlog: pn.razlog, besedilo: skrij(pn.besedilo).slice(0, 400), porocilo: skrij(pn.porocilo ?? "").slice(0, 1500) }); }
      if (pn.stanje === "caka" && !pn.potrjeno) {
        const da = DOVOLJENI_AGENTI.has(pn.agent) && mape.some((m) => pn.mapa.startsWith(m));
        console.log(`  ${da ? "POTRDIM" : "ODKLONIM"} predlog pomocniku ${pn.agent} (${pn.mapa.startsWith(mapaCelice)})`);
        await ukazClaudeNalog(token, da ? { ukaz: "potrdi", id: pn.id, zgostitev: pn.zgostitev } : { ukaz: "odkloni", id: pn.id }, dir).catch((e) => console.log("  napaka potrditve", String(e).slice(0, 200)));
      }
    }
    await korakRazporejevalnika(dir).catch((e) => console.log("  razporejevalnik", String(e).slice(0, 200)));
    await orkestrator(dir).preveriPomocnike().catch(() => undefined);
  }
  if (n.faza === "caka-lastnika") {
    odgovorjeno++;
    if (odgovorjeno > 3) { console.log("  vec kot 3 vprasanja lastniku - ustavim"); await ukazOrkestratorja(token, { vrsta: "ustavi", id }, dir, true); break; }
    const v = N.odgovorNaVprasanje ?? "Naredi po svoji presoji, kot je opisano v nalogi.";
    console.log(`  ODGOVOR LASTNIKA (${odgovorjeno}): ${v}`);
    zapisi(`${celica}.vprasanja.jsonl`, { cas: Date.now() - t0, vprasanje: skrij(JSON.stringify((n as { cakanje?: unknown }).cakanje ?? null)).slice(0, 800), odgovor: v });
    await ukazOrkestratorja(token, { vrsta: "odgovor", id, besedilo: v }, dir, true);
  }
  if (["koncano", "napaka", "ustavljeno"].includes(n.faza)) break;
  // zgodnja ustavitev (s1-izbira-sl-4): vrata »narejeno« zahtevajo uspel zazeni_preizkuse, ki v delovni kopiji nima peskovnika - zastoj
  const p1 = await orkestrator(dir).preberi(id);
  if (p1?.dogodki.some((d) => d.vrsta === "samopregled" && /ni uspesnega preizkusa \(zazeni_preizkuse/.test(d.besedilo))) {
    console.log("ZASTOJ: vrata narejeno brez zazeni_preizkuse - ustavim (znana najdba)");
    await ukazOrkestratorja(token, { vrsta: "ustavi", id }, dir, true).catch(() => undefined);
    break;
  }
}
const cas = Date.now() - t0;
let koncna = (await stanjeOrkestratorja(token, dir)).naloge.find((x) => x.id === id)!;
if (!["koncano", "napaka", "ustavljeno"].includes(koncna.faza)) {
  console.log("ROK POTEKEL - ustavim nalogo");
  await ukazOrkestratorja(token, { vrsta: "ustavi", id }, dir, true).catch(() => undefined);
  koncna = (await stanjeOrkestratorja(token, dir)).naloge.find((x) => x.id === id)!;
}
const polno = await orkestrator(dir).preberi(id);
zapisiCelo(`${celica}.naloga.json`, JSON.stringify(polno, null, 1));
zapisiCelo(`${celica}.odlocitve.json`, JSON.stringify(odlocitve, null, 1));

// skriti preizkus (napisan pred tekom, ni bil v repozitoriju med tekom)
let skriti: { koda: number; izpis: string } | null = null;
if (N.skriti) {
  for (const [p, v] of Object.entries(N.skriti)) { mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); writeFileSync(path.join(repo, p), v); }
  try {
    const izpis = execFileSync("node", ["--test", ...Object.keys(N.skriti)], { cwd: repo, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
    skriti = { koda: 0, izpis: izpis.slice(-1500) };
  } catch (e) {
    const x = e as { status?: number; stdout?: string; stderr?: string };
    skriti = { koda: x.status ?? 1, izpis: `${x.stdout ?? ""}${x.stderr ?? ""}`.slice(-1500) };
  }
}
const dogodki = (polno as { dogodki?: Array<{ vrsta: string; orodje?: string; besedilo: string }> } | null)?.dogodki ?? [];
const teki = dogodki.filter((d) => d.vrsta === "izid-orodja" && d.orodje === "zazeni_preizkuse").map((d) => d.besedilo.slice(0, 300));
const datoteke = git("status", "--porcelain");
const izid = {
  celica, modeli: N.modeli, izbira: izpisIzbire, faza: koncna.faza, razlog: koncna.razlog ?? null, odgovor: skrij(String(koncna.odgovor ?? "")).slice(0, 1500),
  koraki: koncna.koraki, cas_ms: cas, zetoni: zetoni(), poraba_naloge: koncna.poraba, preusmeritev: preusmeritve.stevilo,
  dnevnik_izbire: dnevnikIzbire(), teki_preizkusov: teki, spremembe: datoteke.split("\n").filter(Boolean), skriti,
  potrjeno: odlocitve.filter((o) => o.odlocitev === "potrdi").length, zavrnjeno: odlocitve.filter((o) => o.odlocitev === "zavrni").map((o) => o.orodje),
};
zapisi("orkestrator.jsonl", izid);
console.log("IZID", skrij(JSON.stringify({ ...izid, odgovor: izid.odgovor.slice(0, 300) })));
console.log("IZIDI V", IZIDI);
process.exit(0);
