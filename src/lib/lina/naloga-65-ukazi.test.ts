// NALOGA-65: ukaza kartice (stikalo kalibracije, povrnitev razlicice) prek ukazOrkestratorja - samo lastnik; povrnitev preveri PRAVI
// register orodij Line (vnos zgodovine z orodjem, ki zahteva potrditev, je zavrnjen).
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { idVescine } from "./izkusnje-analiza.ts";
import { ukazOrkestratorja } from "./orkestrator.server.ts";
import { NASTAVITVE_UCENJA_IZKUSENJ } from "./ucenje-izkusenj.server.ts";

const mape: string[] = [];
after(async () => {
  for (const m of mape) await rm(m, { recursive: true, force: true });
});
const zakaj = { sprememba: "opozorilo", razlog: "zacetna", n: 0, neuspehov: 0 };

it("ucenje-kalibracija in ucenje-povrni: brez seje zavrnjeno; povrnitev deluje; prepovedan vnos zgodovine zavrnjen", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n65-ukaz-"));
  mape.push(dir);
  const token = await setupOwner("geslo-test-1234", dir);
  const id = idVescine("veriga", "raziskava", "seznam_mape>preberi_datoteko");
  await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({
    vklopljen: true,
    vescine: [{
      id, vrsta: "veriga", tip: "raziskava", veriga: ["seznam_mape", "preberi_datoteko"], stanje: "sprejeta", odkritje: { n: 20, uspehov: 17, nPrimerjava: 20, uspehovPrimerjava: 7 }, ustvarjena: 1,
      razlicica: 3, opozorilo: "koraki",
      zgodovina: [
        { razlicica: 1, veriga: ["seznam_mape", "zapisi_datoteko"], zakaj, cas: 1 },
        { razlicica: 2, veriga: ["seznam_mape", "preberi_datoteko"], zakaj, cas: 2 },
      ],
    }],
  }));
  await assert.rejects(ukazOrkestratorja(null, { vrsta: "ucenje-povrni", vescina: id, razlicica: 2 }, dir));
  await assert.rejects(ukazOrkestratorja("napacen-zeton", { vrsta: "ucenje-kalibracija", vklop: false }, dir));
  assert.equal((await ukazOrkestratorja(token, { vrsta: "ucenje-kalibracija", vklop: false }, dir)).ucenjeIzkusenj?.kalibracija, false);
  const p = (await ukazOrkestratorja(token, { vrsta: "ucenje-povrni", vescina: id, razlicica: 2 }, dir)).ucenjeIzkusenj!;
  assert.deepEqual([p.vescine[0]!.razlicica, p.vescine[0]!.opozorilo, p.vescine[0]!.zakaj?.sprememba], [4, undefined, "povrnitev"]);
  await assert.rejects(ukazOrkestratorja(token, { vrsta: "ucenje-povrni", vescina: id, razlicica: 1 }, dir), /orodje-s-potrditvijo/);
  await assert.rejects(ukazOrkestratorja(token, { vrsta: "ucenje-povrni", vescina: id, razlicica: "2" }, dir), /Neznan ukaz/);
});
