import { intervalVidno } from "@/components/vidno-interval.ts";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { preberiSpletFn, preberiPredlogFn, potekSpletaFn, potrdiPredlogFn, zavrziPredlogFn } from "@/lib/lina/functions.ts";
import { type Catalog, type Predlog } from "@/lib/lina/types.ts";
import { naslovNaDomeni } from "@/lib/lina/eposta.ts";
import { fault } from "@/components/lina-skupno.ts";

export function SpletPanel({
  busy,
  onBusy,
  onError,
  onCatalog,
}: {
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onError: (message: string) => void;
  onCatalog: (catalog: Catalog) => void;
}) {
  const router = useRouter();
  const [naslov, setNaslov] = useState("");
  const [predlog, setPredlog] = useState<Predlog | null>(null);
  const [strani, setStrani] = useState(0);
  const [bere, setBere] = useState(false);
  useEffect(() => {
    preberiPredlogFn()
      .then((next) => {
        if (!next) return;
        setPredlog(next);
        setStrani(next.strani);
      })
      .catch(() => void 0);
  }, []);
  useEffect(() => {
    if (!bere) return;
    return intervalVidno(() => {
      potekSpletaFn()
        .then((stanje) => setStrani(stanje.strani))
        .catch(() => void 0);
    }, 700);
  }, [bere]);
  async function preberi() {
    const vrednost = naslov.trim();
    if (!vrednost) return;
    onBusy(true);
    setBere(true);
    onError("");
    try {
      const next = await preberiSpletFn({ data: { naslov: vrednost } });
      setPredlog(next);
      setStrani(next.strani);
    } catch (cause) {
      onError(fault(cause));
    } finally {
      setBere(false);
      onBusy(false);
    }
  }
  function toggle(id: string) {
    setPredlog((prev) => {
      if (!prev) return prev;
      if (prev.znanje && prev.znanje.id === id)
        return {
          ...prev,
          znanje: {
            ...prev.znanje,
            izbrano: !prev.znanje.izbrano,
          },
        };
      if (prev.eposta && prev.eposta.id === id) return { ...prev, eposta: { ...prev.eposta, izbrano: !prev.eposta.izbrano } };
      if (prev.podjetje.id === id)
        return {
          ...prev,
          podjetje: {
            ...prev.podjetje,
            izbrano: !prev.podjetje.izbrano,
          },
        };
      return {
        ...prev,
        vrstice: prev.vrstice.map((vrstica) =>
          vrstica.id === id
            ? {
                ...vrstica,
                izbrano: !vrstica.izbrano,
              }
            : vrstica,
        ),
      };
    });
  }
  async function potrdi() {
    if (!predlog) return;
    const ids = [
      ...(predlog.podjetje.izbrano ? [predlog.podjetje.id] : []),
      ...(predlog.znanje?.izbrano && predlog.znanje.besedilo ? [predlog.znanje.id] : []),
      ...(predlog.eposta?.izbrano && predlog.eposta.naslov ? [predlog.eposta.id] : []),
      ...predlog.vrstice.filter((vrstica) => vrstica.izbrano).map((vrstica) => vrstica.id),
    ];
    onBusy(true);
    onError("");
    try {
      onCatalog(await potrdiPredlogFn({ data: { ids } }));
      // Potrjena e-posta gre v pravila na strezniku: osvezi pravila, da jih naslednje shranjevanje ne prepise s staro kopijo.
      await router.invalidate();
      setPredlog(null);
      setStrani(0);
    } catch (cause) {
      onError(fault(cause));
    } finally {
      onBusy(false);
    }
  }
  async function zavrzi() {
    onBusy(true);
    onError("");
    try {
      await zavrziPredlogFn();
      setPredlog(null);
      setStrani(0);
    } catch (cause) {
      onError(fault(cause));
    } finally {
      onBusy(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-3xl bg-[var(--color-sheet)] p-4">
      <h2 className="display text-2xl">{t("spletPolje")}</h2>
      <p className="text-sm text-[var(--color-moss)]">{t("spletNamig")}</p>
      <label className="text-sm" htmlFor="splet-naslov">
        {t("spletPolje")}
        <input
          id="splet-naslov"
          value={naslov}
          onChange={(event) => setNaslov(event.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2"
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => void preberi()}
        className="w-fit rounded-full bg-[var(--color-ink-fill)] px-4 py-2 text-sm text-white"
      >
        {bere ? t("spletBerem") : t("spletGumb")}
      </button>
      {bere || strani > 0 ? (
        <p className="text-sm">
          {t("spletNapredek")}
          {": "}
          {strani}
        </p>
      ) : null}
      {predlog?.sporocilo ? <p className="text-sm">{predlog.sporocilo}</p> : null}
      {predlog ? (
        <div className="grid gap-3">
          <h3 className="display text-xl">{t("spletPredlog")}</h3>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={predlog.podjetje.izbrano} onChange={() => toggle(predlog.podjetje.id)} />
            <span>
              <span className="text-[var(--color-brass)]">{t("spletPodjetje")}</span>
              <span className="mt-1 block">{predlog.podjetje.ime}</span>
              {predlog.podjetje.opis ? <span className="mt-1 block">{predlog.podjetje.opis}</span> : null}
              {predlog.podjetje.ure ? (
                <span className="mt-1 block">
                  {t("spletUre")}
                  {": "}
                  {predlog.podjetje.ure}
                </span>
              ) : null}
              {predlog.podjetje.stik ? (
                <span className="mt-1 block">
                  {t("spletStik")}
                  {": "}
                  {predlog.podjetje.stik}
                </span>
              ) : null}
            </span>
          </label>
          {predlog.znanje?.besedilo ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={predlog.znanje.izbrano}
                onChange={() => toggle(predlog.znanje?.id ?? "znanje")}
              />
              <span>
                <span className="text-[var(--color-brass)]">{t("spletZnanje")}</span>
                <span className="mt-1 block max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {predlog.znanje.besedilo}
                </span>
              </span>
            </label>
          ) : null}
          {predlog.eposta?.naslov ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={predlog.eposta.izbrano} onChange={() => toggle(predlog.eposta?.id ?? "eposta")} />
              <span>
                <span className="text-[var(--color-brass)]">{t("spletEposta")}</span>
                <span className="mt-1 block">{predlog.eposta.naslov}</span>
                {!naslovNaDomeni(predlog.eposta.naslov, predlog.gostitelj) ? (
                  <span className="mt-1 block text-xs">{t("spletEpostaTuja")}</span>
                ) : null}
                <span className="mt-1 block text-xs">{t("spletEpostaImate")}</span>
              </span>
            </label>
          ) : null}
          {predlog.vrstice.map((vrstica) => (
            <label className="flex items-start gap-2 text-sm" key={vrstica.id}>
              <input type="checkbox" checked={vrstica.izbrano} onChange={() => toggle(vrstica.id)} />
              <span>
                <span className="text-[var(--color-brass)]">
                  {vrstica.vrsta === "material" ? t("spletMaterial") : t("spletIzdelek")}
                </span>
                <span className="mt-1 block">
                  {t("spletIme")}
                  {": "}
                  {vrstica.ime}
                </span>
                {vrstica.opis ? (
                  <span className="mt-1 block">
                    {t("spletOpis")}
                    {": "}
                    {vrstica.opis}
                  </span>
                ) : null}
                {vrstica.material ? (
                  <span className="mt-1 block">
                    {t("spletMaterial")}
                    {": "}
                    {vrstica.material}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void potrdi()}
              className="rounded-full bg-[var(--color-signal-fill)] px-4 py-2 text-sm text-white"
            >
              {t("spletPotrdi")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void zavrzi()}
              className="rounded-full bg-[var(--color-surface)] px-4 py-2 text-sm"
            >
              {t("spletZavrzi")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Veliko besedilno polje »Informacije o podjetju« in nalaganje dokumenta .txt ali .md (branje v brskalniku, nic se ne izvaja). */
