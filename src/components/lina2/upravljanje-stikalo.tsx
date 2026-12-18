import { useEffect, useId, useState } from "react";
import { nastaviUpravljanjeStikaloFn, upravljanjeStikaloFn } from "@/lib/lina/functions.ts";
import { t2 } from "./besedila.ts";

/** Naloga 68: stikalo »Lina sme upravljati racunalnik« (privzeto vklopljeno): dejanja v dovoljenem oknu, vsako z »Dovoli enkrat«. */
export function UpravljanjeStikalo({ razred }: { razred: string }) {
  const [vklop, setVklop] = useState<boolean | null>(null);
  const [naVoljo, setNaVoljo] = useState(true);
  const [nacin, setNacin] = useState<"vodenje" | "dry-run" | "ozadje">("vodenje");
  const [takojsnji, setTakojsnji] = useState(true);
  const takojsnjiId = useId();
  const opisId = useId();
  const nacinId = useId();
  const nacinOpisId = useId();
  const [shranjujem, setShranjujem] = useState(false);
  const [sporocilo, setSporocilo] = useState("");
  useEffect(() => {
    let zivo = true;
    upravljanjeStikaloFn()
      .then((n) => {
        if (!zivo) return;
        setVklop(n.vklopljen);
        setNaVoljo(n.naVoljo);
        setNacin(n.nacin);
        setTakojsnji(n.takojsnjiUkazi);
      })
      .catch(() => undefined);
    return () => {
      zivo = false;
    };
  }, []);
  async function spremeni(nov: boolean) {
    setSporocilo("");
    setShranjujem(true); // tudi glavno stikalo: vklop in takojsnji izklop ne smeta tekmovati (Grok D #4)
    try {
      setVklop((await nastaviUpravljanjeStikaloFn({ data: { vklop: nov } })).vklopljen);
    } catch {
      setSporocilo(t2("upravljanjeNapaka"));
    } finally {
      setShranjujem(false);
    }
  }
  async function spremeniNacin(nov: string) {
    setSporocilo("");
    setShranjujem(true); // en zahtevek naenkrat: odgovor zadnje izbire ne more priti pred starejšim
    try {
      setNacin((await nastaviUpravljanjeStikaloFn({ data: { nacin: nov } })).nacin);
    } catch {
      setSporocilo(t2("upravljanjeNapaka"));
    } finally {
      setShranjujem(false);
    }
  }
  async function spremeniTakojsnji(nov: boolean) {
    setSporocilo("");
    setShranjujem(true);
    try {
      setTakojsnji((await nastaviUpravljanjeStikaloFn({ data: { takojsnji: nov } })).takojsnjiUkazi);
    } catch {
      setSporocilo(t2("upravljanjeNapaka"));
    } finally {
      setShranjujem(false);
    }
  }
  if (vklop === null) return null;
  return (
    <div className="mt-4">
      <label className={razred}>
        <input type="checkbox" checked={vklop && naVoljo} disabled={!naVoljo || shranjujem} aria-describedby={opisId} onChange={(e) => void spremeni(e.target.checked)} />
        {t2("upravljanjeNaslov")}
      </label>
      <p id={opisId} className="mt-1 text-xs text-[var(--color-moss)]">{t2(naVoljo ? "upravljanjeOpis" : "upravljanjeNiNaVoljoWindows")}</p>
      {vklop && naVoljo ? (
        <div className="mt-2">
          <label htmlFor={nacinId} className="text-xs text-[var(--color-moss)]">
            {t2("upravljanjeNacin")}{" "}
          </label>
          <select id={nacinId} value={nacin} disabled={shranjujem} aria-describedby={nacinOpisId} onChange={(e) => void spremeniNacin(e.target.value)} className="rounded border border-[var(--color-moss)] bg-transparent px-1 py-0.5 text-xs">
            <option value="vodenje">{t2("upravljanjeNacinVodenje")}</option>
            <option value="dry-run">{t2("upravljanjeNacinDryRun")}</option>
            <option value="ozadje">{t2("upravljanjeNacinOzadje")}</option>
          </select>
          <p id={nacinOpisId} className="mt-1 text-xs text-[var(--color-moss)]">{t2(nacin === "dry-run" ? "upravljanjeOpisDryRun" : nacin === "ozadje" ? "upravljanjeOpisOzadje" : "upravljanjeOpisVodenje")}</p>
          <label className={`${razred} mt-2`}>
            <input type="checkbox" checked={takojsnji} disabled={shranjujem} aria-describedby={takojsnjiId} onChange={(e) => void spremeniTakojsnji(e.target.checked)} />
            {t2("upravljanjeTakojsnji")}
          </label>
          <p id={takojsnjiId} className="mt-1 text-xs text-[var(--color-moss)]">{t2("upravljanjeOpisTakojsnji")}</p>
        </div>
      ) : null}
      {sporocilo ? (
        <p role="status" className="text-xs text-[var(--color-brass)]">
          {sporocilo}
        </p>
      ) : null}
    </div>
  );
}
