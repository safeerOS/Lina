/**
 * Samodejno iskanje in razresevanje projektnih map (lastnik 28. 11. 2026:
 * »Lina mora sama najti absolutne poti do map in poiskati mapo projekta,
 * v katerem se pogovarjam z njo«).
 * Komentarji brez sumnikov.
 */
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export const ZNANI_PROJEKTI = {
  racunalnik: "lina-racunalnik-0214",
  telefon: "lina-android-0214",
  outputs: "Documents/Codex/2026-09-09/po/outputs",
} as const;

/**
 * Poisce vse aktivne projektne mape lastnika (scratch, Codex, projekti).
 */
export async function poisciAktivneProjekte(dom?: string): Promise<string[]> {
  const home = dom ?? os.homedir();
  const korenine = [
    path.join(home, ".gemini/antigravity/scratch"),
    path.join(home, "Documents/Codex"),
    path.join(home, "projekti"),
    path.join(home, "Projects"),
  ];

  const najdeni: string[] = [];

  for (const koren of korenine) {
    if (!existsSync(koren)) continue;
    try {
      const vnosi = await readdir(koren, { withFileTypes: true });
      for (const v of vnosi) {
        if (v.isDirectory() && !v.name.startsWith(".")) {
          najdeni.push(path.join(koren, v.name));
        }
      }
    } catch {
      // preskoci nedostopne mape
    }
  }

  return najdeni;
}

/**
 * Samodejno razresi pot projekta glede na namig in kontekst sporocila.
 */
