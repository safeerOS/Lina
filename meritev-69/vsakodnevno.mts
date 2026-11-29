// NALOGA-54: vsakodnevne naloge - ena roka x jezik na proces (PROTOKOL.md).
// Zagon: node --experimental-strip-types meritev-54/vsakodnevno.mts <A|B|C> <sl|en> [id,id,...] [oznaka]
// A = sibek brez (goli callProvider), B = sibek z Lino (asistentPogovor), C = mocan z Lino. Vsaka naloga svoja mapa podatkov.
import { pripraviMapo, zapisi, zetoni, skrij, preusmeritve, preveriMejo, SIBEK, MOCAN } from "./skupno.mts";
import { nalogeDan } from "./naloge-dan.mts";
import { asistentPogovor, casLjubljana } from "../src/lib/lina/asistent-pogovor.server.ts";
import { zapisiIzmenjavo } from "../src/lib/lina/spomin-pogovor.server.ts";
import { savePravila } from "../src/lib/lina/pravila.server.ts";
import { shraniIzbiroJezika } from "../src/lib/lina/jezik.server.ts";
import { koledarBeri } from "../src/lib/lina/koledar.server.ts";
import { pogovorBrain } from "../src/lib/lina/keys.server.ts";
import { callProvider } from "../src/lib/lina/providers.ts";
import { zabeleziPopravek, shraniKandidata } from "../src/lib/lina/ucenje-popravkov.server.ts";

const [roka, jezik, izbor, oznaka = ""] = process.argv.slice(2) as ["A" | "B" | "C", "sl" | "en", string | undefined, string | undefined];
if (!["A", "B", "C"].includes(roka) || !["sl", "en"].includes(jezik)) throw new Error("uporaba: <A|B|C> <sl|en> [id,...] [oznaka]");
const model = roka === "C" ? MOCAN : SIBEK;
const zdaj = new Date();
const naloge = nalogeDan(zdaj).filter((n) => (izbor && izbor !== "-" ? izbor.split(",").includes(n.id) : n.id.startsWith("d")));
const dan = new Date(zdaj.getTime() - 3 * 86_400_000);

for (const n of naloge) {
  preveriMejo();
  const celica = `dan-${roka}-${jezik}-${n.id}${oznaka ? `-${oznaka}` : ""}`;
  const { dir, token } = await pripraviMapo(celica, [model]);
  const besedilo = jezik === "sl" ? n.sl : n.en;
  if (jezik === "en") await shraniIzbiroJezika("en", token, dir);
  if (roka !== "A") {
    for (const [l, li] of (jezik === "sl" ? n.spomin : n.spominEn ?? n.spomin) ?? []) await zapisiIzmenjavo(dir, l, li, dan);
    const nav = jezik === "sl" ? n.navodila : n.navodilaEn ?? n.navodila;
    if (nav) await savePravila({ navodila: nav }, token, dir);
    // ponovitev (PROTOKOL, zadrzane naloge): pravilo iz lastnikovega popravka po Lininji poti (kandidat -> »Shrani«)
    const popravek = process.env.N54_POPRAVEK;
    if (popravek) {
      const k = await zabeleziPopravek(dir, popravek, process.env.N54_PREJSNJI ?? "");
      if (!k) throw new Error("Lina popravka ni prepoznala kot popravek (kandidat ni nastal)");
      const sh = await shraniKandidata(k.id, process.env.N54_PRAVILO, dir);
      if (!sh.ok) throw new Error(`pravilo ni shranjeno: ${sh.razlog}`);
    }
  }
  const prej = zetoni();
  const t0 = Date.now();
  let odgovor = "";
  let ok = false;
  let napaka = "";
  let odgovoril = model;
  if (roka === "A") {
    const b = (await pogovorBrain(dir))!;
    const r = await callProvider({ ...b, text: `(Trenutni čas po sistemu: ${casLjubljana(zdaj)}, Ljubljana.)\nLastnik: ${besedilo}\nLina:`, system: "Si Lina, osebna asistentka.", maxTokens: 1000, najvecZnakov: 4000, vsebinaKlica: false });
    ok = r.ok;
    odgovor = r.ok ? r.text : "";
    napaka = r.ok ? "" : String((r as { sporocilo?: string }).sporocilo);
  } else {
    const r = await asistentPogovor(besedilo, token, dir);
    ok = r.ok;
    const zadnji = r.zgodovina[r.zgodovina.length - 1];
    odgovor = r.ok && zadnji?.vloga === "lina" ? zadnji.besedilo : "";
    napaka = r.ok ? "" : r.sporocilo;
    if (zadnji?.mozgani) odgovoril = zadnji.mozgani.model;
  }
  const ms = Date.now() - t0;
  const po = zetoni();
  const koledar = await koledarBeri(dir).catch(() => []);
  const ocena = !ok ? { uspeh: false, opomba: `napaka: ${napaka.slice(0, 200)}` } : n.merilo === "sodnik" ? { uspeh: null as unknown as boolean, opomba: "caka sodnika" } : n.merilo(odgovor, { koledar, zdaj, jezik });
  const v = { celica, roka, jezik, id: n.id, vrsta: n.vrsta, model, odgovoril, ok, ms, vhod: po.vhod - prej.vhod, izhod: po.izhod - prej.izhod, ...ocena, odgovor: skrij(odgovor).slice(0, 2500), koledar: koledar.map((k) => ({ vrsta: k.vrsta, naslov: k.naslov, cas: k.cas })), preusmeritev: preusmeritve.stevilo };
  zapisi(`dan${oznaka ? `-${oznaka}` : ""}.jsonl`, v);
  console.log(`${celica}\t${v.uspeh}\t${ms} ms\t${v.vhod}/${v.izhod}\t${skrij(odgovor).replace(/\s+/g, " ").slice(0, 160)}`);
}
process.exit(0);
