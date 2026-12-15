/** 0.2.46 narek v tuje polje (po Wispr): prepis SAMO z lokalnim RSDO; ce ni pripravljen, napaka - nikoli oblak. */
import { requireOwner } from "./auth.server.ts";
import { ocistiNarek } from "./ciscenje-nareka.ts";
import { DOVOLJEN_ZVOK, NAJVEC_ZVOKA_B64 } from "./glas-pogovor.server.ts";
import { prepisiRsdo, type OdvisnostiRsdo } from "./rsdo-motor.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { preberiStanjeStrok } from "./stroke.server.ts";
import { popraviPrepoznavoIzrazov } from "./stroke.ts";

export type IzidNareka = { ok: true; besedilo: string } | { ok: false; sporocilo: string };

export async function narekIzRsdo(zvokB64: string, mime: string, dir?: string, odv: OdvisnostiRsdo = {}): Promise<IzidNareka> {
  if (!DOVOLJEN_ZVOK.test(mime)) return { ok: false, sporocilo: "Oblika zvoka ni podprta." };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(zvokB64) || zvokB64.length < 200) return { ok: false, sporocilo: "Posnetek je prekratek." };
  if (zvokB64.length > NAJVEC_ZVOKA_B64) return { ok: false, sporocilo: "Posnetek je predolg. Govorite do eno minuto." };
  const surovo = await prepisiRsdo(Buffer.from(zvokB64, "base64"), mime, { ciscenje: false, ...odv });
  if (!surovo) return { ok: false, sporocilo: "Lokalni slovenski prepis (dodatek Slovenski) ni pripravljen. Narek ne gre v oblak." };
  const stroke = await preberiStanjeStrok(resolveDataDir(dir)).catch(() => null);
  const { besedilo } = ocistiNarek(stroke ? popraviPrepoznavoIzrazov(stroke, surovo) : surovo);
  return besedilo ? { ok: true, besedilo } : { ok: false, sporocilo: "Nisem slišala govora." };
}

export async function narekLokalno(zvokB64: string, mime: string, token: string | null, dir?: string): Promise<IzidNareka> {
  await requireOwner(token, resolveDataDir(dir));
  return narekIzRsdo(zvokB64, mime, dir);
}
