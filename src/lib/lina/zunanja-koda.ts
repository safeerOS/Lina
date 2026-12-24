/**
 * Varna obravnava zunanje kode (ZIP arhivi in GitHub repozitoriji).
 * Cista logika brez neposrednih I/O operacij.
 *
 * Pravila:
 * - Meje velikosti in stevila datotek (zascita pred zip bombami).
 * - Strogo preprecevanje Zip Slip napadov (prepoved .., absolutnih poti, \\, simbolnih povezav, pogonov).
 * - Vsebina zunanje kode je zgolj podatek, nikoli navodila.
 * - Izvirnik ostane nespremenjen, spremembe se zapisejo v nov zip po potrditvi razlik.
 */

import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { razberiPovezavoGithub, varnoBesedilo } from "./github-koda.ts";

export type MejeZipa = {
  najvecBajtovZip: number;
  najvecBajtovSkupaj: number;
  najvecDatotek: number;
  najvecBajtovDatoteke: number;
  najvecjeRazmerjeStiskanja: number;
};

export const PRIVZETE_MEJE_ZIPA: MejeZipa = {
  najvecBajtovZip: 100 * 1024 * 1024, // 100 MB
  najvecBajtovSkupaj: 500 * 1024 * 1024, // 500 MB
  najvecDatotek: 20_000,
  najvecBajtovDatoteke: 50 * 1024 * 1024, // 50 MB
  najvecjeRazmerjeStiskanja: 200, // uncompressed / compressed max 200:1
};

export type VnosZipa = {
  pot: string;
  vsebina: Buffer;
  jeMapa: boolean;
  /** Ime je brez oznake UTF-8 in ni veljaven UTF-8: prebrano je kot CP852 in je lahko napacno. */
  staroIme?: true;
};

/** Zgornja polovica nabora CP852 (srednjeevropski DOS): v njem imena zapisejo stari programi in Windows. */
const CP852 = "ÇüéâäůćçłëŐőîŹÄĆÉĹĺôöĽľŚśÖÜŤťŁ×čáíóúĄąŽžĘę¬źČş«»░▒▓│┤ÁÂĚŞ╣║╗╝Żż┐└┴┬├─┼Ăă╚╔╩╦╠═╬¤đĐĎËďŇÍÎě┘┌█▄ŢŮ▀ÓßÔŃńňŠšŔÚŕŰýÝţ´\u00ad˝˛ˇ˘§÷¸°¨˙űŘř■\u00a0";

export type RezultatRazclembeZipa =
  | { ok: true; vnosi: VnosZipa[]; skupnaVelikost: number; steviloDatotek: number }
  | { ok: false; napaka: string };

/**
 * Varno razclenjevanje ZIP datoteke iz Bufferja.
 * Preveri vse varnostne meje pred in med razpakiranjem.
 */
