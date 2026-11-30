import { SKILI_ASISTENTKE, navodiloSkilov } from "../src/lib/lina/skili-asistentka.ts";
for (const s of SKILI_ASISTENTKE) console.log(s.ime, s.razlicica, s.pravila.length);
console.log("DOLZINA navodiloSkilov", navodiloSkilov(SKILI_ASISTENTKE).length);
console.log(navodiloSkilov(SKILI_ASISTENTKE).slice(0, 3000));
