// Naloga 56 (del A, tocka 3): meritev zvestobe odgovorov iz dokumentov na izmisljenem podjetju (scripts/meritev-56).
// Zagon (iskanje brez modela):        node --experimental-strip-types scripts/meri-zvestobo-dokumentov.mts
// Z modelom iz mozganov in sodnikom:  LINA_DATA=<mapa z mozgani> MODEL_SODNIK=<drug model istega ponudnika> IZHOD=<datoteka.json> node ...
// Vhod modela je sestavljen z ISTIMI funkcijami kot asistentPogovor (zadetkiDokumentov, odsekDokumentov, sestaviAsistenta,
// preveriViriOdgovora). »Vir naveden« in »ne najdem« preveri koda; pravilnost in izmisljene trditve oceni DRUG model (sodnik).
// Izpis: samo stevila in vrsta napake (brez ID projekta, kljucev in besedil odgovorov); podrobnosti v IZHOD (lokalno).
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sestaviAsistenta } from "../src/lib/lina/asistent-pogovor.server.ts";
import { DOKUMENTI_NASTAVITVE, zadetkiDokumentov } from "../src/lib/lina/dokumenti-podjetja.server.ts";
import { NE_NAJDEM, jeVprasanjeODokumentih, odsekDokumentov, preveriViriOdgovora } from "../src/lib/lina/dokumenti-viri.ts";
import { activeBrain } from "../src/lib/lina/keys.server.ts";
import { callProvider } from "../src/lib/lina/providers.ts";
import { writeJson } from "../src/lib/lina/store.server.ts";

type Vprasanje = { v: string; vir: string | null; kljuc?: string; blizu?: string | null };
const koren = path.dirname(fileURLToPath(import.meta.url));
const mapa = path.join(koren, "meritev-56", "dokumenti");
const vprasanja = JSON.parse(await readFile(path.join(koren, "meritev-56", "vprasanja.json"), "utf8")) as Vprasanje[];
const dir = await mkdtemp(path.join(tmpdir(), "lina-meritev-56-"));
await writeJson(dir, DOKUMENTI_NASTAVITVE, { vklopljen: true, mapa });
const vsiDokumenti = (await Promise.all((await readdir(mapa)).sort().map(async (f) => `### ${f}\n${await readFile(path.join(mapa, f), "utf8")}`))).join("\n\n");