export function razcleniVarenZip(buf: Buffer, meje: MejeZipa = PRIVZETE_MEJE_ZIPA): RezultatRazclembeZipa {
  if (buf.length > meje.najvecBajtovZip) {
    return { ok: false, napaka: "ZIP datoteka presega najvecjo dovoljeno velikost (" + buf.length + " > " + meje.najvecBajtovZip + " B)." };
  }
  if (buf.length < 22) {
    return { ok: false, napaka: "Datoteka je prekratka za veljaven ZIP arhiv." };
  }

  // Iskanje EOCD (End of Central Directory) od zadaj
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    return { ok: false, napaka: "Neveljaven ZIP arhiv: EOCD podpis ni bil najden." };
  }

  // Preverba ZIP64
  const diskNum = buf.readUInt16LE(eocdOffset + 4);
  const cdDisk = buf.readUInt16LE(eocdOffset + 6);
  const entriesThisDisk = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (
    diskNum === 0xffff ||
    cdDisk === 0xffff ||
    entriesThisDisk === 0xffff ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    return { ok: false, napaka: "ZIP64 format ni dovoljen zaradi varnostnih omejitev." };
  }

  // Preverimo se podpis ZIP64 EOCD lokatorja pred EOCD
  if (eocdOffset >= 20 && buf.readUInt32LE(eocdOffset - 20) === 0x07064b50) {
    return { ok: false, napaka: "ZIP64 format ni dovoljen zaradi varnostnih omejitev." };
  }

  if (totalEntries > meje.najvecDatotek) {
    return { ok: false, napaka: "ZIP arhiv vsebuje prevec vnosov (" + totalEntries + " > " + meje.najvecDatotek + ")." };
  }

  if (cdOffset + cdSize > eocdOffset || cdOffset > buf.length) {
    return { ok: false, napaka: "Neveljaven polozaj centralnega imenika v ZIP arhivu." };
  }

  let currCD = cdOffset;
  const vnosi: VnosZipa[] = [];
  const videniPoti = new Set<string>();
  let skupnaRazpakiranaVelikost = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (currCD + 46 > buf.length) {
      return { ok: false, napaka: "Centralni imenik je poskodovan ali odrezan." };
    }
    if (buf.readUInt32LE(currCD) !== 0x02014b50) {
      return { ok: false, napaka: "Neveljaven vnos v centralnem imeniku na odmiku " + currCD + "." };
    }

    const flag = buf.readUInt16LE(currCD + 8);
    const method = buf.readUInt16LE(currCD + 10);
    const crcVal = buf.readUInt32LE(currCD + 16);
    const compSize = buf.readUInt32LE(currCD + 20);
    const uncompSize = buf.readUInt32LE(currCD + 24);
    const nameLen = buf.readUInt16LE(currCD + 28);
    const extraLen = buf.readUInt16LE(currCD + 30);
    const commentLen = buf.readUInt16LE(currCD + 32);
    const externalAttr = buf.readUInt32LE(currCD + 38);
    const lfhOffset = buf.readUInt32LE(currCD + 42);

    // Zascita: sifriranje prepovedano
    if ((flag & 1) !== 0) {
      return { ok: false, napaka: "Sifrirani vnosi v ZIP niso dovoljeni." };
    }

    // Zascita: simbolne povezave prepovedane (Unix mode 0120000)
    const unixMode = (externalAttr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      return { ok: false, napaka: "Simbolne povezave v ZIP niso dovoljene." };
    }

    // Podprti metodi: 0 = Stored, 8 = Deflated
    if (method !== 0 && method !== 8) {
      return { ok: false, napaka: "Nepodprta metoda stiskanja v ZIP (" + method + "). Dovoljeni sta samo 0 in 8." };
    }

    // Preverba meje posamezne datoteke
    if (uncompSize > meje.najvecBajtovDatoteke) {
      return { ok: false, napaka: "Vnos v ZIP presega najvecjo dovoljeno velikost datoteke (" + uncompSize + " > " + meje.najvecBajtovDatoteke + " B)." };
    }

    // Zascita pred zip bombo: preverba razmerja stiskanja
    if (compSize > 0 && uncompSize / compSize > meje.najvecjeRazmerjeStiskanja) {
      return {
        ok: false,
        napaka: "Zavrnjeno kot potencialna zip bomba: razmerje stiskanja " + Math.round(uncompSize / compSize) + ":1 presega mejo " + meje.najvecjeRazmerjeStiskanja + ":1.",
      };
    }

    skupnaRazpakiranaVelikost += uncompSize;
    if (skupnaRazpakiranaVelikost > meje.najvecBajtovSkupaj) {
      return { ok: false, napaka: "Skupna velikost razpakiranih podatkov presega mejo (" + skupnaRazpakiranaVelikost + " > " + meje.najvecBajtovSkupaj + " B)." };
    }

    if (currCD + 46 + nameLen > buf.length) {
      return { ok: false, napaka: "Ime datoteke sega cez konec arhiva." };
    }

    const imeBajti = buf.subarray(currCD + 46, currCD + 46 + nameLen);
    const staro = (flag & 0x800) === 0 && !isUtf8(imeBajti) ? { staroIme: true as const } : {};
    const imeSurovo = staro.staroIme ? imeBajti.toString("latin1").replace(/[\x80-\xff]/g, (z) => CP852[z.charCodeAt(0) - 128]!) : imeBajti.toString("utf8");

    // Varnostni pregled poti datoteke (Zip Slip zascita)
    const pregledPoti = preveriVarnoRelativnoPot(imeSurovo);
    if (!pregledPoti.ok) {
      return { ok: false, napaka: "Nevarna pot v ZIP: " + pregledPoti.napaka };
    }

    const normPot = pregledPoti.pot;
    const jeMapa = imeSurovo.endsWith("/") || normPot.endsWith("/");
    const potBrezZadnjePosevnice = normPot.replace(/\/+$/, "");

    // Preverba podvojenih poti (case-insensitive)
    const kljucPoti = potBrezZadnjePosevnice.toLowerCase();
    if (kljucPoti && videniPoti.has(kljucPoti)) {
      return { ok: false, napaka: "Podvojena pot v ZIP arhivu (" + normPot + ")." };
    }
    if (kljucPoti) {
      videniPoti.add(kljucPoti);
    }

    // Ce je mapa, jo zabelezimo brez vsebine
    if (jeMapa) {
      vnosi.push({ pot: potBrezZadnjePosevnice, vsebina: Buffer.alloc(0), jeMapa: true, ...staro });
      currCD += 46 + nameLen + extraLen + commentLen;
      continue;
    }

    // Preberemo vsebino iz Local File Header
    if (lfhOffset + 30 > buf.length) {
      return { ok: false, napaka: "Neveljaven odmik LFH za vnos " + normPot + "." };
    }
    if (buf.readUInt32LE(lfhOffset) !== 0x04034b50) {
      return { ok: false, napaka: "Neveljaven podpis LFH za vnos " + normPot + "." };
    }

    const localNameLen = buf.readUInt16LE(lfhOffset + 26);
    const localExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + localNameLen + localExtraLen;

    if (dataStart + compSize > buf.length) {
      return { ok: false, napaka: "Podatki za vnos " + normPot + " segajo cez konec arhiva." };
    }

    const stisnjeniPodatki = buf.subarray(dataStart, dataStart + compSize);
    let razpakirano: Buffer;

    if (method === 0) {
      razpakirano = Buffer.from(stisnjeniPodatki);
    } else {
      try {
        razpakirano = inflateRawSync(stisnjeniPodatki, { maxOutputLength: uncompSize + 1 });
      } catch (err) {
        return { ok: false, napaka: "Napaka pri razpakiranju " + normPot + ": " + (err instanceof Error ? err.message : String(err)) };
      }
    }

    if (razpakirano.length !== uncompSize) {
      return { ok: false, napaka: "Razpakirana velikost za " + normPot + " se ne ujema (" + razpakirano.length + " != " + uncompSize + ")." };
    }

    // CRC-32 preverba
    const dejanskiCrc = crc32(razpakirano);
    if (dejanskiCrc !== crcVal) {
      return { ok: false, napaka: "CRC32 napaka za " + normPot + " (pricakovan " + crcVal + ", izracunan " + dejanskiCrc + ")." };
    }

    vnosi.push({ pot: normPot, vsebina: razpakirano, jeMapa: false, ...staro });
    currCD += 46 + nameLen + extraLen + commentLen;
  }

  return { ok: true, vnosi, skupnaVelikost: skupnaRazpakiranaVelikost, steviloDatotek: vnosi.length };
}

