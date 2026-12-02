/**
 * Napredni načini asistentke Line 0.2.22 (čista lastna koda Safeer):
 * 1) Več-stopenjska n8n avtomatizacija v enem koraku (sprožilec -> pogoj IF -> obdelava -> akcija + obravnava napak) z validacijo povezav.
 * 2) Globoko raziskovanje (Deep Research): prednost primarnih virov, navzkrižno preverjanje, stroga ločitev dejstev od sklepov.
 * 3) Napredna vizualizacija in mikro-interakcije pri frontend načrtovanju (6 stanj, časovnice 150-250 ms, dostopnost WCAG AA).
 * Strogo samo za asistentko (nikoli dostopno tajnici / telefonskim klicem).
 */

export type KorakN8n = {
  id: string;
  ime: string;
  vrsta: "sprozilec" | "pogoj" | "obdelava" | "akcija" | "napaka";
  tipVozlisca: string;
  parametri?: Record<string, string | number | boolean>;
};

export type VecstopenjskiTokN8n = {
  name: string;
  active: false; // varnostno pravilo: nov tok je vedno neaktiven do izrecne potrditve lastnika
  nodes: Array<{
    id: string;
    name: string;
    type: string;
    typeVersion: number;
    position: [number, number];
    parameters: Record<string, string | number | boolean>;
  }>;
  connections: Record<string, { main: Array<Array<{ node: string; type: "main"; index: number }>> }>;
};

export type ValidacijaN8n = {
  veljaven: boolean;
  napake: string[];
};

const N8N_RE = /(?<![\p{L}\d])(?:n8n|avtomatizacij\p{L}*|workflow|delovni\s+tok|webhook\s+tok|spro[zž]il\p{L}*)(?![\p{L}\d])/iu;
const DEEP_RESEARCH_RE =
  /(?<![\p{L}\d])(?:globok\p{L}*\s+razi[sš][cč]\p{L}*|globok\p{L}*\s+razisk\p{L}*|deep\s+research|primarn\p{L}*\s+vir\p{L}*|preveri\s+vir\p{L}*|neizpodbitn\p{L}*\s+dejstv\p{L}*|primerjaln\p{L}*\s+analiz\p{L}*|fact-?check|primary\s+sources?)(?![\p{L}\d])/iu;
const UI_VIZ_RE =
  /(?<![\p{L}\d])(?:mikro-?interakcij\p{L}*|micro-?interactions?|frontend\s+na[cč]rt\p{L}*|vizualizacij\p{L}*\s+vmesnik\p{L}*|dizajn\s+zaslon\p{L}*|ui\/ux|ux\/ui|uporabni[sš]k\p{L}*\s+izku[sš]nj\p{L}*|animacij\p{L}*\s+vmesnik\p{L}*)(?![\p{L}\d])/iu;

export function jeN8nAvtomatizacijaZahteva(besedilo: string): boolean {
  return N8N_RE.test(besedilo);
}

export function jeGlobokoRaziskovanje(besedilo: string): boolean {
  return DEEP_RESEARCH_RE.test(besedilo);
}

export function jeUiVizualizacija(besedilo: string): boolean {
  return UI_VIZ_RE.test(besedilo);
}

/**
 * V enem koraku zgradi veljaven več-stopenjski n8n delovni tok (sprožilec -> pogoj -> obdelava -> akcija + veja za napake).
 * Tok je vedno ustvarjen kot neaktiven (active: false), dokler ga lastnik izrecno ne potrdi.
 */
export function zgradiVecstopenjskiN8nTok(naslov: string, koraki: KorakN8n[]): VecstopenjskiTokN8n {
  const cistNaslov = naslov.trim().slice(0, 120) || "Lina avtomatizacija";
  const nodes = koraki.map((k, idx) => ({
    id: k.id.trim() || `n-${idx + 1}`,
    name: k.ime.trim() || `Korak ${idx + 1}`,
    type: k.tipVozlisca.trim() || "n8n-nodes-base.noOp",
    typeVersion: 1,
    position: [200 + idx * 240, k.vrsta === "napaka" ? 420 : 240] as [number, number],
    parameters: { ...(k.parametri ?? {}) },
  }));

  const connections: VecstopenjskiTokN8n["connections"] = {};
  const glavniKoraki = koraki.filter((k) => k.vrsta !== "napaka");
  const napakaKorak = koraki.find((k) => k.vrsta === "napaka");

  for (let i = 0; i < glavniKoraki.length - 1; i++) {
    const iz = glavniKoraki[i]!;
    const v = glavniKoraki[i + 1]!;
    const izhodi: Array<Array<{ node: string; type: "main"; index: number }>> = [[{ node: v.ime.trim(), type: "main", index: 0 }]];
    if (iz.vrsta === "pogoj" && napakaKorak) {
      izhodi.push([{ node: napakaKorak.ime.trim(), type: "main", index: 0 }]);
    }
    connections[iz.ime.trim()] = { main: izhodi };
  }

  return { name: cistNaslov, active: false, nodes, connections };
}

