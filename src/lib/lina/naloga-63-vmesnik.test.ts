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
// pogoste slovenske besede brez stresic (slepi pregled 63, kroga 1 in 2: »Izbira modela za pogovor«, »Brez mer«, »O delavnici« ...)
const SLOVENSKO = /[čšžČŠŽ]|\b(NUJNO|V teku|Zapri|Shrani|Novo geslo|Aktivno|Osvezi|Preglej|Napaka|Izbira|Privzet[a-z]*|[Bb]rez|Odprtih|jedro|delavnic[a-z]*|Potrdi|za|pri|je|ni|bo)\b/;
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

/** Besedilo literala (tudi predloge z ${…}: samo stalni deli). */
function besedilo(v: ts.Node): string | null {
  if (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) return v.text;
  if (ts.isTemplateExpression(v)) return [v.head.text, ...v.templateSpans.map((x) => x.literal.text)].join(" ");
  return null;
}

/**
 * Niz je prikazan, ce je JSX besedilo, vrednost prikaznega atributa, (prek ?:, ||, ??) otrok {…} v JSX ali argument
 * nastavljalca stanja set*(…) (napake in sporocila, ki jih komponenta izpise).
 */
function prikazan(v: ts.Node): string | null {
  if (ts.isJsxText(v)) return v.text.trim() || null;
  const b = besedilo(v);
  if (b === null) return null;
  let a: ts.Node = v.parent;
  while (ts.isConditionalExpression(a) || ts.isParenthesizedExpression(a) || (ts.isBinaryExpression(a) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(a.operatorToken.kind))) a = a.parent;
  if (ts.isCallExpression(a) && ts.isIdentifier(a.expression) && /^(set|on)[A-Z]/.test(a.expression.text)) return b;
  if (ts.isJsxExpression(a)) a = a.parent;
  if (ts.isJsxAttribute(a)) return ATRIBUTI.has(a.name.getText()) ? b : null;
  return ts.isJsxElement(a) || ts.isJsxFragment(a) ? b : null;
}

/** Gnezden <form> (ali obrazec gesla VnosGeslaLastnika znotraj <form>): oddaja notranjega sprozi tudi zunanjega. */
export function gnezdeniObrazci(viri: Record<string, string>): string[] {
  const izid: string[] = [];
  for (const [ime, vir] of Object.entries(viri)) {
    const sf = ts.createSourceFile(ime, vir, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const oznaka = (v: ts.Node) => (ts.isJsxElement(v) ? v.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(v) ? v.tagName.getText() : null);
    const obisci = (v: ts.Node, vObrazcu: boolean) => {
      const o = oznaka(v);
      if (vObrazcu && (o === "form" || o === "VnosGeslaLastnika")) izid.push(`${ime}:${sf.getLineAndCharacterOfPosition(v.getStart()).line + 1}: ${o}`);
      ts.forEachChild(v, (x) => obisci(x, vObrazcu || o === "form"));
    };
    obisci(sf, false);
  }
  return izid;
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

test("preverba ujame tudi nize v set*(…), predloge in besede brez stresic (slepi pregled 63)", () => {
  const vir = [
    'setNapaka(e instanceof Error ? e.message : "Napaka pri preverjanju.");',
    "setSporocilo(`Ključi usklajeni (${n} računalnikov).`);",
    'const a = <select title="Izbira modela za pogovor"><option>Privzeti model</option></select>;',
    'setNapaka(t2("kljuc")); const b = <p>{`${n} min`}</p>;',
    'onError(e.message || "Napaka pri branju"); const c = <p>{x.notes || "Brez mer"}</p>;',
  ].join("\n");
  assert.deepEqual(trdaSlovenskaBesedila({ "y.tsx": vir }).map((x) => x.split(":").slice(0, 2).join(":")), ["y.tsx:1", "y.tsx:2", "y.tsx:3", "y.tsx:3", "y.tsx:5", "y.tsx:5"]);
});

test("v komponentah ni gnezdenega <form> in obrazec gesla ni znotraj obrazca (Racunalnik, naloga 63)", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.deepEqual(gnezdeniObrazci(viri), []);
  const staro = "const x = <form onSubmit={a}><h3>Naloge</h3><div><VnosGeslaLastnika /></div><input /></form>;";
  assert.deepEqual(gnezdeniObrazci({ "r.tsx": staro }), ["r.tsx:1: VnosGeslaLastnika"]);
  assert.deepEqual(gnezdeniObrazci({ "r.tsx": "const x = <div><VnosGeslaLastnika /><form><input /></form></div>;" }), []);
});

test("oznaka »čas je potekel« ima angleski prevod (angleska Lina je zapisala slovensko oznako brez č)", () => {
  assert.notEqual(en.casPotekel, sl.casPotekel);
  assert.doesNotMatch(en.casPotekel, /potekel/);
});
