/** Z8 (posvet zasnove 19. 12. 2026): `/` (ko fokus ni v vnosu) in Ctrl+K skočita v ukazno polje; nikoli med IME, v dialogu ali z Alt. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ARIA_BLIZNJICA_UKAZA, dejanjeBliznjice, jeBliznjicaUkaza, zapriMeni } from "./bliznjica-ukaza.ts";

const d = (key: string, o: Partial<Parameters<typeof jeBliznjicaUkaza>[0]> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...o });

test("`/` zunaj vnosa skoci v ukazno polje; v vnosu ostane navaden znak", () => {
  assert.equal(jeBliznjicaUkaza(d("/")), true);
  assert.equal(jeBliznjicaUkaza(d("/", { vVnosu: true })), false);
  assert.equal(jeBliznjicaUkaza(d("/", { ctrlKey: true })), false);
});

test("Ctrl+K (in Cmd+K) skoci v ukazno polje tudi iz vnosa", () => {
  assert.equal(jeBliznjicaUkaza(d("k", { ctrlKey: true })), true);
  assert.equal(jeBliznjicaUkaza(d("K", { ctrlKey: true, vVnosu: true })), true);
  assert.equal(jeBliznjicaUkaza(d("k", { metaKey: true })), true);
  assert.equal(jeBliznjicaUkaza(d("k")), false);
  assert.equal(jeBliznjicaUkaza(d("k", { ctrlKey: true, altKey: true })), false);
});

test("nikoli med sestavljanjem znakov (IME), v dialogu ali ce je dogodek ze obdelan", () => {
  assert.equal(jeBliznjicaUkaza(d("/", { isComposing: true })), false);
  assert.equal(jeBliznjicaUkaza(d("k", { ctrlKey: true, vDialogu: true })), false);
  assert.equal(jeBliznjicaUkaza(d("/", { defaultPrevented: true })), false);
});


// Pregled zasnove (SREDNJE-1): Ctrl+K iz polja na strani brez ukaznega polja ne sme zapustiti strani (izgubil bi se nevpisan vnos)
test("Ctrl+K v polju brez ukaznega polja na strani ne odpre Domova; zunaj polja ga", () => {
  assert.equal(dejanjeBliznjice(d("k", { ctrlKey: true, vVnosu: true }), false), null);
  assert.equal(dejanjeBliznjice(d("k", { ctrlKey: true, vVnosu: true }), true), "fokus");
  assert.equal(dejanjeBliznjice(d("k", { ctrlKey: true }), false), "domov");
  assert.equal(dejanjeBliznjice(d("/"), false), "domov");
  assert.equal(dejanjeBliznjice(d("/"), true), "fokus");
  assert.equal(dejanjeBliznjice(d("/", { vVnosu: true }), false), null);
  assert.equal(dejanjeBliznjice(d("x"), true), null);
});

test("Meta+K je v aria-keyshortcuts", () => {
  assert.equal(ARIA_BLIZNJICA_UKAZA, "/ Control+K Meta+K");
});

// Pregled zasnove (SREDNJE-2): Escape v meniju ⋯ zapre meni, vrne fokus na summary in ne doseze poslusalca, ki ustavi Lino
test("zapriMeni: Escape zapre odprt meni, vrne fokus in ustavi sirjenje; drugo pusti", () => {
  let fokus = 0, prev = 0, stop = 0;
  const meni = { open: true, querySelector: () => ({ focus: () => { fokus++; } }) };
  const esc = { key: "Escape", preventDefault: () => { prev++; }, stopPropagation: () => { stop++; } };
  assert.equal(zapriMeni(meni, esc), true);
  assert.deepEqual([meni.open, fokus, prev, stop], [false, 1, 1, 1]);
  assert.equal(zapriMeni(meni, esc), false, "zaprt meni: Escape gre naprej (ustavi Lino)");
  assert.equal(stop, 1);
  meni.open = true;
  assert.equal(zapriMeni(meni, { ...esc, key: "a" }), false);
  assert.equal(meni.open, true);
  assert.equal(zapriMeni(meni), true, "klik zunaj: zapre brez premika fokusa");
  assert.deepEqual([meni.open, fokus], [false, 1]);
});
