/**
 * Zanesljivo kopiranje besedila na odlozisce (clipboard).
 *
 * Podpira sodobni navigator.clipboard.writeText ter preizkusen univerzalni
 * rezervni mehanizem prek document.execCommand('copy'), ki deluje tudi v
 * Electron okolju ali kadar okno nima posebnih dovoljenj za odlozisce.
 * Komentarji brez sumnikov.
 */
export async function kopirajBesedilo(besedilo: string): Promise<boolean> {
  if (!besedilo) return false;

  // 1. Poskusi sodobni navigator.clipboard API
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(besedilo);
      return true;
    } catch {
      // Nadaljuj na zanesljiv rezervni mehanizem spodaj
    }
  }

  // 2. Univerzalni rezervni mehanizem za Electron / DOM
  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = besedilo;
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      textarea.style.top = "-9999px";
      textarea.style.opacity = "0";
      textarea.setAttribute("readonly", "");
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, besedilo.length);
      const uspeh = document.execCommand("copy");
      document.body.removeChild(textarea);
      return uspeh;
    } catch {
      return false;
    }
  }

  return false;
}
