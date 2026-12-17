/**
 * C4 (pregled svetovalca): ena sama presoja, ali Linino sporočilo čaka lastnikov »da/ne«. Prej je odjemalec ugibal iz besedila na dveh
 * mestih (z različico brez strešice, ki se je že razšla). Zdaj strežnik ob zapisu sporočila postavi strukturirano polje
 * `cakaPotrditev`, odjemalec pa za starejše zapise uporabi isto funkcijo.
 */
/** Odgovor povezave OS (povezava-os.server.ts, asistentPogovor z izPovezaveOS): potrditev je samo lastnikova, v Lini. */
export const POTRDI_V_LINI = "Potrdi v Lini.";

export function jePonudbaPotrditve(besedilo: string): boolean {
  const b = besedilo.normalize("NFC");
  return /(?:čaka|caka)\s+(?:vašo|vaso)\s+potrditev|Odgovorite\s+(?:z\s+)?»da«|odgovorite\s+»da«|Shranim\?\s+Odgovorite\s+»da«|reply\s+(?:with\s+)?["»]yes["«]|awaiting\s+your\s+confirmation/i.test(b);
}