export async function razresiProjektnoMapo(
  namig: string | null | undefined,
  kontekst = "",
  dom?: string,
): Promise<string | null> {
  const home = dom ?? os.homedir();
  const ciscen = (namig ?? "").trim().replace(/^['"«»]+|['"«»]+$/g, "");
  const cistiKontekst = kontekst.toLowerCase();

  // 1. Neposredna pot z razresitvijo ~
  if (ciscen) {
    let razsirjena = ciscen;
    if (razsirjena.startsWith("~/")) {
      razsirjena = path.join(home, razsirjena.slice(2));
    } else if (razsirjena === "~") {
      razsirjena = home;
    }

    if (path.isAbsolute(razsirjena) && existsSync(razsirjena)) {
      try {
        const st = await stat(razsirjena);
        if (st.isDirectory()) return path.resolve(razsirjena);
        return path.dirname(path.resolve(razsirjena));
      } catch {
        // nadaljuj z iskanjem
      }
    }
  }

  // 2. Prepoznava glede na kljucne besede za telefon/Android
  const jeTelefon =
    /telefon|android|apk|kotlin|openline|mobiln|samsung|gradlew/i.test(ciscen) ||
    /telefon|android|apk|kotlin|openline|mobiln|samsung|gradlew/i.test(cistiKontekst);

  // 3. Prepoznava glede na kljucne besede za racunalnik/Lina 2/deb
  const jeRacunalnik =
    /ra[cč]unalnik|desktop|lina-racunalnik|lina2|lupina|deb|streznik|strežnik|frontend|vmesnik/i.test(ciscen) ||
    /ra[cč]unalnik|desktop|lina-racunalnik|lina2|lupina|deb|streznik|strežnik|frontend|vmesnik/i.test(cistiKontekst);

  // 4. Poisci v aktivnih projektih
  const projekti = await poisciAktivneProjekte(home);

  if (jeTelefon && !jeRacunalnik) {
    const najdenTel = projekti.find((p) => p.includes("lina-android") || p.includes("openline"));
    if (najdenTel) return najdenTel;
    const privzetaTel = path.join(home, ".gemini/antigravity/scratch/lina-android-0214");
    if (existsSync(privzetaTel)) return privzetaTel;
  }

  if (jeRacunalnik && !jeTelefon) {
    const najdenRac = projekti.find((p) => p.includes("lina-racunalnik") || p.includes("lina-lupina"));
    if (najdenRac) return najdenRac;
    const privzetaRac = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
    if (existsSync(privzetaRac)) return privzetaRac;
  }

  // 5. Iskanje po imenu mape v vseh najdenih projektih
  if (ciscen && ciscen !== "." && ciscen !== "Lina-Project" && ciscen !== "projekt") {
    const ujemanje = projekti.find((p) => path.basename(p).toLowerCase() === ciscen.toLowerCase() || p.toLowerCase().includes(ciscen.toLowerCase()));
    if (ujemanje) return ujemanje;

    // Preveri relativno pot v scratch mapi
    const vScratch = path.join(home, ".gemini/antigravity/scratch", ciscen);
    if (existsSync(vScratch)) return vScratch;
  }

  // 6. Privzeto: trenutni delovni projekt racunalnika (kjer se uporabnik pogovarja z Lino)
  const privzetaLina = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
  if (existsSync(privzetaLina)) return privzetaLina;

  return null;
}

export type InformacijeOKodi = {
  racunalnik: string | null;
  telefon: string | null;
  outputs: string | null;
  delovneKopije: string[];
  vsiProjekti: string[];
};

/**
 * Samodejno najde absolutne poti do kode programov (racunalnik, telefon, outputs, delovne kopije).
 */
export async function poisciIzvornoKodo(dom?: string): Promise<InformacijeOKodi> {
  const home = dom ?? os.homedir();
  const vsiProjekti = await poisciAktivneProjekte(home);

  let racunalnik: string | null = null;
  const privzetiRac = path.join(home, ".gemini/antigravity/scratch/lina-racunalnik-0214");
  if (existsSync(privzetiRac)) {
    racunalnik = privzetiRac;
  } else {
    racunalnik = vsiProjekti.find((p) => path.basename(p).startsWith("lina-racunalnik") && !p.includes("-delo-")) ?? null;
  }

  let telefon: string | null = null;
  const privzetiTel = path.join(home, ".gemini/antigravity/scratch/lina-android-0214");
  if (existsSync(privzetiTel)) {
    telefon = privzetiTel;
  } else {
    telefon = vsiProjekti.find((p) => (path.basename(p).startsWith("lina-android") || path.basename(p).startsWith("openline")) && !p.includes("-delo-")) ?? null;
  }

  let outputs: string | null = null;
  const privzetiOutputs = path.join(home, "Documents/Codex/2026-09-09/po/outputs");
  if (existsSync(privzetiOutputs)) {
    outputs = privzetiOutputs;
  } else {
    const najdenOutputs = vsiProjekti.find((p) => p.includes("outputs"));
    if (najdenOutputs) outputs = najdenOutputs;
  }

  const delovneKopije = vsiProjekti.filter((p) => p.includes("-delo-"));

  return {
    racunalnik,
    telefon,
    outputs,
    delovneKopije,
    vsiProjekti,
  };
}

/**
 * Prepozna, ali lastnik vprasa po poti ali lokaciji izvorne kode programov Line.
 */
export function vprasanjeOPotiKode(besedilo: string): boolean {
  const b = besedilo.trim().toLowerCase();
  if (!b) return false;

  const imaKodo = /kod[aeiou]|izvorn[aeiou]|repozitorij|program|progrsm|projekt|aplikacij/i.test(b);
  const imaPotAliKje = /pot[iea]?|map[aeiou]|kjer|kje\b|lokacij|najde[sš]?|najti|poi[sš][cč]i/i.test(b);
  const imaSebi = /tvoj|svoj|sebi|lin[aeiou]|računalnik|racunalnik|telefon|program|progrsm|aplikacij/i.test(b);

  if (imaKodo && imaPotAliKje && (imaSebi || b.includes("kje"))) {
    if (/ustvari.*kopij|naredi.*kopij|odstrani.*kopij/i.test(b)) return false;
    if (/razli[cč]ic/i.test(b) && !/pot|map|kod/i.test(b)) return false;
    return true;
  }
  return false;
}

/**
 * Sestavi jasen in avtoritativen odgovor z natancnimi potmi do izvorne kode.
 */
export function odgovorOIzvorniKodi(info: InformacijeOKodi): string {
  const deli: string[] = [
    "Da, točno vem, kje se nahaja izvorna koda mojih programov in projektov na tem računalniku:",
  ];

  if (info.racunalnik) {
    deli.push(`• Računalnik (Lina 2 / lupina deb): ${info.racunalnik}`);
  }
  if (info.telefon) {
    deli.push(`• Telefon (Lina Android / aplikacija apk): ${info.telefon}`);
  }
  if (info.outputs) {
    deli.push(`• Izhodni paketi in posodobitve: ${info.outputs}`);
  }
  if (info.delovneKopije.length > 0) {
    deli.push(`• Aktivne delovne kopije:\n  ${info.delovneKopije.map((d) => `– ${d}`).join("\n  ")}`);
  }

  deli.push("Poti vedno samodejno najdem in razrešim, zato me zanje ni treba nikoli spraševati.");
  return deli.join("\n");
}

