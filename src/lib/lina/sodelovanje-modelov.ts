/**
 * Sodelovanje več API in lokalnih modelov (zamisel Orca, MIT: koordinator -> delavci -> pregled/sinteza).
 * Omogoča, da pri zahtevnih nalogah ali izrecni zahtevi sodelujeta dva različna modela
 * (npr. oblačni API + lokalni Ollama/llama.cpp ali dva različna API ponudnika) v eno preverjeno rešitev.
 * Strogo samo za asistentko (nikoli dostopno tajnici / telefonskim klicem).
 */

export type VlogaSodelovanja = "graditelj" | "pregledovalec" | "koordinator";

export type RezultatDelavca = {
  oznaka: string;
  vloga: VlogaSodelovanja;
  ok: boolean;
  besedilo: string;
};

export type IzidSodelovanja = {
  ok: boolean;
  besedilo: string;
  sodelujoci: string[];
  opomba: string;
};

const SODELOVANJE_RE =
  /\b(sodelovanje\s+modelov|sodeluj(?:ta|te)?\s+(?:z|med\s+seboj)|preveri\s+z\s+drugim\s+modelom|drugo\s+mnenje|svet\s+modelov|primerjaj\s+model[ae]|zdru[zž]i\s+model[ae]|skupaj\s+z\s+lokalnim\s+modelom|multi-?model|second\s+opinion|cross-?check\s+with\s+another\s+model|orca\s+mode)\b/i;

/** Ali lastnik izrecno zahteva sodelovanje več modelov (API + lokalni ali dva različna API ponudnika). */
export function jeZahtevaZaSodelovanje(besedilo: string): boolean {
  return SODELOVANJE_RE.test(besedilo);
}

/** Zgradi kratek, usmerjen poziv za drugega delavca (pregledovalca), ki neodvisno preveri prvi osnutek. */
export function pozivZaPregledovalca(vprasanje: string, osnutek: string, jezik: "sl" | "en" = "sl"): { system: string; text: string } {
  if (jezik === "en") {
    return {
      system:
        "You are an independent second-opinion reviewer in a multi-model team. " +
        "Inspect the draft answer for factual errors, missing edge cases, or unclear steps. " +
        "Return a concise improved answer (or confirm it is solid and add only high-value corrections). Never repeat boilerplate.",
      text: `Owner request:\n${vprasanje.slice(0, 1500)}\n\nDraft from Worker 1:\n${osnutek.slice(0, 4000)}\n\nProvide the verified, improved final answer:`,
    };
  }
  return {
    system:
      "Si neodvisni pregledovalec v ekipi več modelov (koordinator + delavci). " +
      "Preglej osnutek prvega modela glede napak, slepih peg ali manjkajočih korakov. " +
      "Vrni jedrnat, izboljšan končni odgovor v slovenščini (če je osnutek že dober, ga ohrani in dodaj le bistvene dopolnitve). Brez nepotrebnega ponavljanja.",
    text: `Zahteva lastnika:\n${vprasanje.slice(0, 1500)}\n\nOsnutek 1. modela:\n${osnutek.slice(0, 4000)}\n\nNapiši preverjen in izboljšan končni odgovor:`,
  };
}

/**
 * Orkestrira sodelovanje dveh modelov (delavec 1 = glavni API/lokalni, delavec 2 = drugi ponudnik ali lokalni motor).
 * Če drugi model ni dosegljiv ali odpove, varno vrne rezultat prvega modela brez izgube odgovora.
 */
export async function izvediSodelovanjeModelov(
  vprasanje: string,
  glavniOsnutek: string,
  oznakaGlavnega: string,
  oznakaDrugega: string,
  klicDrugega: (poziv: { system: string; text: string }) => Promise<{ ok: boolean; text: string }>,
  jezik: "sl" | "en" = "sl",
): Promise<IzidSodelovanja> {
  const cistiOsnutek = glavniOsnutek.trim();
  if (!cistiOsnutek) {
    return { ok: false, besedilo: "", sodelujoci: [oznakaGlavnega], opomba: "" };
  }
  try {
    const pregled = await klicDrugega(pozivZaPregledovalca(vprasanje, cistiOsnutek, jezik));
    if (pregled.ok && pregled.text.trim().length >= 12) {
      const sodelujoci = [oznakaGlavnega, oznakaDrugega];
      const opomba =
        jezik === "en"
          ? `Multi-model collaboration: ${oznakaGlavnega} (draft) + ${oznakaDrugega} (review)`
          : `Sodelovanje modelov: ${oznakaGlavnega} (osnutek) + ${oznakaDrugega} (pregled)`;
      return { ok: true, besedilo: pregled.text.trim(), sodelujoci, opomba };
    }
  } catch {
    /* drugi model ni dosegljiv - ohranimo prvi osnutek */
  }
  return {
    ok: true,
    besedilo: cistiOsnutek,
    sodelujoci: [oznakaGlavnega],
    opomba:
      jezik === "en"
        ? `Second model (${oznakaDrugega}) was unavailable; answered by ${oznakaGlavnega}.`
        : `Drugi model (${oznakaDrugega}) trenutno ni dosegljiv; odgovoril je ${oznakaGlavnega}.`,
  };
}
