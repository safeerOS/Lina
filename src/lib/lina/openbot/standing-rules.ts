/**
 * Pravila odobritev, varne predaje in berljive oznake dejanj (po vzoru CopilotKit/OpenBot).
 *
 * Adapted from CopilotKit/OpenBot (`shared/standing-rule.ts`, `shared/approval-outcomes.ts`,
 * `shared/tool-name.ts`), MIT License, Copyright (c) 2026 CopilotKit.
 */

import { izArgumentov } from "../stavek-dejanja.ts";

export type NacinOdobritve = "enkrat" | "naloga" | "mapa" | "prevzemi" | "zavrni";

/** Orodja/dejanja, kjer OpenBot nikoli ne ponudi stalnega dovoljenja "Vedno/Za to nalogo". */
const VEDNO_PO_KORAKIH = new Set([
  "poslji_eposto",
  "poslji_sporocilo",
  "poslji_slack",
  "mcp_poklici",
  "izbrisi_datoteko",
  "git_potisni",
  "objavi",
  // »da« velja za en seznam premikov (orodje vprasa za vsak klic)
  "premakni_datoteke",
  // terminal v Orci: »da« za branje ali eno pisanje ne sme odobriti celotne naloge (neodvisni pregled izdaje 0.2.36, N6)
  "orca",
]);

const NEVARNI_VZORCI = /\b(rm\s+-|rmdir|shred|unlink|sudo|pkexec|doas|git\s+push|git\s+reset\s+--hard|apt\s+|npm\s+publish|curl\b.*\|\s*(?:bash|sh))\b/i;

/**
 * Ali je za ta korak dovoljeno ponuditi trajnejse dovoljenje ("Za to nalogo" / "Vedno v tej mapi")
 * ali pa zahteva izrecno potrditev vsakokrat (po OpenBot `offersStandingRule`).
 */
export function ponujaTrajnoDovoljenje(vnos: {
  orodje?: string;
  besedilo?: string;
  okuzeno?: boolean;
  predaja?: boolean;
}): boolean {
  if (vnos.okuzeno || vnos.predaja) return false;
  if (vnos.orodje && VEDNO_PO_KORAKIH.has(vnos.orodje)) return false;
  if (vnos.besedilo && NEVARNI_VZORCI.test(vnos.besedilo)) return false;
  return true;
}

/** Pretvori strojno ime orodja (npr. zapisi_datoteko) v berljivo frazo za uporabnika. */
export function pocloveciImeOrodja(ime: string): string {
  const besede = ime
    .replace(/[_-]+/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return besede ? besede.charAt(0).toUpperCase() + besede.slice(1) : ime;
}

/** Pretvori argumente orodja ali predogled v razumljive vrstice brez surovega JSON-a. */
export function oblikujPredogledDejanja(
  orodje: string,
  surovo: string,
  jezik: "sl" | "en" = "sl",
): { povzetek: string; pot?: string; podrobnosti: string } {
  const trimmed = surovo.trim();
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      if (orodje === "premakni_datoteke" && Array.isArray(obj.premiki)) {
        const pari = obj.premiki as Array<{ iz?: unknown; v?: unknown } | null>;
        // vsi pari, brez krajsanja: lastnik potrdi natanko ta seznam
        const vrstice = pari.map((x, i) => `${i + 1}. ${String(x?.iz)}\n   → ${String(x?.v)}`);
        if (obj.ustvariMape === true) vrstice.unshift(jezik === "en" ? "Missing folders will be created." : "Manjkajoče mape bodo ustvarjene.");
        return { povzetek: `${pocloveciImeOrodja(orodje)} (${pari.length})`, podrobnosti: vrstice.join("\n") };
      }
      if (orodje === "kopiraj_datoteke" && Array.isArray(obj.viri)) {
        // vsi viri, brez krajsanja: lastnik potrdi natanko ta seznam
        const vrstice = [`${jezik === "en" ? "To folder" : "V mapo"}: ${String(obj.mapa)}${typeof obj.ime === "string" ? ` (${obj.ime})` : ""}`, ...obj.viri.map((x, i) => `${i + 1}. ${String(x)}`)];
        if (obj.ustvariMape === true) vrstice.unshift(jezik === "en" ? "Missing folders will be created." : "Manjkajoče mape bodo ustvarjene.");
        return { povzetek: `${pocloveciImeOrodja(orodje)} (${obj.viri.length})`, podrobnosti: vrstice.join("\n") };
      }
      // cela skripta in vsi seznami (predogledZa orodja): lastnik potrdi natanko to
      if (orodje === "pozeni_skripto" && typeof obj.na_zaslonu === "string") return { povzetek: pocloveciImeOrodja(orodje), podrobnosti: obj.na_zaslonu };
      const pot = typeof obj.pot === "string" ? obj.pot : typeof obj.mapa === "string" ? obj.mapa : undefined;
      const ukaz = Array.isArray(obj.ukaz) ? izArgumentov(obj.ukaz.map(String)) : typeof obj.ukaz === "string" ? obj.ukaz : undefined;
      const naslov = typeof obj.naslov === "string" ? obj.naslov : typeof obj.cilj === "string" ? obj.cilj : undefined;
      const deli: string[] = [];
      if (pot) deli.push(`${jezik === "en" ? "Path" : "Pot"}: ${pot}`);
      if (ukaz) deli.push(`${jezik === "en" ? "Command" : "Ukaz"}: ${ukaz}`);
      if (naslov) deli.push(`${jezik === "en" ? "Target" : "Cilj"}: ${naslov}`);
      if (typeof obj.vsebina === "string") {
        const zn = obj.vsebina.length;
        const vzorec = obj.vsebina.slice(0, 220).replace(/\s+/g, " ").trim();
        deli.push(`${jezik === "en" ? "Content" : "Vsebina"} (${zn}): ${vzorec}${zn > 220 ? "…" : ""}`);
      }
      if (deli.length > 0) {
        return {
          povzetek: `${pocloveciImeOrodja(orodje)} — ${pot ?? ukaz ?? naslov ?? ""}`.trim(),
          pot,
          podrobnosti: deli.join("\n"),
        };
      }
    }
  } catch {
    /* Predogled je ze besedilo (iz vprasanja-agentov). */
  }
  return {
    povzetek: pocloveciImeOrodja(orodje),
    podrobnosti: trimmed,
  };
}

/** Odziv modelu, ko uporabnik zavrne dejanje (brez obvozov, po OpenBot DECLINED_BY_PERSON). */
export function sporociloZavrnitveModelu(jezik: "sl" | "en" = "sl"): string {
  return jezik === "en"
    ? "The owner declined this action, so it was not executed. Respect their choice and do not retry this action unless asked again."
    : "Lastnik je to dejanje zavrnil, zato ni bilo izvedeno. Spoštuj odločitev in dejanja ne ponavljaj brez novega naročila.";
}
