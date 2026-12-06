import { useEffect, useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { preberiSipFn, shraniSipFn, pozabiSipFn, stanjeSipFn } from "@/lib/lina/functions.ts";
import { GUMB, GUMB_OBROBA, NAMIG, OZNAKA_POLJA, POLJE, Razdelek, Znacka } from "@/components/ui-lina.tsx";
import type { StanjeRegistracije } from "@/lib/lina/sip/sluzba-sip.server.ts";
import { t2 } from "./lina2/besedila.ts";

const SIP_PREDLOGE: ReadonlyArray<{ id: string; ime: string; registrar: string; domena: string; vrata: number }> = [
  { id: "telekom", ime: "Telekom Slovenije", registrar: "sip.telekom.si", domena: "sip.telekom.si", vrata: 5060 },
  { id: "a1", ime: "A1 Slovenija", registrar: "sip.a1.si", domena: "sip.a1.si", vrata: 5060 },
  { id: "t2", ime: "T-2", registrar: "sip.t-2.net", domena: "sip.t-2.net", vrata: 5060 },
  { id: "fritz", ime: "Fritz!Box (domači)", registrar: "fritz.box", domena: "fritz.box", vrata: 5060 },
];

export function SipNastavitve({ onError }: { onError: (message: string) => void }) {
  const [registrar, setRegistrar] = useState("");
  const [vrata, setVrata] = useState(5060);
  const [domena, setDomena] = useState("");
  const [uporabnik, setUporabnik] = useState("");
  const [avtUporabnik, setAvtUporabnik] = useState("");
  const [geslo, setGeslo] = useState("");
  const [expires, setExpires] = useState(300);
  const [nastavljen, setNastavljen] = useState(false);
  const [imaGeslo, setImaGeslo] = useState(false);
  const [stanje, setStanje] = useState<StanjeRegistracije | null>(null);
  const [busy, setBusy] = useState(false);
  const [dela, setDela] = useState<"" | "shrani" | "pozabi">("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let ziv = true;
    preberiSipFn().then((data) => {
      if (!ziv) return;
      setNastavljen(data.nastavljen);
      setRegistrar(data.registrar || "");
      setVrata(data.vrata || 5060);
      setDomena(data.domena || "");
      setUporabnik(data.uporabnik || "");
      setAvtUporabnik(data.avtUporabnik || "");
      setExpires(data.expires || 300);
      setImaGeslo(data.imaGeslo);
    }).catch((e) => onError(e.message || t2("napakaSip")));
    return () => { ziv = false; };
  }, [onError]);

  useEffect(() => {
    let ziv = true;
    async function osvezi() {
      try {
        const s = await stanjeSipFn();
        if (ziv) setStanje(s);
      } catch {
        // Prezri občasne napake osveževanja
      }
    }
    if (nastavljen) {
      void osvezi();
      const int = setInterval(() => void osvezi(), 3000);
      return () => { ziv = false; clearInterval(int); };
    }
    return () => { ziv = false; };
  }, [nastavljen]);

  function uporabiPredlogo(p: (typeof SIP_PREDLOGE)[number]) {
    setRegistrar(p.registrar);
    setDomena(p.domena);
    setVrata(p.vrata);
    setNote("");
  }

  async function shrani() {
    setBusy(true);
    setDela("shrani");
    onError("");
    setNote("");
    const cistRegistrar = registrar.trim();
    const dejanskaDomena = domena.trim() || cistRegistrar;
    try {
      const izid = await shraniSipFn({
        data: {
          registrar: cistRegistrar,
          vrata: vrata || 5060,
          domena: dejanskaDomena,
          uporabnik: uporabnik.trim(),
          avtUporabnik: avtUporabnik.trim(),
          geslo,
          expires: expires || 300,
        },
      });
      setNastavljen(izid.nastavljen);
      setRegistrar(izid.registrar || "");
      setVrata(izid.vrata || 5060);
      setDomena(izid.domena || "");
      setUporabnik(izid.uporabnik || "");
      setAvtUporabnik(izid.avtUporabnik || "");
      setExpires(izid.expires || 300);
      setImaGeslo(izid.imaGeslo);
      setGeslo("");
      setNote(t("sipShranjeno"));

      const s = await stanjeSipFn();
      setStanje(s);
    } catch (cause: unknown) {
      onError(cause instanceof Error ? cause.message : t2("splNapaka"));
    } finally {
      setBusy(false);
      setDela("");
    }
  }

  async function pozabi() {
    setBusy(true);
    setDela("pozabi");
    onError("");
    setNote("");
    try {
      const izid = await pozabiSipFn();
      setNastavljen(izid.nastavljen);
      setRegistrar(izid.registrar || "");
      setVrata(izid.vrata || 5060);
      setDomena(izid.domena || "");
      setUporabnik(izid.uporabnik || "");
      setAvtUporabnik(izid.avtUporabnik || "");
      setExpires(izid.expires || 300);
      setImaGeslo(izid.imaGeslo);
      setGeslo("");
      setStanje(null);
    } catch (cause: unknown) {
      onError(cause instanceof Error ? cause.message : t2("splNapaka"));
    } finally {
      setBusy(false);
      setDela("");
    }
  }

  function opisStanja(s: StanjeRegistracije | null) {
    if (!s) return "";
    let base = "";
    if (s.stanje === "izklopljen") base = t("sipIzklopljen");
    else if (s.stanje === "zaganjam") base = t("sipZaganjam");
    else if (s.stanje === "registriran") base = t("sipRegistriran");
    else if (s.stanje === "ponovno") base = t("sipPonovno");
    if (s.razlog) return `${base} (${s.razlog})`;
    return base;
  }

  return (
    <Razdelek id="nast-sip" naslov={t("sipNaslov")} opis={t("sipUvod")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{t("sipStanje")}</span>
          {nastavljen && stanje ? (
            <Znacka ton={stanje.stanje === "registriran" ? "moss" : stanje.stanje === "ponovno" ? "signal" : "brass"}>
              {opisStanja(stanje)}
            </Znacka>
          ) : (
            <Znacka ton="brass">{t("sipIzklopljen")}</Znacka>
          )}
        </div>
      </div>

      {/* Hitra izbira operaterja — izpolni strežnik, domeno in vrata samodejno */}
      <div className="mb-4">
        <p className="mb-2 text-xs font-medium text-[var(--color-moss)]">Hitra izbira operaterja</p>
        <div className="flex flex-wrap gap-2">
          {SIP_PREDLOGE.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => uporabiPredlogo(p)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                registrar.trim() === p.registrar
                  ? "border-[var(--color-signal)] bg-[var(--color-signal)] text-white"
                  : "border-[var(--color-rule)] hover:border-[var(--color-ink)]"
              }`}
            >
              {p.ime}
            </button>
          ))}
        </div>
      </div>

      {/* Samo 3 osnovna polja za hitro nastavitev */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${OZNAKA_POLJA} sm:col-span-2`} htmlFor="sip-registrar">
          {t("sipRegistrar")}
          <input
            id="sip-registrar"
            value={registrar}
            placeholder="npr. sip.telekom.si ali fritz.box"
            onChange={(e) => setRegistrar(e.target.value)}
            className={POLJE}
            autoComplete="off"
          />
          <span className={NAMIG}>Naslov SIP strežnika vašega operaterja ali usmerjevalnika (domena se izpolni samodejno).</span>
        </label>
        <label className={OZNAKA_POLJA} htmlFor="sip-uporabnik">
          {t("sipUporabnik")}
          <input
            id="sip-uporabnik"
            value={uporabnik}
            placeholder="npr. 012345678 ali 620"
            onChange={(e) => setUporabnik(e.target.value)}
            className={POLJE}
            autoComplete="off"
          />
        </label>
        <label className={OZNAKA_POLJA} htmlFor="sip-geslo">
          {t("sipGeslo")}
          <input
            id="sip-geslo"
            type="password"
            value={geslo}
            placeholder={imaGeslo ? t("sipShranjeno") : "SIP geslo operaterja"}
            onChange={(e) => setGeslo(e.target.value)}
            className={POLJE}
            autoComplete="new-password"
          />
        </label>
      </div>

      {/* Napredna tehnična polja so skrita, da uporabnika ne obremenjujejo */}
      <details className="mt-4 rounded-xl border border-[var(--color-rule)] px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium text-[var(--color-moss)]">
          Napredne nastavitve SIP (vrata, domena, avtentikacija)
        </summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={OZNAKA_POLJA} htmlFor="sip-domena">
            {t("sipDomena")}
            <input
              id="sip-domena"
              value={domena}
              placeholder={registrar.trim() || "Enako kot strežnik"}
              onChange={(e) => setDomena(e.target.value)}
              className={POLJE}
              autoComplete="off"
            />
          </label>
          <label className={OZNAKA_POLJA} htmlFor="sip-vrata">
            {t("sipVrata")}
            <input
              id="sip-vrata"
              type="number"
              value={vrata}
              onChange={(e) => setVrata(Number(e.target.value))}
              className={POLJE}
              min={1}
              max={65535}
            />
          </label>
          <label className={OZNAKA_POLJA} htmlFor="sip-avtUporabnik">
            {t("sipAvtUporabnik")}
            <input
              id="sip-avtUporabnik"
              value={avtUporabnik}
              placeholder="Opcijsko (če se razlikuje od uporabnika)"
              onChange={(e) => setAvtUporabnik(e.target.value)}
              className={POLJE}
              autoComplete="off"
            />
          </label>
          <label className={OZNAKA_POLJA} htmlFor="sip-expires">
            {t("sipExpires")}
            <input
              id="sip-expires"
              type="number"
              value={expires}
              onChange={(e) => setExpires(Number(e.target.value))}
              className={POLJE}
              min={60}
              max={86400}
            />
          </label>
        </div>
      </details>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !registrar.trim() || !uporabnik.trim()}
          aria-busy={dela === "shrani"}
          onClick={() => void shrani()}
          className={GUMB}
        >
          {t("sipShrani")}
        </button>
        {nastavljen ? (
          <button type="button" disabled={busy} aria-busy={dela === "pozabi"} onClick={() => void pozabi()} className={GUMB_OBROBA}>
            {t("sipPozabi")}
          </button>
        ) : null}
      </div>
      {note ? (
        <p className="mt-3 text-sm" role="status">
          {note}
        </p>
      ) : null}
    </Razdelek>
  );
}
