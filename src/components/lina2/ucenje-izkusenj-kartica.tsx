import { useCallback, useEffect, useState } from "react";
import { ukazOrkestratorjaFn } from "@/lib/lina/functions.ts";
import type { PregledUcenja } from "@/lib/lina/ucenje-izkusenj.server.ts";
import { t2, type Beseda2 } from "./besedila.ts";

/** Naloga 81: potrditev izbrisa velja 15 s (tudi za tipkovnico in bralnik zaslona); drugi klik prej kot v 400 ms (dvojni klik) ni potrditev. */
const POTRDITEV_POTECE_MS = 15_000;
const NAJMANJ_DO_POTRDITVE_MS = 400;

const odst = (u: number, n: number) => `${n ? Math.round((u / n) * 100) : 0} % (n=${n})`;
const vstavi = (k: Beseda2, v: Record<string, string>) => Object.entries(v).reduce((s, [a, b]) => s.replace(`{${a}}`, b), t2(k));
const STANJE: Record<string, Beseda2> = { preizkus: "izPreizkus", sprejeta: "izSprejeta", zavrnjena: "izZavrnjena" };
/** NALOGA-65: besedila sprememb in opozoril so iz kod (kalibracija-skilov.ts), ne iz besedila modela. */
const SPREMEMBA: Record<string, Beseda2> = { opozorilo: "kaOpozorilo", skrajsaj: "kaSkrajsaj", povrnitev: "kaPovrnitev" };
const OPOZORILO: Record<string, Beseda2> = {
  koraki: "kaOpKoraki", cas: "kaOpCas", zetoni: "kaOpZetoni", ponovitev: "kaOpPonovitev", neuspeh: "kaOpNeuspeh", napaka: "kaOpNapaka", preklic: "kaOpPreklic", popravek: "kaOpPopravek",
};
/** slepi pregled 65 krog 2 #8: samo lastni kljuci (»constructor« iz datoteke ni opozorilo) */
const opozoriloBesedilo = (k: string | undefined) => (k && Object.hasOwn(OPOZORILO, k) ? t2(OPOZORILO[k]!) : undefined);
const sek = (ms: number | null) => (ms === null ? "–" : `${Math.round(ms / 1000)} s`);
const gumb = "rounded-full border border-[var(--color-rule)] px-3 py-1 text-xs disabled:opacity-50";

/**
 * Kartica »Ucenje iz izkusenj« (NALOGA-57): stikalo (privzeto vklopljeno), naucene vescine z dokazom (stevila), izklop in izbris vsake,
 * stanje lokalnega modela. Vsebina je iz kod in stevil (ne iz besedila modela).
 */
