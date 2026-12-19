// Orodje orkestratorja za svetovalca. Loceno od svetovalec.server.ts: tega uvozi tudi pot tajnice (klici), ki ne sme doseci orkestratorja.
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { brezOmejitve, IME_ORODJA_SVETOVALCA, NAJVEC_VPRASANJ_NA_NALOGO, stejVprasanje, vprasajSvetovalca } from "./svetovalec.server.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";

export const orodjeSvetovalca = (root: string): OrodjeOrkestratorja => {
  const stevec = new Map<string, number>();
  return {
    // zunanje: v okuženi nalogi in po branju zasebnih podatkov čaka lastnika; v čisti nalogi vpraša sam (lastnik 11. 12. 2026)
    razred: "zunanje",
    potrditevZa: async () => false,
    potrditevPoZasebnih: true,
    samoBere: true,
    definicija: {
      ime: IME_ORODJA_SVETOVALCA,
      opis: "Vprasaj zmogljivejsi model za nasvet, kadar se ti zatakne ali nisi prepričan (nacrt, napaka, presoja). Vidi SAMO tvoje vprasanje, zato napisi vse potrebno; skrivnosti in osebnih podatkov ne pošiljaj.",
      parametri: { type: "object", properties: { vprasanje: { type: "string" } }, required: ["vprasanje"] },
    },
    izvedi: async (a, k) => {
      if (!(await brezOmejitve(root)) && !stejVprasanje(stevec, k.nalogaId)) return { ok: false, napaka: `Svetovalec je za to nalogo dobil že ${NAJVEC_VPRASANJ_NA_NALOGO} vprašanj; nadaljuj sam.` };
      const vprasanje = String(a.vprasanje ?? "");
      k.obvesti?.(`Vprašam svetovalca: ${zakrijZaPosiljanje(vprasanje).besedilo.replace(/\s+/g, " ").slice(0, 400)}`);
      const r = await vprasajSvetovalca(vprasanje, root, undefined, undefined, k.signal);
      return r.ok ? { ok: true, rezultat: `Nasvet (${r.kdo}), preveri ga:\n${r.nasvet}` } : { ok: false, napaka: r.napaka };
    },
  };
};