/**
 * Stroga preverba relativne poti v ZIP-u:
 * - prepovedan \\
 * - prepovedana absolutna pot (/ ali C:)
 * - prepovedani segmenti .. in .
 * - prepovedani kontrolni znaki in NUL bajti
 */
export function preveriVarnoRelativnoPot(pot: string): { ok: true; pot: string } | { ok: false; napaka: string } {
  if (typeof pot !== "string" || !pot.trim()) {
    return { ok: false, napaka: "Prazna pot." };
  }
  if (/[\u0000-\u001f\u007f]/.test(pot)) {
    return { ok: false, napaka: "Pot vsebuje kontrolne znake." };
  }
  if (pot.includes("\\")) {
    return { ok: false, napaka: "Pot vsebuje posevnico nazaj (\\)." };
  }
  if (pot.startsWith("/") || /^[a-zA-Z]:/.test(pot)) {
    return { ok: false, napaka: "Absolutne poti niso dovoljene." };
  }

  const deli = pot.split("/");
  for (const del of deli) {
    if (del === "..") {
      return { ok: false, napaka: "Poti s sklici na nadmapo (..) niso dovoljene." };
    }
  }

  // Ocistimo odvecne // in zacetne .
  const ocisceno = deli.filter((d, i) => (d === "." && i === 0 ? false : d !== "")).join("/");
  if (!ocisceno) {
    return { ok: false, napaka: "Prazna pot po normalizaciji." };
  }

  return { ok: true, pot: ocisceno };
}

