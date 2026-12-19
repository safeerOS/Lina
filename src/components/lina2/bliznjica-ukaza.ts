/**
 * Z8: bliznjica do ukaznega polja. `/` samo, ko fokus ni v vnosu (tam je navaden znak); Ctrl+K (Cmd+K na Macu) od koderkoli.
 * Nikoli med sestavljanjem znakov (IME), v dialogu, z Alt ali ce je dogodek ze obdelal kdo drug. Cista logika (preizkus ob datoteki).
 */
export const ARIA_BLIZNJICA_UKAZA = "/ Control+K Meta+K";

export type TipkaBliznjice = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  /** fokus je v polju za vnos (input, textarea, select, contenteditable) */
  vVnosu?: boolean;
  vDialogu?: boolean;
};

export function jeBliznjicaUkaza(e: TipkaBliznjice): boolean {
  if (e.isComposing || e.defaultPrevented || e.vDialogu || e.altKey) return false;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") return true;
  return e.key === "/" && !e.ctrlKey && !e.metaKey && !e.vVnosu;
}

/**
 * Kaj naredi bliznjica: fokus ukaznega polja na tej strani, odpre Domov (in tam fokus) ali nic.
 * Iz vnosnega polja na strani brez ukaznega polja nic: z odhodom na Domov bi se izgubil nevpisan vnos.
 */
export function dejanjeBliznjice(e: TipkaBliznjice, imaPolje: boolean): "fokus" | "domov" | null {
  if (!jeBliznjicaUkaza(e)) return null;
  if (imaPolje) return "fokus";
  return e.vVnosu ? null : "domov";
}

type Meni = { open: boolean; querySelector(s: string): { focus(): void } | null };
type TipkaMenija = { key: string; preventDefault(): void; stopPropagation(): void };

/**
 * Zapre odprt meni <details>. Z dogodkom (Escape) vrne fokus na summary in ustavi sirjenje, da Escape ne ustavi ali utisa Line;
 * brez dogodka (klik zunaj) samo zapre. Vrne, ali je meni zaprl.
 */
export function zapriMeni(meni: Meni, e?: TipkaMenija): boolean {
  if ((e && e.key !== "Escape") || !meni.open) return false;
  meni.open = false;
  if (e) {
    meni.querySelector("summary")?.focus();
    e.preventDefault();
    e.stopPropagation();
  }
  return true;
}

/** Iz dogodka brskalnika: ali je cilj vnosno polje oz. znotraj dialoga. */
export function tipkaIzDogodka(e: KeyboardEvent): TipkaBliznjice {
  const cilj = e.target as HTMLElement | null;
  const vVnosu = Boolean(cilj && (cilj.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(cilj.tagName)));
  const vDialogu = Boolean(cilj?.closest?.("dialog, [role='dialog'], [aria-modal='true']"));
  return { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, isComposing: e.isComposing || e.keyCode === 229, defaultPrevented: e.defaultPrevented, vVnosu, vDialogu };
}
