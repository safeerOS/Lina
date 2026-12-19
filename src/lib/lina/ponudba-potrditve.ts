/**
 * C4 (pregled svetovalca): ena sama presoja, ali Linino sporočilo čaka lastnikov »da/ne«. Prej je odjemalec ugibal iz besedila na dveh
 * mestih (z različico brez strešice, ki se je že razšla). Zdaj strežnik ob zapisu sporočila postavi strukturirano polje
 * `cakaPotrditev`, odjemalec pa za starejše zapise uporabi isto funkcijo.
 */
/** Odgovor povezave OS (povezava-os.server.ts, asistentPogovor z izPovezaveOS): potrditev je samo lastnikova, v Lini. */
export const POTRDI_V_LINI = "Potrdi v Lini.";

/**
 * Dejanje zunanjega pomocnika (MCP) potrdi samo ta fraza, nikoli goli »da«: odjemalec izbere, kdaj se vprasanje pojavi, zato bi lahko
 * pristalo tik pred »da«, ki je namenjen drugemu vprasanju. Besedilo vprasanja jo izrecno navede.
 */
export const FRAZA_MCP = "da, pomočnik";
/** Konec vsakega vprasanja MCP (konec, ker je besedilo pred njim lahko tuje: ime elementa, vpis odjemalca). */
export const KONEC_MCP = `. Odgovorite »${FRAZA_MCP}« (velja 1 minuto).`;
/** Malo, brez stresic in locil (tipkano ali prepisano iz govora). */
export const brezLocil = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\p{P}\s]+/gu, " ").trim();
/** Vprasanje, ki zahteva frazo: vmesnik ob njem nima gumba »Potrdi« (klik, namenjen prejsnjemu vprasanju, bi potrdil dejanje MCP). */
export const jeVprasanjeMcp = (besedilo: string): boolean => besedilo.endsWith(KONEC_MCP);
export const jePotrditevMcp = (besedilo: string): boolean => /^(?:lina )?da pomocnik$/.test(brezLocil(besedilo));

export function jePonudbaPotrditve(besedilo: string): boolean {
  const b = besedilo.normalize("NFC");
  return /(?:čaka|caka)\s+(?:vašo|vaso)\s+potrditev|Odgovorite\s+(?:z\s+)?»da(?:, pomočnik)?«|odgovorite\s+»da«|Shranim\?\s+Odgovorite\s+»da«|reply\s+(?:with\s+)?["»]yes["«]|awaiting\s+your\s+confirmation/i.test(b);
}