/** Preveri strukturno veljavnost več-stopenjskega n8n toka pred predlogom lastniku (brez podvojenih imen, brez visečih povezav). */
export function validirajN8nTok(tok: VecstopenjskiTokN8n): ValidacijaN8n {
  const napake: string[] = [];
  if (!tok.name.trim()) napake.push("Manjka ime toka.");
  if (tok.active !== false) napake.push("Nov n8n tok mora biti neaktiven (active: false) do potrditve lastnika.");
  if (tok.nodes.length < 2) napake.push("Več-stopenjski tok mora imeti vsaj 2 vozlišči (sprožilec in akcijo).");

  const imena = new Set<string>();
  const idji = new Set<string>();
  for (const n of tok.nodes) {
    if (!n.name.trim()) napake.push("Vozlišče nima imena.");
    if (imena.has(n.name)) napake.push(`Podvojeno ime vozlišča: ${n.name}`);
    imena.add(n.name);
    if (idji.has(n.id)) napake.push(`Podvojen ID vozlišča: ${n.id}`);
    idji.add(n.id);
  }

  for (const [vir, p] of Object.entries(tok.connections)) {
    if (!imena.has(vir)) napake.push(`Povezava iz neobstoječega vozlišča: ${vir}`);
    for (const veja of p.main ?? []) {
      for (const cilj of veja) {
        if (!imena.has(cilj.node)) napake.push(`Povezava kaže na neobstoječe vozlišče: ${cilj.node}`);
        if (cilj.node === vir) napake.push(`Samopovezava (zanka) na vozlišču: ${vir}`);
      }
    }
  }
  return { veljaven: napake.length === 0, napake };
}

/** Sestavi namenska navodila za aktivne napredne načine (n8n, Deep Research, UI mikro-interakcije). */
export function odsekNaprednihNacinov(besedilo: string, jezik: "sl" | "en" = "sl"): string {
  const deli: string[] = [];

  if (jeN8nAvtomatizacijaZahteva(besedilo)) {
    deli.push(
      jezik === "en"
        ? "Multi-step n8n automation mode: design the complete end-to-end workflow in ONE clear step (Trigger -> IF/Filter -> Transform -> Action + Error branch). List every node, connection, and required credential clearly. Keep new workflows inactive (active: false) until explicit owner confirmation."
        : "Način več-stopenjske n8n avtomatizacije: v ENEM preglednem koraku pripravi celoten tok (Sprožilec -> Pogoj/IF -> Obdelava -> Akcija + veja za napake). Jasno navedi vozlišča, povezave in potrebne poverilnice. Nov tok je vedno neaktiven do izrecne potrditve lastnika.",
    );
  }

  if (jeGlobokoRaziskovanje(besedilo)) {
    deli.push(
      jezik === "en"
        ? "Deep Research mode (primary-source discipline): 1) Decompose the question into concrete sub-questions; 2) Prioritize primary sources (official docs, specs, RFCs, code, papers, official filings) over secondary summaries; 3) Separate 'Verified facts (with source + date)' from 'Inferences / open uncertainties'. Never invent citations, numbers, or dates."
        : "Način globokega raziskovanja (primarni viri): 1) Razčleni vprašanje na konkretna podvprašanja; 2) Daj prednost primarnim virom (uradna dokumentacija, specifikacije, izvorna koda, objave) pred posrednimi povzetki; 3) Strogo loči razdelek »Preverjena dejstva (vir + datum)« od »Sklepi in odprte negotovosti«. Nikoli ne izmišljaj virov, številk ali datumov.",
    );
  }

  if (jeUiVizualizacija(besedilo)) {
    deli.push(
      jezik === "en"
        ? "Advanced UI & micro-interactions mode: specify all 6 interaction states (default, hover, focus-visible, active, loading, empty/error), concrete transition timings (150-250 ms ease-out, respecting prefers-reduced-motion), touch targets (>= 44x44 px), WCAG AA contrast (>= 4.5:1), and clear visual hierarchy."
        : "Način napredne vizualizacije in mikro-interakcij: za vsak ključni element določi vseh 6 stanj (privzeto, hover, fokus, aktivno, nalaganje, prazno/napaka), konkretne časovnice prehodov (150–250 ms ease-out z upoštevanjem prefers-reduced-motion), tarče za dotik (>= 44×44 px), kontrast WCAG AA (>= 4,5:1) in jasno tipografsko hierarhijo.",
    );
  }

  return deli.length ? `\n\n${deli.join("\n\n")}` : "";
}
