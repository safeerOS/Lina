import { useEffect, useState } from "react";
import { preveriTestniPcFn, shraniTestniPcFn, testniPcFn } from "@/lib/lina/functions.ts";
import { t2, type Beseda2 } from "./besedila.ts";

/** Naloga 49 (tocka 3): nastavitev testnega PC za poln preizkus (samo lastnik; naslov ostane v Lini, ne v dnevniku ali modelu). */
type Obrazec = { naslov: string; uporabnik: string; kljuc: string; nodeBin: string; npm: string; nodeModules: string; meja: string };
const PRAZEN: Obrazec = { naslov: "", uporabnik: "", kljuc: "", nodeBin: "", npm: "", nodeModules: "", meja: "3G" };
const POLJA: Array<{ kljuc: keyof Obrazec; napis: Beseda2; samodejno?: string }> = [
  { kljuc: "naslov", napis: "tpcNaslovPolje" },
  { kljuc: "uporabnik", napis: "tpcUporabnik", samodejno: "username" },
  { kljuc: "kljuc", napis: "tpcKljuc" },
  { kljuc: "nodeBin", napis: "tpcNode" },
  { kljuc: "npm", napis: "tpcNpm" },
  { kljuc: "nodeModules", napis: "tpcNodeModules" },
  { kljuc: "meja", napis: "tpcMeja" },
];

export function TestniPcKartica({ razred }: { razred: string }) {
  const [o, setO] = useState<Obrazec>(PRAZEN);
  const [nalozeno, setNalozeno] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  const [zaposlen, setZaposlen] = useState(false);
  useEffect(() => {
    let zivo = true;
    testniPcFn()
      .then((s) => {
        if (!zivo) return;
        if (s.obrazec) setO(s.obrazec);
        setNalozeno(true);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function shrani() {
    setZaposlen(true);
    setSporocilo("");
    try {
      const s = await shraniTestniPcFn({ data: o });
      if (s.obrazec) setO(s.obrazec);
      setSporocilo(t2("tpcShranjeno"));
    } catch {
      setSporocilo(t2("tpcNapaka"));
    } finally {
      setZaposlen(false);
    }
  }
  async function preveri() {
    setZaposlen(true);
    setSporocilo(t2("tpcPreverjam"));
    try {
      setSporocilo((await preveriTestniPcFn()).sporocilo);
    } catch {
      setSporocilo(t2("tpcNapaka"));
    } finally {
      setZaposlen(false);
    }
  }
  if (!nalozeno) return null;
  return (
    <fieldset className="mt-4">
      <legend className={razred}>{t2("tpcNaslov")}</legend>
      <p className="mt-1 text-xs text-[var(--color-moss)]">{t2("tpcOpis")}</p>
      <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void shrani(); }}>
        {POLJA.map((p) => (
          <label key={p.kljuc} className="flex flex-col gap-1 text-xs">
            <span>{t2(p.napis)}</span>
            <input
              className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] px-2 py-1"
              value={o[p.kljuc]}
              maxLength={300}
              spellCheck={false}
              autoComplete={p.samodejno ?? "off"}
              onChange={(e) => setO((prej) => ({ ...prej, [p.kljuc]: e.target.value }))}
            />
          </label>
        ))}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" disabled={zaposlen} className="lina-gumb-majhen">{t2("tpcShrani")}</button>
          <button type="button" disabled={zaposlen} className="lina-gumb-majhen" onClick={() => void preveri()}>{t2("tpcPreveri")}</button>
        </div>
      </form>
      {sporocilo ? <p role="status" className="mt-1 text-xs">{sporocilo}</p> : null}
    </fieldset>
  );
}