export function UcenjeIzkusenjKartica() {
  const [stanje, setStanje] = useState<PregledUcenja | null>(null);
  const [napaka, setNapaka] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  // naloga 81: izbris in »Pozabi vse« zahtevata drugi klik (kot lhPotrdi, uciPotrdi): kljuc potrjenega dejanja
  const [potrdi, setPotrdiStanje] = useState<string | null>(null);
  const [potrdiOd, setPotrdiOd] = useState(0);
  const setPotrdi = (k: string | null) => {
    setPotrdiStanje(k);
    setPotrdiOd(Date.now());
  };
  // slepi pregled 81 #10: potrditev poteče; drugi klik prej kot v NAJMANJ_DO_POTRDITVE_MS (dvojni klik) ni potrditev
  useEffect(() => {
    if (!potrdi) return;
    const t = setTimeout(() => setPotrdiStanje(null), POTRDITEV_POTECE_MS);
    return () => clearTimeout(t);
  }, [potrdi, potrdiOd]);
  const potrjeno = (k: string) => potrdi === k && Date.now() - potrdiOd >= NAJMANJ_DO_POTRDITVE_MS;

  /** Ukazi gredo prek obstojecega ukazOrkestratorjaFn (ukazOrkestratorja preveri lastnika); odgovor nosi ucenjeIzkusenj. */
  const poslji = useCallback(async (ukaz: { vrsta: string; vescina?: string; vklop?: boolean; razlicica?: number }) => {
    const r = await ukazOrkestratorjaFn({ data: { ukaz } });
    if (!r.ok || !r.stanje.ucenjeIzkusenj) throw new Error("ukaz");
    return r.stanje.ucenjeIzkusenj;
  }, []);
  const osvezi = useCallback(() => {
    void poslji({ vrsta: "ucenje-pregled" })
      .then(setStanje)
      .catch(() => undefined);
  }, [poslji]);
  useEffect(osvezi, [osvezi]);

  async function ukaz(data: { vrsta: string; vescina?: string; vklop?: boolean; razlicica?: number }) {
    setNapaka("");
    setZaposlen(true);
    try {
      setStanje(await poslji(data));
    } catch {
      setNapaka(t2("izNapaka"));
    } finally {
      setZaposlen(false);
      setPotrdi(null);
    }
  }

  if (!stanje) return null;
  const m = stanje.model;
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-4">
      <h4 className="text-sm font-semibold">{t2("izNaslov")}</h4>
      <label className="flex cursor-pointer items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-ink)]"
          checked={stanje.vklopljen}
          disabled={zaposlen}
          onChange={(e) => void ukaz({ vrsta: "ucenje-stikalo", vklop: e.target.checked })}
        />
        <span>{t2("izStikalo")}</span>
      </label>
      <p className="text-xs text-[var(--color-moss)]">{t2("izOpis")}</p>
      <label className="flex cursor-pointer items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-ink)]"
          checked={stanje.kalibracija}
          disabled={zaposlen || !stanje.vklopljen}
          onChange={(e) => void ukaz({ vrsta: "ucenje-kalibracija", vklop: e.target.checked })}
        />
        <span>{t2("kaStikalo")}</span>
      </label>
      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
      <p className="text-xs">
        {vstavi("izZapisov", { n: String(stanje.statistike.skupaj) })}
        {stanje.preskocenih > 0 ? ` · ${vstavi("izPreskocenih", { n: String(stanje.preskocenih) })}` : ""}
      </p>
      {stanje.vescine.length === 0 ? (
        <p className="text-xs text-[var(--color-brass)]">{t2("izPrazno")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {stanje.vescine.map((v) => {
            const opis =
              v.vrsta === "veriga"
                ? vstavi("izVeriga", { tip: v.tip, veriga: (v.veriga ?? []).join(" → ") })
                : v.vrsta === "opozorilo"
                  ? vstavi("izSplosno", { opozorilo: opozoriloBesedilo(v.opozorilo) ?? "" })
                  : vstavi("izMozgani", { tip: v.tip, mozgani: v.mozgani ?? "" });
            return (
            <li key={v.id} className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-2.5 text-xs">
              <p className="font-medium">{opis}</p>
              <p className="text-[var(--color-moss)]">
                {v.izklop ? t2("izIzklopljena") : t2(STANJE[v.stanje] ?? "izPreizkus")} ·{" "}
                {vstavi(v.vrsta === "opozorilo" ? "izSplosnoAB" : "izOdkritje", { a: odst(v.odkritje.uspehov, v.odkritje.n), b: odst(v.odkritje.uspehovPrimerjava, v.odkritje.nPrimerjava) })}
                {v.ab ? ` · ${vstavi("izAB", { a: odst(v.ab.zUspehov, v.ab.z), b: odst(v.ab.brezUspehov, v.ab.brez) })}` : ""}
              </p>
              {v.vrsta === "veriga" ? (
                <p className="text-[var(--color-moss)]">
                  {vstavi("kaRazlicica", { r: String(v.razlicica ?? 1) })}
                  {v.zakaj
                    ? ` · ${
                        v.zakaj.sprememba === "povrnitev"
                          ? vstavi("kaPovrnjeno", { r: v.zakaj.razlog.replace(/^r/, "") })
                          : vstavi("kaSprememba", { kaj: t2(SPREMEMBA[v.zakaj.sprememba] ?? "kaOpozorilo"), razlog: opozoriloBesedilo(v.zakaj.razlog) ?? v.zakaj.razlog, neuspehov: String(v.zakaj.neuspehov), n: String(v.zakaj.n) })
                      }`
                    : ""}
                  {v.abRazlicice ? ` · ${vstavi("kaPredPo", { a: odst(v.abRazlicice.staraUspehov, v.abRazlicice.stara), b: odst(v.abRazlicice.novaUspehov, v.abRazlicice.nova) })}` : ""}
                </p>
              ) : null}
              {v.poskus && stanje.kalibracija ? (
                <p>
                  {vstavi("kaPoskus", { r: String(v.poskus.razlicica), kaj: t2(SPREMEMBA[v.poskus.zakaj.sprememba] ?? "kaOpozorilo") })}
                  {opozoriloBesedilo(v.poskus.opozorilo) ? ` — ${opozoriloBesedilo(v.poskus.opozorilo)}` : ""}
                </p>
              ) : null}
              {v.zavrnjene?.length ? <p className="text-[var(--color-moss)]">{vstavi("kaZavrnjenih", { n: String(v.zavrnjene.length) })}</p> : null}
              {v.motnja && v.izklop ? <p role="status">{vstavi("kaMotnja", { m: String(v.motnja.motenj), n: String(v.motnja.n) })}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={zaposlen}
                  className={gumb}
                  aria-label={`${v.izklop ? t2("izVklopi") : t2("izIzklopi")}: ${opis}`}
                  onClick={() => void ukaz({ vrsta: "ucenje-vescina", vescina: v.id, vklop: !!v.izklop })}
                >
                  {v.izklop ? t2("izVklopi") : t2("izIzklopi")}
                </button>
                <button
                  type="button"
                  disabled={zaposlen}
                  className={gumb}
                  aria-label={`${potrdi === `izbrisi:${v.id}` ? t2("izIzbrisiPotrdi") : t2("izIzbrisi")}: ${opis}`}
                  onClick={() => (potrjeno(`izbrisi:${v.id}`) ? void ukaz({ vrsta: "ucenje-izbrisi", vescina: v.id }) : setPotrdi(`izbrisi:${v.id}`))}
                >
                  {potrdi === `izbrisi:${v.id}` ? t2("izIzbrisiPotrdi") : t2("izIzbrisi")}
                </button>
                {(v.zgodovina ?? []).map((r) => {
                  // slepi pregled 65 krog 2 #7: gumb pove, kaj razlicica vsebuje (veriga, opozorilo, datum)
                  const vsebina = `${r.veriga.join(" → ")}${opozoriloBesedilo(r.opozorilo) ? ` · ${opozoriloBesedilo(r.opozorilo)}` : ""} · ${new Date(r.cas).toISOString().slice(0, 10)}`;
                  return (
                    <button
                      key={r.razlicica}
                      type="button"
                      disabled={zaposlen}
                      className={gumb}
                      aria-label={`${vstavi("kaPovrni", { r: String(r.razlicica) })} (${vsebina}): ${opis}`}
                      onClick={() => void ukaz({ vrsta: "ucenje-povrni", vescina: v.id, razlicica: r.razlicica })}
                    >
                      {vstavi("kaPovrni", { r: String(r.razlicica) })} <span className="text-[var(--color-moss)]">({vsebina})</span>
                    </button>
                  );
                })}
              </div>
            </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-[var(--color-moss)]">
        {m
          ? `${vstavi("izModel", { m: `${Math.round(m.natancnostModela * 100)} %`, p: `${Math.round(m.natancnostPravil * 100)} %`, n: String(m.zadrzanih) })} ${t2(m.sprejet ? "izModelDa" : "izModelNe")}`
          : t2("izModelNi")}
      </p>
      {stanje.predlogiSkilov.length ? (
        <section className="flex flex-col gap-1" aria-label={t2("kaSkiliNaslov")}>
          <h5 className="text-xs font-semibold">{t2("kaSkiliNaslov")}</h5>
          <p className="text-xs text-[var(--color-moss)]">{t2("kaSkiliOpis")}</p>
          <ul className="flex flex-col gap-1">
            {stanje.predlogiSkilov.map((p) => (
              <li key={p.skil} className="text-xs">
                {vstavi("kaSkil", { skil: p.skil, r: String(p.razlicica), a: odst(p.zdaj.uspehov, p.zdaj.n), p: String(p.zdaj.popravkov) })}
                {p.prej ? ` · ${vstavi("kaSkilPrej", { r: String(p.prej.razlicica), a: odst(p.prej.uspehov, p.prej.n) })}` : ""}
                {opozoriloBesedilo(p.predlog ?? undefined) ? <span className="block text-[var(--color-brass)]">{vstavi("kaSkilPredlog", { besedilo: opozoriloBesedilo(p.predlog ?? undefined)! })}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {stanje.vpliv.obdobja.length === 2 && (stanje.vpliv.obdobja[0]!.nalog > 0 || stanje.uporab > 0) ? (
        <section className="flex flex-col gap-1" aria-label={t2("kaVplivNaslov")}>
          <h5 className="text-xs font-semibold">{t2("kaVplivNaslov")}</h5>
          <p className="text-xs">
            {(() => {
              const [a, b] = stanje.vpliv.obdobja as [PregledUcenja["vpliv"]["obdobja"][number], PregledUcenja["vpliv"]["obdobja"][number]];
              return vstavi("kaVpliv", {
                d: String(a.dokoncanih), n: String(a.nalog), d0: String(b.dokoncanih), n0: String(b.nalog), s: sek(a.msDoRezultata), s0: sek(b.msDoRezultata),
                p: String(a.popravkov), p0: String(b.popravkov), r: String(a.razveljavitev), r0: String(b.razveljavitev), z: String(a.zavrnjenih), z0: String(b.zavrnjenih),
              });
            })()}
          </p>
        </section>
      ) : null}
      {stanje.statistike.skupaj > 0 || stanje.uporab > 0 ? (
        <button type="button" disabled={zaposlen} className="self-start text-xs underline disabled:opacity-50" onClick={() => (potrjeno("pozabi") ? void ukaz({ vrsta: "ucenje-pozabi-vse" }) : setPotrdi("pozabi"))}>
          {potrdi === "pozabi" ? t2("izPozabiPotrdi") : t2("izPozabi")}
        </button>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {potrdi ? (potrdi === "pozabi" ? t2("izPozabiPotrdi") : t2("izIzbrisiPotrdi")) : ""}
      </span>
    </div>
  );
}
