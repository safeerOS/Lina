/**
 * Svetovalci kot možgani tudi za besedilne poti brez API ključa (lastnik 19. 12. 2026: »Nimamo še lokalnega modela, zato se trenutno
 * osredotočimo, da vse zmorejo svetovalci kot možgani«). Pot z možgani ostane prva; ta pomočnik je rezerva, ko pogovorBrain vrne null.
 * Varovala so ista kot pri vodji: vodjaSvetovalec vrne null ob »Samo moje naprave«, lokalnem modelu ali lastnem strežniku; besedilo tretjih
 * (stran, pošta, drevo okna, datoteka) gre v oblak samo, če zasebno pravilo to dovoli.
 */
import { vodjaSvetovalec, type Vodja } from "./svetovalec-vodja.server.ts";
import { razlogZasebno, zasebnoVOblakDovoljeno } from "./zasebno-varovala.server.ts";

export type IzidBesedilaSvetovalca = { ok: true; besedilo: string; kdo: string } | { ok: false; razlog: string };

export type OdvBesedila = { vodja?: (root: string) => Promise<Pick<Vodja, "pogovor"> | null>; zasebnoDovoli?: (root: string, naloga?: string) => Promise<boolean> };

/** null = ni označenega svetovalca (ali velja »Samo moje naprave« ali lokalni model): klicatelj obdrži svoje sporočilo »ni možganov«. */
export async function besediloPrekSvetovalca(
  root: string,
  sistem: string,
  besedilo: string,
  o: { podatkiTretjih: boolean; naloga?: string; kaj?: string; signal?: AbortSignal; brezPosveta?: boolean },
  odv: OdvBesedila = {},
): Promise<IzidBesedilaSvetovalca | null> {
  const vodja = await (odv.vodja ?? vodjaSvetovalec)(root).catch(() => null);
  if (!vodja) return null;
  if (o.podatkiTretjih && !(await (odv.zasebnoDovoli ?? zasebnoVOblakDovoljeno)(root, o.naloga).catch(() => false))) {
    return { ok: false, razlog: await razlogZasebno(root, o.kaj ?? "prebranih podatkov").catch(() => "Zasebno pravilo: podatkov ne pošiljam v oblak.") };
  }
  const r = await (o.brezPosveta ? vodja.pogovor(sistem, besedilo, o.signal, { brezPosveta: true }) : vodja.pogovor(sistem, besedilo, o.signal));
  return r.ok ? { ok: true, besedilo: r.besedilo, kdo: r.kdo } : { ok: false, razlog: "Svetovalec ni odgovoril: preverite prijavo v programu in omejitev naročnine." };
}
