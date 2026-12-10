import { useEffect, useState } from "react";
import { t } from "@/lib/lina/besedila.ts";

export type Tema = "sistem" | "svetla" | "temna";
const KLJUC = "lina-tema";

/**
 * Skript v <head>: nastavi data-theme pred prvim izrisom (brez utripa).
 * Po želji lastnika (28. 11. 2026) je privzeta tema TEMNA (črno ozadje). Svetla se uporabi, če jo lastnik izbere ali če
 * izbere »sistem« in je sistem svetel.
 */
export const SKRIPT_TEMA =
  'try{var t=localStorage.getItem("lina-tema");var d=document.documentElement;if(t==="svetla")d.dataset.theme="light";else if(t==="sistem"){if(window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches)d.dataset.theme="light";else d.dataset.theme="dark";}else d.dataset.theme="dark";}catch(e){}';

function uporabi(tema: Tema) {
  const el = document.documentElement;
  // enako kot SKRIPT_TEMA: »sistem« je svetel samo, kadar sistem izrecno zahteva svetlo
  const sistemSvetel = typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches;
  el.dataset.theme = tema === "svetla" || (tema === "sistem" && sistemSvetel) ? "light" : "dark";
}

export function TemaPreklop() {
  const [tema, setTema] = useState<Tema>("temna");
  useEffect(() => {
    try {
      const s = localStorage.getItem(KLJUC);
      if (s === "temna" || s === "svetla" || s === "sistem") setTema(s);
    } catch {
      /* shramba ni na voljo: ostane sistem */
    }
  }, []);
  useEffect(() => {
    if (tema !== "sistem" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia("(prefers-color-scheme: light)");
    const ob = () => uporabi("sistem");
    m.addEventListener("change", ob);
    return () => m.removeEventListener("change", ob);
  }, [tema]);
  const izberi = (nova: Tema) => {
    setTema(nova);
    uporabi(nova);
    try {
      localStorage.setItem(KLJUC, nova);
    } catch {
      /* izbira velja do zaprtja strani */
    }
  };
  return (
    <label className="flex items-center gap-2 text-sm text-[var(--color-moss)]">
      <span>{t("tema")}</span>
      <select
        value={tema}
        onChange={(e) => izberi(e.target.value as Tema)}
        className="rounded-full border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-1.5 text-sm text-[var(--color-ink)]"
      >
        <option value="sistem">{t("temaSistem")}</option>
        <option value="svetla">{t("temaSvetla")}</option>
        <option value="temna">{t("temaTemna")}</option>
      </select>
    </label>
  );
}
