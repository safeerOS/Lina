// NALOGA-111 (2b): odpre linijo v mapi meritve »brez glasu« (izbira lastnika v Lini, ko priprava stalnih stavkov ne uspe).
// Odgovori se se vedno sintetizirajo z Lininim glasom; brezGlasu je samo stanje odprtja (voice.server.ts ga ne bere).
// Zagon z N111_NADALJUJ=1 na isti mapi, kot jo uporablja gather-tek.mts.
import { MAPA, pripravi } from "./skupno.mts";
import { loadLine, publishLine } from "../src/lib/lina/service.server.ts";

const token = await pripravi();
await publishLine({ open: true, brezGlasu: true }, { token }, MAPA);
const l = await loadLine(MAPA);
console.log(`ODPRTO open=${l.open} brezGlasu=${l.brezGlasu}`);
