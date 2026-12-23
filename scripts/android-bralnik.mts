// Zapise bralnik DOCX in ODT za telefon (assets/bralnik.js v APK): ISTA jedra kot racunalnik (KODA_JEDER), skladnja ES2018 za star WebView
// (Android 10). Pozeni po vsaki spremembi bralnika: node --experimental-strip-types scripts/android-bralnik.mts
// Edini vstop je onmessage s podatkom »ime\n<base64 dokumenta>«; izid gre v most.oddaj kot JSON ({ besedilo, izpusceno } ali { razlog }).
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { jedroNevidnih, KODA_JEDER, MEJE_LASTNIKA } from "../src/lib/lina/dokument-izvlecek.server.ts";

export const POT_BRALNIKA = fileURLToPath(new URL("../openline/android/app/src/main/assets/bralnik.js", import.meta.url));

/** Kot MEJE_LASTNIKA; razpakirano 15 MB: vec v base64 ne gre v kopico telefona. Meje znakov ni, besedilo za model skrajsa Kotlin. */
const MEJE = { ...MEJE_LASTNIKA, razpakirano: 15 * 1024 * 1024 };

const VIR = `Object.hasOwn = Object.hasOwn || ((o, k) => Object.prototype.hasOwnProperty.call(o, k)); // Chrome 93
globalThis.onmessage = (() => { "use strict";
  const izBase64 = (s) => {
    const d = atob(s);
    const b = new Uint8Array(d.length);
    for (let i = 0; i < d.length; i++) b[i] = d.charCodeAt(i);
    return b;
  };
  const vBase64 = (b) => {
    let s = "";
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(s);
  };
  const napihni = (b, o) => {
    const s = most.napihni(vBase64(b), o.maxOutputLength);
    if (s === "!") throw Object.assign(new Error("meja"), { code: "ERR_BUFFER_TOO_LARGE" });
    if (typeof s !== "string") throw new Error("poskodovan tok");
    return izBase64(s);
  };
  const naloziPdf = () => Promise.reject(new Error("brez PDF"));
  ${KODA_JEDER}
  const brezNevidnih = (${jedroNevidnih.toString()})();
  const MEJE = { ...${JSON.stringify(MEJE)}, znakov: Infinity };
  return async ({ data }) => {
    let izid;
    try {
      const n = data.indexOf("\\n");
      const { besedilo, izpusceno } = brezNevidnih(await jedro.izvleci(data.slice(0, n), izBase64(data.slice(n + 1)), MEJE));
      izid = { besedilo, izpusceno };
    } catch (e) {
      izid = { razlog: e?.razlog }; // brez razloga: odpovedala je koda, ne dokument, zato telefon vzame rezervo
    }
    most.oddaj(JSON.stringify(izid));
  };
})();
true;
`;

/** Celoten vir za telefon; preizkus android-bralnik.test.ts ga primerja z datoteko v drevesu. */
export const virBralnika = (): string =>
  `// Izdelano: scripts/android-bralnik.mts. Ne spreminjaj rocno.\n${ts.transpileModule(VIR, { compilerOptions: { target: ts.ScriptTarget.ES2018, removeComments: true }, fileName: "bralnik.js" }).outputText}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const vir = virBralnika();
  writeFileSync(POT_BRALNIKA, vir);
  console.log(`${POT_BRALNIKA}: ${Buffer.byteLength(vir)} B`);
}
