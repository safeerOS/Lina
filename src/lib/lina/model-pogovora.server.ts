/**
 * Model za stranska vprašanja o lastnikovem sporočilu (ali je naročilo, kateri urnik, kateri dan): isti kot za odgovor v pogovoru, ne model za programiranje. Lasten
 * strežnik za pogovor je zato tudi tu edini; ob njegovi napaki lastnikov stavek ne gre v oblak.
 */
import { nacrtMozganov, NALOGA_POGOVORA } from "./izbira-mozganov.server.ts";
import { idKandidata, nadomestki, type Kandidat } from "./izbira-mozganov.ts";
import { pogovorBrain } from "./keys.server.ts";
import type { KlicModela } from "./orkestrator.server.ts";
import { verigaAsistentke } from "./preklop-ponudnikov.server.ts";
import { jeIzlocen, stanjeNedelujocega } from "./preklop-ponudnikov.ts";
import { callProviderZOrodji, openaiBrezOrodij, type RezultatOrodij } from "./providers.ts";
import { vodjaSvetovalec } from "./svetovalec-vodja.server.ts";
import { zakrijZaModel } from "./zakrij-za-model.ts";

/** Odgovor je en kratek klic orodja; kdor ga v tem času ne da, naj ne zadržuje odgovora lastniku. */
const ROK_MS = 10_000;
/** Po sporočilu (njegov signal »Ustavi«): ali je model pravkar odpovedal in koliko je sporočilo nanj že čakalo. */
const sporocila = new WeakMap<AbortSignal, { odpovedal: boolean; cakal: Map<string, number> }>();

/** Koliko je to sporočilo na model že čakalo. Lasten strežnik je lahko samo počasen in nadomestka nima, zato mu ostane cel rok za odgovor. */
export const zeCakal = (signal: AbortSignal | undefined, m: Kandidat): number => (signal && m.provider !== "custom" && sporocila.get(signal)?.cakal.get(idKandidata(m))) || 0;

export function modelPogovora(root: string, besedilo: string, signal: AbortSignal): () => KlicModela {
  const s = sporocila.get(signal) ?? { odpovedal: false, cakal: new Map<string, number>() };
  sporocila.set(signal, s);
  return () => async (vprasanje, orodja, moznosti) => {
    const odpoved: RezultatOrodij = { ok: false, sporocilo: "Model ni odgovoril." };
    if (s.odpovedal) return odpoved;
    const konec = AbortSignal.any([AbortSignal.timeout(ROK_MS), ...(moznosti.signal ? [moznosti.signal] : [])]);
    const potekel = new Promise<null>((r) => konec.addEventListener("abort", () => r(null), { once: true }));
    const tece = { kdo: "", od: 0 };
    const klic = async (): Promise<RezultatOrodij> => {
      // 5/1: napaka branja nacrta NE sme v oblak (glava datoteke) — fail-closed; zakoniti null (lastnik dovoljuje oblak) ostane na dosedaji poti.
      const nacrtRez = await nacrtMozganov(root, { besedilo }, { zaupno: true, zasebno: true, naloga: NALOGA_POGOVORA }).then(
        (n) => ({ napaka: false as const, n }),
        () => ({ napaka: true as const, n: null }),
      );
      if (nacrtRez.napaka) return { ok: false, sporocilo: "Modela za pogovor ni.", brezOmrezja: true };
      const nacrt = nacrtRez.n;
      // 5/1: zasebno pravilo (nacrt.zasebno) = SAMO lokalno — brez svetovalca, brez oblaknih možganov; prazen red = brezOmrezja, nikoli oblak.
      const zasebno = nacrt?.zasebno === true;
      const vodja = zasebno ? null : await vodjaSvetovalec(root);
      const odVodje = await vodja?.zOrodji(vprasanje, orodja, { ...moznosti, signal: konec });
      if (odVodje?.ok) return odVodje;
      const izbran = zasebno || nacrt?.red.length ? null : await pogovorBrain(root);
      const red = (izbran ? await verigaAsistentke(root, izbran, { zaupno: true }) : nacrt?.red.length ? [nacrt.red[0]!, ...nadomestki(nacrt.red)] : [])
        .filter((m) => !openaiBrezOrodij(m.provider, m.model));
      // brezOmrezja: modela, ki bi ga lahko vprašala, ni (ne: ni odgovoril)
      let r: RezultatOrodij = odVodje ?? (red.length ? odpoved : { ok: false, sporocilo: "Modela za pogovor ni.", brezOmrezja: true });
      for (const m of red) {
        if (konec.aborted) break;
        if (jeIzlocen(m) || stanjeNedelujocega("pogovor", m)) continue;
        Object.assign(tece, { kdo: idKandidata(m), od: Date.now() });
        r = await callProviderZOrodji(m, zakrijZaModel(vprasanje), orodja, { ...moznosti, signal: konec, vsebinaKlica: false });
        if (r.ok || r.vzrok === "meja-porabe") break;
      }
      return r;
    };
    const r = await Promise.race([klic(), potekel]).catch(() => null);
    s.odpovedal = !r?.ok;
    if (s.odpovedal && konec.aborted && tece.kdo) s.cakal.set(tece.kdo, Date.now() - tece.od);
    return r ?? odpoved;
  };
}
