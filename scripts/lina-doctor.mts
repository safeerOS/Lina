// F6 doctor: pregled okolja za upravljanje racunalnika (okolje-racunalnika.server.ts). Obvezni deli so tudi v kartici »Kaj potrebuje vas«,
// neobvezni (Xephyr, RSDO, lokalni model, Safeer Link) samo tu. Samo branje: nicesar ne namesti.
// Zagon: [LINA_DATA=<mapa podatkov Line>] node --experimental-strip-types scripts/lina-doctor.mts [--en]
// Izhod 1 = manjka obvezen del; sicer 0.
import { porociloOkolja, preveriOkolje } from "../src/lib/lina/okolje-racunalnika.server.ts";

const { vrstice, izhod } = porociloOkolja(await preveriOkolje(process.env.LINA_DATA || undefined), process.argv.includes("--en"));
console.log(vrstice.join("\n"));
process.exitCode = izhod;
