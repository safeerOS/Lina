/**
 * Potrditve MCP na obeh napravah (lastnik 27. 12. 2026): cakajoce dejanje gre tudi v shrambo vprasanj, da ga racunalnik in telefon
 * vidita sproti in v obvestilu. Izvedba ostane pri lokalnih ukazih. Telefon sme zavrniti, ne sme dovoliti (vrsta mcp). Lastnik na
 * racunalniku sme dovoliti z geslom. Fraza v pogovoru ostane veljavna; odjemalec MCP se vedno ne potrdi.
 */
import { izvediLokalniUkaz, nastaviPoslusalcaMcp, potrdiCakajociMcp, PREMISLEK_MCP_MS, stanjePotrditveMcp, umakniPotrditevMcp, type OdvisnostiLokalnih, type UkazMcp } from "./lokalni-ukazi.server.ts";
import { odpriTekVLini, stanjeVprasanjZaRoot, zapriOdgovorjenoDrugje, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { VnosZaslona } from "./vprasanja-agentov.ts";

const TEK_MCP = "mcp";
const odprta = new WeakMap<object, { id: string; root: string; odv: OdvisnostiLokalnih }>();
const poRoot = new Map<string, object>();

nastaviPoslusalcaMcp((root, ukaz, izid) => {
  const moje = odprta.get(ukaz);
  if (!moje || moje.root !== root) return;
  odprta.delete(ukaz);
  if (poRoot.get(root) === ukaz) poRoot.delete(root);
  zapriOdgovorjenoDrugje(root, moje.id, izid === "potrjeno" ? "dovoli" : "zavrni", "pogovor");
});

async function pocakajPremislek(root: string, ukaz: object): Promise<void> {
  const s = stanjePotrditveMcp(root, ukaz);
  if (s.stanje !== "caka_potrditev") return;
  const ostane = PREMISLEK_MCP_MS - (Date.now() - s.cas);
  if (ostane > 0) await new Promise((r) => setTimeout(r, ostane));
}

export function premostiPotrditevMcp(root: string, ukaz: UkazMcp, vprasanje: string, odv: OdvisnostiLokalnih = {}): void {
  const prej = poRoot.get(root);
  if (prej && prej !== ukaz) {
    const staro = odprta.get(prej);
    if (staro) {
      odprta.delete(prej);
      zapriOdgovorjenoDrugje(root, staro.id, "zavrni", "mcp");
    }
  }
  odpriTekVLini(root, TEK_MCP, "", true);
  const { id, odgovor } = zastaviVprasanjeVLini(root, TEK_MCP, "mcp", new VnosZaslona({ besedilo: vprasanje, zeton: vprasanje.slice(0, 80), tvegano: true, samoZavrni: false }), 60_000, "mcp");
  const nastalo = stanjeVprasanjZaRoot(root).vprasanja.find((v) => v.id === id && v.stanje === "caka");
  if (!nastalo) return;
  odprta.set(ukaz, { id, root, odv });
  poRoot.set(root, ukaz);
  void odgovor.then(async (r) => {
    const moje = odprta.get(ukaz);
    if (!moje || moje.id !== id) return;
    odprta.delete(ukaz);
    if (poRoot.get(root) === ukaz) poRoot.delete(root);
    if (r.dovoli && r.kdo === "lastnik") {
      await pocakajPremislek(root, ukaz);
      const u = potrdiCakajociMcp(root, ukaz);
      if (!u) return;
      const iz = await izvediLokalniUkaz(root, u, moje.odv).catch(() => undefined);
      // naloga pripravi listino, ki jo lastnik potrdi z »da«: sporocilo z njo mora v pogovor, kot po frazi
      if (iz && u.vrsta === "naloga_mcp") {
        const { zapisiLokalniUkaz } = await import("./asistent-pogovor.server.ts");
        await zapisiLokalniUkaz(root, u, "Dovoljeno na kartici: naloga zunanjega pomočnika", iz).catch(() => undefined);
      }
      return;
    }
    if (!r.dovoli) umakniPotrditevMcp(root, ukaz);
  });
}
