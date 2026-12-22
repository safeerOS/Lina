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

/** Vprasanje lokalnega ukaza (klik, snemanje, program, MCP): rok steje lokalni-ukazi.server.ts, po njem besedilo ne velja vec. */
export const jeLokalnoVprasanje = (besedilo: string): boolean => /Odgovorite »da(?:, pomočnik)?« \(velja \d minut[eo]\)\.|Answer "yes" \(valid for \d minutes?\)\./.test(besedilo);

/**
 * Oznaka cakajocega predloga n8n v Lininem sporocilu. EN vir resnice (krog 5, 20. 12. 2026): po njej streznik sprejme goli »da«
 * (n8n.server.ts, obdelajNeposredniN8n) in po njej sporocilo dobi oznako cakaPotrditev. Tu (ne v n8n.ts), ker to datoteko bere tudi odjemalec.
 */
const OZNAKA_N8N = /\(n8n ID: ([a-f0-9]{16})\)/i;
export function jeSporociloPotrditveN8n(besedilo: string): string | null {
  return OZNAKA_N8N.exec(besedilo)?.[1]?.toLowerCase() ?? null;
}

export function jePonudbaPotrditve(besedilo: string): boolean {
  if (jeSporociloPotrditveN8n(besedilo) !== null) return true;
  const b = besedilo.normalize("NFC");
  // pregled delte 3 (20. 12. 2026): tudi vprasanje cevovoda izdaje (»Odgovori z **»da«**«, »Reply **yes**«); druga mreza, prva je oznaka streznika
  return /(?:čaka|caka)\s+(?:vašo|vaso)\s+potrditev|odgovori(?:te)?\s+(?:z\s+)?(?:\*\*)?»da(?:, pomočnik)?«|reply\s+(?:with\s+)?(?:\*\*yes\*\*|["»]yes["«])|awaiting\s+your\s+confirmation/i.test(b);
}

/** Besedilo brez Lininih opomb v oklepaju na koncu (opomba ima lahko oklepaj tudi v sebi). */
function brezOpomb(besedilo: string): string {
  let b = besedilo.trimEnd();
  while (b.endsWith(")")) {
    let i = b.length - 1;
    for (let odprtih = 0; i >= 0; i--) {
      if (b[i] === ")") odprtih += 1;
      else if (b[i] === "(" && --odprtih === 0) break;
    }
    if (i < 0) break;
    b = b.slice(0, i).trimEnd();
  }
  return b;
}
/** Vprasanje, na katero »da« ali »ne« ni odgovor (»Kako vam lahko še pomagam?«): dejanja, ki caka lastnika, ne skrije. */
const ODPRTO_VPRASANJE = /(?:^|[.!?:;\n]\s*)(?:(?:in|pa|and|so)\s+)?(?:kako|kaj|kdaj|kje|kam|kdo|komu|koga|kater\p{L}*|koliko|zakaj|how|what|when|where|who|which|why)(?!\p{L})[^.!?:;\n]*\?["»«”*_]*$/iu;

/** Linino sporocilo, na katero lastnikov »da« ali »ne« odgovarja: caka potrditev ali se konca z vprasanjem, na katero se tako odgovori. */
export function jeVprasanje(s: { besedilo: string; cakaPotrditev?: true }): boolean {
  if (s.cakaPotrditev === true || jePonudbaPotrditve(s.besedilo)) return true;
  const konec = brezOpomb(s.besedilo).slice(-400);
  return /\?["»«”*_]*$/.test(konec) && !ODPRTO_VPRASANJE.test(konec);
}

/**
 * Oznaka cakaPotrditev ob zapisu v pogovor. `vezanaListina`: ta zapis veze ponujeno listino na ZADNJE Linino sporocilo (»da« jo potem
 * potrdi po casu sporocila, ne po besedilu), zato to sporocilo dobi oznako tudi, ce vabila v besedilu ni (krog 5, 20. 12. 2026).
 */
export function oznaciCakajoce<T extends { vloga: string; besedilo: string }>(nova: readonly T[], vezanaListina: boolean): Array<T & { cakaPotrditev?: true }> {
  const zadnja = vezanaListina ? nova.map((x) => x.vloga).lastIndexOf("lina") : -1;
  return nova.map((x, i) => (x.vloga === "lina" && (i === zadnja || jePonudbaPotrditve(x.besedilo)) ? { ...x, cakaPotrditev: true as const } : x));
}
