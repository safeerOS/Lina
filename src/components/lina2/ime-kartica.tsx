import { useState } from "react";
import { t } from "@/lib/lina/besedila.ts";
import { savePravilaFn } from "@/lib/lina/functions.ts";
import type { SpolLastnika } from "@/lib/lina/types.ts";
import { imeVTozilniku } from "@/lib/lina/ime-tozilnik.ts";
import { t2 } from "./besedila.ts";

/** »Ne zdaj« velja do naslednjega zagona, tudi ce uporabnik vmes odpre drugo stran. */
let odlozena = false;

/**
 * Enkratna kartica na Domovu (osebni nacin, ime se ni vpisano; lastnik 22. 11. 2026): vprasa »Kako vam je ime?«, takoj pokaze
 * predlog tozilnika (»Poklicali ste Ano«), ki ga je mogoce popraviti, in shrani ime in tozilnik v pravila. Po shranjevanju
 * kartice ni vec (ime je vpisano); »Ne zdaj« jo skrije do naslednjega zagona (brez shrambe brskalnika).
 * Lastnik 9. 12. 2026: kartica vprasa tudi za spol (»Ne zelim povedati« je shranjena izbira); pokaze se, dokler ime ali spol manjka,
 * ze vpisano ime je izpolnjeno vnaprej.
 */
export function ImeKartica({
  onShranjeno,
  zacetnoIme = "",
  zacetniTozilnik = "",
}: {
  onShranjeno: () => void | Promise<void>;
  zacetnoIme?: string;
  zacetniTozilnik?: string;
}) {
  const [ime, setIme] = useState(zacetnoIme);
  const [tozilnik, setTozilnik] = useState(zacetniTozilnik);
  const [spol, setSpol] = useState<SpolLastnika | "">("");
  const [skrita, setSkrita] = useState(() => odlozena);
  const [zasedeno, setZasedeno] = useState(false);
  const [napaka, setNapaka] = useState(false);
  if (skrita) return null;
  const predlog = imeVTozilniku(ime);
  const koncni = imeVTozilniku(ime, tozilnik);
  const cisto = ime.replace(/\s+/g, " ").trim();

  async function shrani() {
    if (!cisto || !spol) return;
    setNapaka(false);
    setZasedeno(true);
    try {
      await savePravilaFn({ data: { imeLastnika: cisto, imeLastnikaTozilnik: tozilnik.replace(/\s+/g, " ").trim(), spolLastnika: spol } });
      await onShranjeno();
    } catch {
      setNapaka(true);
    } finally {
      setZasedeno(false);
    }
  }

  return (
    <form
      className="lina-ime-kartica"
      aria-label={t2("imeKartNaslovSpol")}
      onSubmit={(e) => {
        e.preventDefault();
        void shrani();
      }}
    >
      <div className="lina-ime-besedilo">
        <strong>{t2("imeKartNaslovSpol")}</strong>
        <span>{t2("imeKartOpisSpol")}</span>
        {cisto ? (
          <span className="lina-ime-predogled" role="status">
            {t2("imeKartPredogled")} »{t("osebnaPoklicali").replace("{ime}", () => koncni)}«
          </span>
        ) : null}
      </div>
      <label className="lina-ime-polje">
        {t2("imeKartIme")}
        <input value={ime} maxLength={60} autoComplete="given-name" onChange={(e) => setIme(e.target.value)} />
      </label>
      <label className="lina-ime-polje">
        {t2("imeKartTozilnik")}
        <input value={tozilnik} maxLength={60} placeholder={predlog} onChange={(e) => setTozilnik(e.target.value)} />
      </label>
      <fieldset className="lina-ime-polje">
        <legend>{t2("imeKartSpol")}</legend>
        {(
          [
            ["moski", t2("imeKartMoski")],
            ["zenski", t2("imeKartZenski")],
            ["neopredeljeno", t2("imeKartNeopredeljeno")],
          ] as const
        ).map(([vrednost, oznaka]) => (
          <label key={vrednost}>
            <input type="radio" name="lina-spol" value={vrednost} checked={spol === vrednost} onChange={() => setSpol(vrednost)} /> {oznaka}
          </label>
        ))}
      </fieldset>
      <div className="lina-ime-gumbi">
        <button type="submit" disabled={zasedeno || !cisto || !spol} className="lina-ime-shrani">
          {t2("imeKartShrani")}
        </button>
        <button type="button" className="lina-mot-gumb" onClick={() => { odlozena = true; setSkrita(true); }}>
          {t2("imeKartPozneje")}
        </button>
      </div>
      {napaka ? (
        <p role="alert" className="lina-ime-napaka">
          {t2("imeKartNapaka")}
        </p>
      ) : null}
    </form>
  );
}
