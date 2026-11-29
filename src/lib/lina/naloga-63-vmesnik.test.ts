import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { en, sl } from "./besedila.ts";

// Naloga 63 (29. 11. 2026, pregled vseh zaslonov v sl in en): angleski vmesnik je kazal slovenska besedila, zapisana kar v
// komponentah (Klici: »Računalnik«, »NUJNO«; Pogovor: »Polna širina«, namig polja; Racunalnik: obrazec gesla; Nastavitve:
// geslo lastnika). Pravilo: besedilo, ki ga uporabnik vidi (JSX besedilo, title/placeholder/aria-label/alt, niz kot otrok
// JSX), gre skozi t/t2/tD. Preverba isce slovenske crke in pogoste slovenske besede brez stresic.
const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../components");
const SLOVENSKO = /[čšžČŠŽ]|\b(NUJNO|V teku|Zapri|Shrani|Novo geslo|Aktivno|Osvezi|Preglej)\b/;
const ATRIBUTI = new Set(["title", "placeholder", "aria-label", "alt"]);
// Ime jezika v izbirniku jezika je namerno v svojem jeziku.
const DOVOLJENO = new Set(["Slovenščina"]);

function datoteke(mapa: string): string[] {
  return readdirSync(mapa).flatMap((ime) => {
    const pot = path.join(mapa, ime);
    if (statSync(pot).isDirectory()) return datoteke(pot);
    return ime.endsWith(".tsx") ? [pot] : [];
  });
}

/** Niz je prikazan, ce je JSX besedilo, vrednost prikaznega atributa ali (prek ?:, ||, ??) neposredni otrok {…} v JSX. */
function prikazan(v: ts.Node): string | null {
  if (ts.isJsxText(v)) return v.text.trim() || null;
  if (!ts.isStringLiteral(v) && !ts.isNoSubstitutionTemplateLiteral(v)) return null;
  let a: ts.Node = v.parent;
  while (ts.isConditionalExpression(a) || ts.isParenthesizedExpression(a) || (ts.isBinaryExpression(a) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(a.operatorToken.kind))) a = a.parent;
  if (ts.isJsxExpression(a)) a = a.parent;
  if (ts.isJsxAttribute(a)) return ATRIBUTI.has(a.name.getText()) ? v.text : null;
  return ts.isJsxElement(a) || ts.isJsxFragment(a) ? v.text : null;
}

export function trdaSlovenskaBesedila(viri: Record<string, string>): string[] {
  const izid: string[] = [];
  for (const [ime, vir] of Object.entries(viri)) {
    const sf = ts.createSourceFile(ime, vir, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const obisci = (v: ts.Node) => {
      const b = prikazan(v);
      if (b && SLOVENSKO.test(b) && !DOVOLJENO.has(b)) izid.push(`${ime}:${sf.getLineAndCharacterOfPosition(v.getStart()).line + 1}: ${b.slice(0, 60)}`);
      ts.forEachChild(v, obisci);
    };
    obisci(sf);
  }
  return izid;
}

test("komponente nimajo trdo zapisanih slovenskih besedil, ki jih uporabnik vidi (angleski vmesnik)", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.ok(Object.keys(viri).length > 20);
  assert.deepEqual(trdaSlovenskaBesedila(viri), []);
});

test("preverba ujame JSX besedilo, atribut in niz v pogoju; spusti klice in primerjave", () => {
  const vir = [
    "const a = <span>Računalnik</span>;",
    'const b = <input placeholder="npr. Domači strežnik" />;',
    'const c = <span>{x ? "Polna širina" : "Pregled dneva"}</span>;',
    'const d = <b>{t2("kljuc")}</b>; const e = s.includes("čaka vašo potrditev");',
    'const f = <option>{"Slovenščina"}</option>;',
  ].join("\n");
  assert.deepEqual(trdaSlovenskaBesedila({ "x.tsx": vir }), ["x.tsx:1: Računalnik", "x.tsx:2: npr. Domači strežnik", "x.tsx:3: Polna širina"]);
});

test("oznaka »čas je potekel« ima angleski prevod (angleska Lina je zapisala slovensko oznako brez č)", () => {
  assert.notEqual(en.casPotekel, sl.casPotekel);
  assert.doesNotMatch(en.casPotekel, /potekel/);
});