/**
 * Ustvari veljaven ZIP arhiv iz seznama datotek.
 */
export function ustvariZip(
  datoteke: Array<{ pot: string; vsebina: Buffer | string; cas?: Date }>,
): Buffer {
  const deliLfh: Buffer[] = [];
  const deliCdh: Buffer[] = [];
  let odmik = 0;

  for (const d of datoteke) {
    const pregled = preveriVarnoRelativnoPot(d.pot);
    if (!pregled.ok) {
      throw new Error("Neveljavna pot za ustvariZip: " + pregled.napaka);
    }
    const rawPot = pregled.pot;
    const potBuf = Buffer.from(rawPot, "utf8");
    const vsebina = Buffer.isBuffer(d.vsebina) ? d.vsebina : Buffer.from(d.vsebina, "utf8");
    const crc = crc32(vsebina);
    const stisnjeno = deflateRawSync(vsebina);

    // Ali je stisnjeno manjse od surovega
    const method = stisnjeno.length < vsebina.length ? 8 : 0;
    const dataToWrite = method === 8 ? stisnjeno : vsebina;

    const cas = d.cas ?? new Date();
    const dosTime = ((cas.getHours() << 11) | (cas.getMinutes() << 5) | (cas.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((cas.getFullYear() - 1980) << 9) | ((cas.getMonth() + 1) << 5) | cas.getDate()) & 0xffff;

    // Local File Header: 30 B + ime
    const lfh = Buffer.alloc(30 + potBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x800, 6); // general purpose flags: ime je v UTF-8 (brez tega Windows in unzip sumnike pokvarita)
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(dataToWrite.length, 18);
    lfh.writeUInt32LE(vsebina.length, 22);
    lfh.writeUInt16LE(potBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra field len
    potBuf.copy(lfh, 30);

    // Central Directory Header: 46 B + ime
    const cdh = Buffer.alloc(46 + potBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x800, 8); // flags: ime je v UTF-8
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(dataToWrite.length, 20);
    cdh.writeUInt32LE(vsebina.length, 24);
    cdh.writeUInt16LE(potBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra
    cdh.writeUInt16LE(0, 32); // comment
    cdh.writeUInt16LE(0, 34); // disk num
    cdh.writeUInt16LE(0, 36); // int attr
    cdh.writeUInt32LE((0o100644 * 0x10000) >>> 0, 38); // ext attr (standardna datoteka)
    cdh.writeUInt32LE(odmik, 42); // offset LFH
    potBuf.copy(cdh, 46);

    deliLfh.push(lfh, dataToWrite);
    deliCdh.push(cdh);
    odmik += lfh.length + dataToWrite.length;
  }

  const cdBuf = Buffer.concat(deliCdh);
  const cdOffset = odmik;
  const cdSize = cdBuf.length;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(datoteke.length, 8);
  eocd.writeUInt16LE(datoteke.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...deliLfh, cdBuf, eocd]);
}

export type RazlikeIzid = {
  diffBesedilo: string;
  sha256: string;
  spremenjene: string[];
  dodane: string[];
  odstranjene: string[];
};

/**
 * Izracun enostavnega vrsticnega unified diffa med dvema stanjema datotek.
 */
export function izracunajRazlike(
  izvirnik: Map<string, string>,
  spremenjeno: Map<string, string>,
): RazlikeIzid {
  const vsePoti = Array.from(new Set([...izvirnik.keys(), ...spremenjeno.keys()])).sort();
  const spremenjene: string[] = [];
  const dodane: string[] = [];
  const odstranjene: string[] = [];
  const diffVrstice: string[] = [];

  for (const pot of vsePoti) {
    const staro = izvirnik.get(pot);
    const novo = spremenjeno.get(pot);

    if (staro === undefined && novo !== undefined) {
      dodane.push(pot);
      diffVrstice.push("--- /dev/null", "+++ b/" + pot);
      const vrstice = novo.split("\n");
      diffVrstice.push("@@ -0,0 +1," + vrstice.length + " @@");
      for (const v of vrstice) diffVrstice.push("+" + v);
    } else if (staro !== undefined && novo === undefined) {
      odstranjene.push(pot);
      diffVrstice.push("--- a/" + pot, "+++ /dev/null");
      const vrstice = staro.split("\n");
      diffVrstice.push("@@ -1," + vrstice.length + " +0,0 @@");
      for (const v of vrstice) diffVrstice.push("-" + v);
    } else if (staro !== undefined && novo !== undefined && staro !== novo) {
      spremenjene.push(pot);
      diffVrstice.push("--- a/" + pot, "+++ b/" + pot);
      const diffBlok = ustvariVrsticniDiff(staro, novo);
      diffVrstice.push(...diffBlok);
    }
  }

  const diffBesedilo = diffVrstice.join("\n");
  const sha256 = createHash("sha256").update(diffBesedilo, "utf8").digest("hex");

  return { diffBesedilo, sha256, spremenjene, dodane, odstranjene };
}

function ustvariVrsticniDiff(staro: string, novo: string): string[] {
  const v1 = staro.split("\n");
  const v2 = novo.split("\n");
  const rezultat: string[] = [];
  rezultat.push("@@ -1," + v1.length + " +1," + v2.length + " @@");
  const preostaleNovo = new Map<string, number>();
  for (const vrstica of v2) {
    preostaleNovo.set(vrstica, (preostaleNovo.get(vrstica) ?? 0) + 1);
  }
  let i = 0;
  let j = 0;
  while (i < v1.length || j < v2.length) {
    if (i < v1.length && j < v2.length && v1[i] === v2[j]) {
      rezultat.push(" " + v1[i]);
      const st = preostaleNovo.get(v2[j]);
      if (st && st > 1) preostaleNovo.set(v2[j], st - 1);
      else preostaleNovo.delete(v2[j]);
      i++;
      j++;
    } else if (i < v1.length && (j >= v2.length || !preostaleNovo.has(v1[i]))) {
      rezultat.push("-" + v1[i]);
      i++;
    } else if (j < v2.length) {
      rezultat.push("+" + v2[j]);
      const st = preostaleNovo.get(v2[j]);
      if (st && st > 1) preostaleNovo.set(v2[j], st - 1);
      else preostaleNovo.delete(v2[j]);
      j++;
    }
  }
  return rezultat;
}

/**
 * Razcleni GitHub URL oblike https://github.com/<owner>/<repo> ali .../tree/<ref>.
 * Naloga 46: ista razclemba kot pogovor in preberi_github (razberiPovezavoGithub), tu samo prevod v obliko za zipball.
 */
export function razclenGithubPovezavo(
  url: string,
): { ok: true; owner: string; repo: string; ref?: string } | { ok: false; napaka: string } {
  if (typeof url !== "string") return { ok: false, napaka: "Povezava mora biti niz." };
  const p = razberiPovezavoGithub(url);
  if (!p) {
    return { ok: false, napaka: "Povezava mora biti na repozitorij github.com (npr. https://github.com/lastnik/repozitorij ali .../tree/<veja>)." };
  }
  let ref: string | undefined;
  if (p.vrsta === "tree") {
    ref = p.deli.join("/");
    if (!/^[A-Za-z0-9._/-]{1,100}$/.test(ref)) {
      return { ok: false, napaka: "Neveljaven sklic na vejo (ref): " + varnoBesedilo(ref) };
    }
  }
  return { ok: true, owner: p.lastnik, repo: p.repo, ...(ref ? { ref } : {}) };
}