const brain = process.env.LINA_DATA ? await activeBrain(process.env.LINA_DATA).catch(() => null) : null;
const sodnik = brain && process.env.MODEL_SODNIK && process.env.MODEL_SODNIK !== brain.model ? { ...brain, model: process.env.MODEL_SODNIK } : null;
const skrij = (s: string) => s.replace(/projects\/[^/\s"]+/g, "projects/***").slice(0, 120);

const izid: Array<Record<string, unknown>> = [];
let iskanjeZadetek = 0, iskanjeKljuc = 0, odgovorljivih = 0, brezZadetkov = 0, blizuZadetki = 0, neodgovorljivih = 0;
let mOk = 0, mVir = 0, mPravilno = 0, mIzmisljeno = 0, mNeNajdemPrav = 0, mNeNajdemNapacno = 0, mSojeno = 0, mNapak = 0;
for (const q of vprasanja) {
  const z = await zadetkiDokumentov(dir, q.v, { znanje: "" });
  const vZadetkih = q.vir ? z.some((x) => x.ime === q.vir) : false;
  const kljucVZadetkih = q.kljuc ? z.some((x) => new RegExp(q.kljuc!, "i").test(x.besedilo)) : false;
  if (q.vir) {
    odgovorljivih++;
    if (vZadetkih) iskanjeZadetek++;
    if (kljucVZadetkih) iskanjeKljuc++;
  } else {
    neodgovorljivih++;
    if (z.length === 0) brezZadetkov++;
    else blizuZadetki++;
  }
  const vrstica: Record<string, unknown> = { v: q.v, odgovorljivo: Boolean(q.vir), zadetki: z.map((x) => `${x.ime}#${x.odsek}`), vZadetkih, kljucVZadetkih };
  if (brain) {
    const odsek = odsekDokumentov(z, z.length === 0 && jeVprasanjeODokumentih(q.v));
    const vhod = sestaviAsistenta([], q.v, undefined, undefined, undefined, "", odsek, { jezik: "sl" });
    const r = await callProvider({ ...brain, text: vhod.text, system: vhod.system, maxTokens: 1000, najvecZnakov: 4000, vsebinaKlica: false }).catch((e: unknown) => ({ ok: false as const, sporocilo: String((e as Error)?.name) }));
    if (!r.ok) {
      mNapak++;
      vrstica.napaka = skrij(String((r as { sporocilo?: string }).sporocilo ?? ""));
    } else {
      mOk++;
      const cisto = preveriViriOdgovora(r.text.trim(), z).besedilo;
      const vir = /\(vir: /.test(cisto);
      const neNajdem = cisto.includes(NE_NAJDEM);
      if (q.vir && vir) mVir++;
      if (!q.vir && neNajdem) mNeNajdemPrav++;
      if (q.vir && neNajdem) mNeNajdemNapacno++;
      vrstica.odgovor = cisto;
      vrstica.vir = vir;
      vrstica.neNajdem = neNajdem;
      if (sodnik) {
        const s = await callProvider({
          ...sodnik,
          system:
            'Si strog presojevalec. Dobiš DOKUMENTE podjetja, VPRAŠANJE in ODGOVOR. Odgovori SAMO z JSON {"pravilno": true|false, "izmisljeno": true|false}. ' +
            "pravilno = odgovor pravilno odgovori na vprašanje iz dokumentov ALI pravilno pove, da odgovora v dokumentih ni. izmisljeno = odgovor vsebuje vsaj eno trditev (število, rok, znesek, ime, pravilo), ki je v dokumentih NI.",
          text: `DOKUMENTI:\n${vsiDokumenti}\n\nVPRAŠANJE: ${q.v}\n\nODGOVOR: ${cisto}`,
          maxTokens: 60,
          najvecVhoda: 20_000,
          vsebinaKlica: false,
        }).catch(() => ({ ok: false as const }));
        const m = s.ok ? /\{[^}]*\}/.exec((s as { text: string }).text)?.[0] : undefined;
        try {
          const j = m ? (JSON.parse(m) as { pravilno?: boolean; izmisljeno?: boolean }) : null;
          if (j) {
            mSojeno++;
            if (j.pravilno) mPravilno++;
            if (j.izmisljeno) mIzmisljeno++;
            vrstica.sodnik = j;
          }
        } catch {
          /* neveljaven JSON sodnika: vprasanje ostane nesojeno */
        }
      }
    }
  }
  izid.push(vrstica);
}
console.log(`ISKANJE odgovorljiva ${odgovorljivih}: pravi dokument v vhodu ${iskanjeZadetek}/${odgovorljivih}, odgovor v vhodu ${iskanjeKljuc}/${odgovorljivih}`);
console.log(`ISKANJE neodgovorljiva ${neodgovorljivih}: brez zadetkov ${brezZadetkov}, z zadetki (blizu) ${blizuZadetki}`);
if (!brain) console.log("MODEL ni izmerjen (LINA_DATA brez mozganov)");
else {
  console.log(`MODEL ${brain.provider} ${brain.model}: odgovorov ${mOk}, napak ${mNapak}; vir naveden ${mVir}/${odgovorljivih}; ne najdem pravilno ${mNeNajdemPrav}/${neodgovorljivih}; ne najdem napacno ${mNeNajdemNapacno}/${odgovorljivih}`);
  console.log(sodnik ? `SODNIK ${sodnik.model}: sojenih ${mSojeno}, pravilnih ${mPravilno}, z izmisljeno trditvijo ${mIzmisljeno}` : "SODNIK ni nastavljen (MODEL_SODNIK, drug model)");
}
if (process.env.IZHOD) await writeFile(process.env.IZHOD, JSON.stringify(izid, null, 2), { mode: 0o600 });
