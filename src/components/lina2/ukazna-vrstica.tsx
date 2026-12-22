import type { RefObject } from "react";
import { t2 } from "./besedila.ts";
import { ARIA_BLIZNJICA_UKAZA } from "./bliznjica-ukaza.ts";
import { Ikona } from "./domov.tsx";

/**
 * Ukazna vrstica Domova (Z1, Z4 posveta zasnove 19. 12. 2026): eno glavno dejanje. Polje, Mikrofon in Poslji (samo, ko je besedilo).
 * Brez gumba tipkovnice, odjave in izbirnika modela (odjava je na dnu levega menija, model v pogovoru in Nastavitvah).
 * `/` in Ctrl+K skoceta sem (okvir.tsx, bliznjica-ukaza.ts).
 */
export function UkaznaVrstica({ vrednost, onVrednost, onPoslji, onMikrofon, vnosRef }: {
  vrednost: string;
  onVrednost: (v: string) => void;
  onPoslji: () => void;
  onMikrofon: () => void;
  vnosRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <form
      className="lina2-iskanje lina2-ukazna"
      aria-label={t2("ukaznaAria")}
      onSubmit={(e) => {
        e.preventDefault();
        onPoslji();
      }}
    >
      {/* C10-b: dolga ali vecvrsticna naloga je vidna; polje raste do 6 vrstic (lina2.css), nato se pomika */}
      <textarea
        ref={vnosRef}
        rows={1}
        value={vrednost}
        onChange={(e) => onVrednost(e.target.value)}
        onKeyDown={(e) => {
          // kot v Pogovoru: Enter poslje (ne med sestavljanjem znakov), Shift+Enter je nova vrstica
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onPoslji();
        }}
        placeholder={t2("iskanjeNamig")}
        aria-label={t2("iskanjeAria")}
        aria-keyshortcuts={ARIA_BLIZNJICA_UKAZA}
        data-ukazno-polje=""
        maxLength={4000}
      />
      {vrednost.trim() ? (
        <button type="submit" className="lina2-poslji" aria-label={t2("iskanjePosli")} title={t2("iskanjePosli")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </button>
      ) : null}
      <button type="button" className="lina2-ikona-gumb" aria-label={t2("mikAria")} title={t2("mikAria")} onClick={onMikrofon}>
        <Ikona ime="mik" />
      </button>
    </form>
  );
}
