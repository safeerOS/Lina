// Ukazna vrstica za lokalne ukaze Line (OpenSky opensky-cli): node --experimental-strip-types scripts/lina-ukaz.mts "pomakni dol"
// Brez ukaza bere en ukaz na vrstico s standardnega vhoda. Mapa podatkov: LINA_DATA ali izbrana mapa Line.
import { createInterface } from "node:readline";
import { ukaznaVrstica } from "../src/lib/lina/lokalni-ukazi.server.ts";

const argv = process.argv.slice(2);
process.exitCode = await ukaznaVrstica(argv, {
  vrstice: argv.length ? [] : createInterface({ input: process.stdin }),
  izpis: (s) => process.stdout.write(`${s}\n`),
  napake: (s) => process.stderr.write(`${s}\n`),
});
