import { useCallback, useEffect, useState } from "react";
import type { JavnaKopija } from "@/lib/lina/kopije-prepisov.server.ts";
import { jezikVmesnika } from "@/lib/lina/besedila.ts";
import { kopijePrepisovFn, povrniKopijoPrepisaFn } from "@/lib/lina/functions.ts";

/**
 * NALOGA-92: kopije, ki jih Lina naredi pred vsakim prepisom obstojece datoteke (zapisi_datoteko, uredi_kodo, kernel_zapisi), in gumb
 * »Povrni prejsnjo razlicico«. Povrnitev je povratna (trenutna razlicica se shrani pred povrnitvijo). Prikazano samo lastniku (seja).
 */
const BESEDILA = {
  sl: {
    naslov: "Prejšnje različice datotek",
    razlaga: "Preden Lina z orodji zapisi_datoteko, uredi_kodo ali kernel_zapisi prepiše obstoječo datoteko, shrani njeno prejšnjo različico (zadnji dan do 10 na datoteko, starejše zadnjih 30). Napačen prepis vrnete z enim klikom.",
    prazno: "Ni shranjenih različic.",
    povrni: "Povrni prejšnjo različico",
    povrnjeno: "Povrnjeno",
    velikost: "B",
    odtis: "odtis",
    vec: "Za isto datoteko je lahko več različic: najstarejša je najzgodnejše shranjeno stanje.",
  },
  en: {
    naslov: "Previous file versions",
    razlaga: "Before Lina overwrites an existing file with zapisi_datoteko, uredi_kodo or kernel_zapisi, she saves its previous version (up to 10 per file from the last day, older ones the last 30). Undo a wrong overwrite with one click.",
    prazno: "No saved versions.",
    povrni: "Restore previous version",
    povrnjeno: "Restored",
    velikost: "B",
    odtis: "hash",
    vec: "One file can have several versions: the oldest is the earliest saved state.",
  },
} as const;

const gumb = "w-fit rounded-xl border border-[var(--color-rule)] px-4 py-2 text-sm disabled:opacity-50";

export function KopijePrepisov({ onError }: { onError: (m: string) => void }) {
  const t = BESEDILA[jezikVmesnika() === "sl" ? "sl" : "en"];
  const [kopije, setKopije] = useState<JavnaKopija[] | null>(null);
  const [zaposlen, setZaposlen] = useState(false);
  const [sporocilo, setSporocilo] = useState("");

  const osvezi = useCallback(async () => {
    try {
      setKopije((await kopijePrepisovFn()).kopije);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "");
    }
  }, [onError]);

  useEffect(() => {
    void osvezi();
  }, [osvezi]);

  async function povrni(id: string) {
    setZaposlen(true);
    setSporocilo("");
    onError("");
    try {
      const r = await povrniKopijoPrepisaFn({ data: { id } });
      if (r.ok) setSporocilo(`${t.povrnjeno}: ${r.pot}`);
      else onError(r.napaka);
      await osvezi();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "");
    } finally {
      setZaposlen(false);
    }
  }

  if (!kopije) return null;
  return (
    <section aria-labelledby="kp-naslov" className="grid gap-3">
      <h3 id="kp-naslov" className="text-lg">{t.naslov}</h3>
      <p className="text-sm text-[var(--color-moss)]">{t.razlaga} {t.vec}</p>
      {sporocilo ? <p role="status" className="text-sm">{sporocilo}</p> : null}
      {kopije.length === 0 ? (
        <p className="text-sm text-[var(--color-moss)]">{t.prazno}</p>
      ) : (
        <ul className="grid gap-2">
          {kopije.map((k) => (
            <li key={k.id} className="grid gap-1 rounded-xl border border-[var(--color-rule)] p-3 text-sm">
              <span className="break-all">{k.pot}</span>
              <span className="text-[var(--color-moss)]">
                {new Date(k.cas).toLocaleString(jezikVmesnika() === "sl" ? "sl-SI" : "en-GB")} · {k.velikost} {t.velikost} · {k.vir} · {t.odtis} {k.odtis}
              </span>
              <button type="button" className={gumb} disabled={zaposlen} onClick={() => void povrni(k.id)} aria-label={`${t.povrni}: ${k.pot}`}>
                {t.povrni}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
