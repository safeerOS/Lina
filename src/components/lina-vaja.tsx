import { useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { vajaKlicaFn } from "@/lib/lina/functions.ts";
import { type CallSession, type ZapisVaje } from "@/lib/lina/types.ts";
import { vajaNamigBesedilo } from "@/lib/lina/osebni-nacin.ts";
import { fault } from "@/components/lina-skupno.ts";

function sekunde(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

/** Casi Lininih odgovorov v klicu: povprecje in najdaljsi. Samo stevila, brez vsebine pogovora. */
export function CasiKlica({ call }: { call: CallSession }) {
  const casi = call.transcript
    .filter((vrstica) => vrstica.role === "lina" && typeof vrstica.ms === "number")
    .map((vrstica) => vrstica.glasMs ?? vrstica.ms ?? 0);
  if (casi.length === 0) return null;
  const povprecje = casi.reduce((vsota, ms) => vsota + ms, 0) / casi.length;
  return (
    <span className="mt-1 block text-xs text-[var(--color-moss)]">
      {t("casOdgovora")}
      {": "}
      {t("casPovprecno")} {sekunde(povprecje)}
      {", "}
      {t("casNajdaljsi")} {sekunde(Math.max(...casi))}
    </span>
  );
}

type VrsticaVaje = { kdo: "lina" | "klicatelj"; besedilo: string; ms?: number; zvok?: string[] };

/** Posnetke Lininega glasu predvaja po vrsti, kot jih slisi klicatelj. */
async function predvajajZvok(naslovi: string[]) {
  for (const naslov of naslovi) {
    const audio = new Audio(naslov);
    await new Promise<void>((resolve) => {
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });
  }
}

/** Vaja klica: uporabnik igra klicatelja in gre z Lino cez cel potek. Tece po isti kodi kot pravi klic. */
export function VajaKlica({
  busy,
  nacin,
  onError,
  onBusy,
}: {
  busy: boolean;
  nacin?: string;
  onError: (message: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [id, setId] = useState("");
  const [text, setText] = useState("");
  const [pogovor, setPogovor] = useState<VrsticaVaje[]>([]);
  const [zapis, setZapis] = useState<ZapisVaje | null>(null);
  async function korak(vhod: { text?: string; konec?: boolean; nova?: boolean }) {
    onBusy(true);
    onError("");
    try {
      const izid = await vajaKlicaFn({
        data: {
          id: vhod.nova ? void 0 : id || void 0,
          text: vhod.text,
          konec: vhod.konec,
        },
      });
      const prej = vhod.nova ? [] : pogovor;
      const klicatelj = vhod.text
        ? [
            {
              kdo: "klicatelj" as const,
              besedilo: vhod.text,
            },
          ]
        : [];
      const lina = izid.reply
        ? [
            {
              kdo: "lina" as const,
              besedilo: izid.reply,
              ms: izid.ms,
              zvok: izid.zvok,
            },
          ]
        : [];
      setPogovor([...prej, ...klicatelj, ...lina]);
      setId(izid.koncano ? "" : izid.id);
      setZapis(izid.zapis);
      setText("");
      if (izid.zvok.length > 0) predvajajZvok(izid.zvok);
    } catch (cause) {
      onError(fault(cause));
    } finally {
      onBusy(false);
    }
  }
  return (
    <div className="mt-6 border-t border-[var(--color-rule)] pt-5">
      <h3 className="display text-2xl">
        {t("vajaNaslov")}{" "}
        <span className="rounded-full border border-[var(--color-rule)] px-2 py-0.5 align-middle text-xs">
          {t("vajaOznaka")}
        </span>
      </h3>
      <p className="mt-2 text-sm text-[var(--color-moss)]">{vajaNamigBesedilo(nacin)}</p>
      {!id ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void korak({ nova: true })}
          className="mt-3 rounded-full bg-[var(--color-ink-fill)] px-4 py-3 text-sm text-white disabled:opacity-50"
        >
          {t("vajaZacni")}
        </button>
      ) : null}
      {pogovor.length > 0 ? (
        <ol className="mt-4 grid gap-2 text-sm" aria-live="polite">
          {pogovor.map((vrstica, i) => (
            <li
              className={
                vrstica.kdo === "lina"
                  ? "rounded-xl bg-[var(--color-surface)] px-3 py-2"
                  : "px-3 py-1 text-[var(--color-moss)]"
              }
              key={i}
            >
              <span className="text-xs text-[var(--color-brass)]">
                {vrstica.kdo === "lina" ? "Lina" : t("vajaKlicatelj")}
                {": "}
              </span>
              {vrstica.besedilo}
              {vrstica.kdo === "lina" && typeof vrstica.ms === "number" ? (
                <span className="mt-1 block text-xs text-[var(--color-moss)]">
                  {t("vajaCas")}
                  {": "}
                  {sekunde(vrstica.ms)}
                  {vrstica.zvok && vrstica.zvok.length > 0 ? (
                    <button
                      type="button"
                      className="ml-3 underline"
                      onClick={() => void predvajajZvok(vrstica.zvok ?? [])}
                    >
                      {t("vajaPoslusaj")}
                    </button>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {id ? (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            korak({ text });
          }}
        >
          <label className="block text-sm" htmlFor="vaja-polje">
            {t("vajaPolje")}
            <input
              id="vaja-polje"
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2"
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-[var(--color-ink-fill)] px-4 py-3 text-sm text-white disabled:opacity-50"
            >
              {t("vajaPoslji")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void korak({ konec: true })}
              className="rounded-full border border-[var(--color-rule)] px-4 py-3 text-sm"
            >
              {t("vajaKoncaj")}
            </button>
          </div>
        </form>
      ) : null}
      {zapis ? (
        <div className="mt-4 text-sm" aria-live="polite">
          <p>{t("vajaKonec")}</p>
          <h4 className="mt-2 font-medium">{t("vajaZapis")}</h4>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {[
              [t("povzetekKdo"), zapis.ime],
              [t("podjetjeOznaka"), zapis.podjetje],
              [t("povprasevanjeOznaka"), zapis.povprasevanje],
              [t("rok"), zapis.rok],
              [t("prosiTelefonOznaka"), zapis.telefon],
              [t("prosiEpostoOznaka"), zapis.eposta],
              [t("dosegljivOznaka"), zapis.povratniKlic],
              [t("povzetekNarediti"), zapis.povzetek.narediti],
            ].map(([oznaka, vrednost]) => (
              <div key={oznaka}>
                <dt className="text-xs text-[var(--color-brass)]">{oznaka}</dt>
                <dd>{vrednost}</dd>
              </div>
            ))}
          </dl>
          {zapis.potrditevEposta ? <p className="mt-2">{t("potrditevOznaka")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
