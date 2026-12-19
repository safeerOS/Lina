import { useEffect, useState } from "react";
import { krajUporabnikaFn, shraniKrajUporabnikaFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

/** Kraj uporabnika (18. 12. 2026): privzeti kraj za vreme, kolesa in sonce; prazno = priblizek po casovnem pasu sistema. */
const POLJE = "rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-2 py-1 text-sm";

export function KrajNastavitev() {
  const [kraj, setKraj] = useState<string | null>(null);
  const [sistem, setSistem] = useState("");
  const [stanje, setStanje] = useState<"" | "ok" | "napaka" | "vnos">("");
  useEffect(() => {
    let zivo = true;
    krajUporabnikaFn()
      .then((x) => {
        if (!zivo) return;
        setKraj(x.kraj);
        setSistem(x.sistem);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  if (kraj === null) return null;
  async function shrani(e: React.FormEvent) {
    e.preventDefault();
    const v = (kraj ?? "").trim();
    if (v.length === 1 || v.length > 120) return setStanje("vnos");
    try {
      const x = await shraniKrajUporabnikaFn({ data: { kraj: kraj ?? "" } });
      setKraj(x.kraj);
      setStanje("ok");
    } catch {
      setStanje("napaka");
    }
  }
  return (
    <form className="mt-5" onSubmit={(e) => void shrani(e)}>
      <label htmlFor="kraj-uporabnika" className="text-sm font-semibold">{t2("krajNaslov")}</label>
      <p id="kraj-uporabnika-opis" className="mt-1 text-xs text-[var(--color-moss)]">
        {t2("krajOpis")} {sistem ? `${t2("krajSistem")} ${sistem}.` : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input id="kraj-uporabnika" aria-describedby="kraj-uporabnika-opis" className={POLJE} value={kraj} maxLength={120} autoComplete="address-level2" placeholder={sistem}
          onChange={(e) => { setKraj(e.target.value); setStanje(""); }} />
        <button type="submit" className={POLJE}>{t2("krajShrani")}</button>
        <span role="status" className="text-xs">{stanje === "ok" ? t2("krajShranjeno") : stanje === "vnos" ? t2("krajNapaka") : stanje === "napaka" ? t2("krajNapakaShranjevanja") : ""}</span>
      </div>
    </form>
  );
}
