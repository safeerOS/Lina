// NALOGA-76: zapise odtis SHA-256 datotek zaveze v src/lib/lina/zaveza-odtis.json. Pozeni SAMO po lastnikovem »da« za spremembo varoval.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pot = path.join(koren, "src/lib/lina/zaveza-odtis.json");
const prej = JSON.parse(readFileSync(pot, "utf8")) as { datoteke: Record<string, string> };
const datoteke: Record<string, string> = {};
for (const d of Object.keys(prej.datoteke).sort()) {
  datoteke[d] = createHash("sha256").update(readFileSync(path.join(koren, d), "utf8").replace(/\r\n/g, "\n"), "utf8").digest("hex");
}
writeFileSync(pot, `${JSON.stringify({ opis: "NALOGA-76: odtis datotek Linine zaveze (sprememba = izdaja po lastnikovem da)", datoteke }, null, 2)}\n`);
console.log(`odtis: ${Object.keys(datoteke).length} datotek`);
