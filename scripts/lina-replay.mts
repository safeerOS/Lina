// F6: ponovitev sledi dejanj SAMO na suho (nobeno orodje se ne izvede): node --experimental-strip-types scripts/lina-replay.mts <sled.jsonl>
// Preveri posnete korake proti trenutnim vratom (mapa podatkov: LINA_DATA ali izbrana mapa Line) in izpise porocilo JSON.
// Izhod 0 = nic zavrnjenega, 1 = kaj bi bilo zdaj zavrnjeno, 2 = napaka uporabe ali branja.
import { ponoviDatoteko, trenutnaVrata } from "../src/lib/lina/ponovitev-sledi.server.ts";
import { resolveDataDir } from "../src/lib/lina/store.server.ts";

const [pot] = process.argv.slice(2);
if (!pot) {
  process.stderr.write("uporaba: lina-replay.mts <sled.jsonl>\n");
  process.exit(2);
}
try {
  const p = await ponoviDatoteko(pot, await trenutnaVrata(resolveDataDir()));
  process.stdout.write(`${JSON.stringify(p, null, 2)}\n`);
  process.exitCode = p.zavrnjeni.length ? 1 : 0;
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : "napaka"}\n`);
  process.exitCode = 2;
}
