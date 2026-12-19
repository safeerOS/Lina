/**
 * Preverba datoteke .sql, ki jo je Lina pravkar zapisala: tihe napake poizvedb (zamisel: ucno gradivo »SQL for Data Analysis«, brez
 * navedene licence, prebrano 17. 12. 2026; koda je nasa). Besedilo se samo pregleda, NIKOLI ne izvede. Najdba je opomba modelu.
 * shortcut: brez razclenjevalnika SQL, zato le vzorci, ki veljajo v vseh narecjih; vec pravil sele s pravim razclenjevalnikom.
 */
import { readFile, stat } from "node:fs/promises";

const NAJVEC_B = 50_000;
const NAJVEC_GLOBINA = 30;
const presledki = (s: string) => s.replace(/[^\n]/g, " ");

/** Komentarji in nizi v presledke, imena v narekovajih v x; dolzina in vrstice ostanejo. */
const ocisti = (sql: string) =>
  sql.replace(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\$(\w*)\$[\s\S]*?(?:\$\1\$|$)|'(?:[^']|'')*(?:'|$)|"[^"]*"|`[^`]*`|\[[A-Za-z_][^\]\n]{0,128}\]/g, (z) => (/^["`[]/.test(z) ? z.replace(/[^\n]/g, "x") : presledki(z)));

/** Stavek razdeli na ravni: podpoizvedbe (in FILTER (WHERE ...)) so svoje ravni, v zunanji so prazne. */
function ravni(besedilo: string, odmik: number, globina = 0): Array<{ t: string; od: number }> {
  const izhod = [{ t: besedilo, od: odmik }];
  const odprti: number[] = [];
  const zunanja = [...besedilo];
  let pod = -1; // globina zunanje podpoizvedbe
  let zacetek = 0;
  for (let i = 0; i < besedilo.length; i++) {
    if (besedilo[i] === "(") {
      odprti.push(i);
      if (pod < 0 && /^\(\s*(?:SELECT|WITH|WHERE)\b/i.test(besedilo.slice(i, i + 200))) [pod, zacetek] = [odprti.length, i + 1];
    } else if (besedilo[i] === ")") {
      if (pod >= 0 && odprti.length === pod) {
        const notranja = besedilo.slice(zacetek, i);
        if (globina < NAJVEC_GLOBINA) for (const r of ravni(notranja, odmik + zacetek, globina + 1)) izhod.push(r);
        for (let j = zacetek; j < i; j++) if (zunanja[j] !== "\n") zunanja[j] = " ";
        pod = -1;
      }
      odprti.pop();
    }
  }
  izhod[0].t = zunanja.join("");
  return izhod;
}

export function najdbeSql(sql: string): string[] {
  // GO (T-SQL) v svoji vrstici konca stavek
  const cist = ocisti(sql).replace(/^[ \t]*GO[ \t]*$/gim, (z) => ";".padEnd(z.length));
  const najdbe = new Map<string, number>();
  let klicev = 0;
  const dodaj = (mesto: number, b: string) => {
    if (++klicev > 200) return;
    const v = cist.slice(0, mesto).split("\n").length;
    najdbe.set(`vrstica ${v}: ${b}`, v);
  };
  for (const stavek of cist.matchAll(/[^;]+/g)) {
    for (const { t, od } of ravni(stavek[0], stavek.index)) {
      const zacetek = od + t.search(/\S/);
      // = NULL je pravilen samo v SET in pri parametrih; v pogoju ni nikoli resnicen
      let zadnja = "";
      for (const m of t.matchAll(/\b(?:WHERE|HAVING|ON|WHEN|SET|UPDATE|THEN|ELSE|END|SELECT|DECLARE|CREATE|ALTER|EXEC(?:UTE)?)\b|(?<![:@<>=])(?:=|<>|!=)\s*NULL\b/gi)) {
        if (/^\w/.test(m[0])) zadnja = m[0].toUpperCase();
        else if (["WHERE", "HAVING", "ON", "WHEN"].includes(zadnja)) dodaj(od + m.index, "primerjava z NULL ni nikoli resnicna; uporabi IS NULL ali IS NOT NULL");
      }
      const pogoj = /\bWHERE\b[\s\S]*?(?=\b(?:GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|UNION|INTERSECT|EXCEPT|WINDOW|RETURNING)\b|\n\s*(?:SELECT|INSERT|UPDATE|DELETE|DECLARE|SET|EXEC(?:UTE)?)\b|$)/i.exec(t);
      const zdruzi = pogoj && /\b(?:SUM|COUNT|AVG)\s*\(/i.exec(pogoj[0]);
      if (pogoj && zdruzi) dodaj(od + pogoj.index + zdruzi.index, "WHERE se izvede pred zdruzevanjem; pogoj za SUM, COUNT ali AVG sodi v HAVING");
      if (!/\bWHERE\b/i.test(t) && /^\s*(?:DELETE\s+FROM|UPDATE\s+[\s\S]*?\bSET)\b/i.test(t)) dodaj(zacetek, "brez WHERE spremeni ali izbrise VSE vrstice tabele; preveri, da je to namen");
      for (const m of t.matchAll(/\bLEFT\s+(?:OUTER\s+)?JOIN\s+([\w.]+)(?:\s+(?:AS\s+)?(?!ON\b|USING\b)(\w+))?/gi)) {
        const ime = m[2] ?? m[1].split(".").at(-1) ?? "";
        const primerja = pogoj && new RegExp(String.raw`\b${ime}\.\w+\s*(?:=|<|>|!=|(?:NOT\s+)?(?:LIKE|IN|BETWEEN)\b)`, "i").exec(pogoj[0]);
        if (pogoj && primerja && !/\bOR\b/i.test(pogoj[0]) && !/\bIS\s+NULL\b/i.test(pogoj[0])) dodaj(od + pogoj.index + primerja.index, `pogoj na ${ime} v WHERE izloci vrstice brez para, LEFT JOIN postane INNER; pogoj prestavi v ON`);
      }
      // samo, kadar je leva stran kljuc id, desna pa tuji kljuc: sicer lahko COUNT(*) pravilno steje leve vrstice (racuni s sifrantom)
      const stej = /\bCOUNT\s*\(\s*\*\s*\)/i.exec(t);
      const skupina = /\bGROUP\s+BY\b([\s\S]*)/i.exec(t);
      const par = /\bLEFT\s+(?:OUTER\s+)?JOIN\s+[\w.]+(?:\s+(?:AS\s+)?\w+)?\s+ON\s+(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)/i.exec(t);
      if (stej && skupina && par && (par[2].toLowerCase() === "id") !== (par[4].toLowerCase() === "id")) {
        const [leva, desna] = par[2].toLowerCase() === "id" ? [par[1], par[3]] : [par[3], par[1]];
        const jeDesna = new RegExp(String.raw`\bJOIN\s+(?:[\w.]+\s+(?:AS\s+)?)?(?:\w+\.)?${desna}\s+ON\b`, "i").test(t);
        if (jeDesna && new RegExp(String.raw`\b${leva}\.`, "i").test(skupina[1]) && !new RegExp(String.raw`\b${desna}\.`, "i").test(skupina[1])) dodaj(od + stej.index, "COUNT(*) pri LEFT JOIN steje tudi vrstico brez para (1 namesto 0); stej stolpec desne tabele");
      }
      for (const m of t.matchAll(/\bAVG\s*\(((?:[^()]|\([^()]*\)){0,200})\)/gi)) {
        if (/[a-z_][^/]*\/\s*(?:NULLIF\s*\(\s*)?[a-z_]/i.test(m[1])) dodaj(od + m.index, "povprecje razmerij da majhni in veliki vrstici enako tezo; skupni delez ali marza je SUM(stevec) / SUM(imenovalec)");
      }
      const zamik = /\bOFFSET\s+[\d:?@$]/i.exec(t);
      if (zamik && !/\bORDER\s+BY\b/i.test(t)) dodaj(od + zamik.index, "OFFSET brez ORDER BY: vrstni red ni dolocen, strani se lahko ponovijo ali izpustijo; razvrsti po enolicnem stolpcu");
    }
  }
  for (const m of cist.matchAll(/\bNOT\s+IN\s*\(\s*SELECT\b/gi)) {
    let konec = m.index + m[0].indexOf("(") + 1;
    for (let globina = 1; konec < cist.length && globina > 0; konec++) globina += cist[konec] === "(" ? 1 : cist[konec] === ")" ? -1 : 0;
    if (!/\bIS\s+NOT\s+NULL\b/i.test(cist.slice(m.index, konec))) dodaj(m.index, "ce podpoizvedba vrne tudi NULL, NOT IN ne vrne nobene vrstice; uporabi NOT EXISTS ali dodaj IS NOT NULL");
  }
  return [...najdbe].sort((a, b) => a[1] - b[1]).slice(0, 10).map(([b]) => b);
}

/** Opomba k izidu zapisa; prazno, ce ni najdb. Nepregledano datoteko pove, ker »brez opombe« ne sme pomeniti »preverjeno«. */
export async function preveriSql(pot: string): Promise<string> {
  try {
    if ((await stat(pot)).size > NAJVEC_B) return " SQL preverba ni bila izvedena (prevelika datoteka).";
    const najdbe = najdbeSql(await readFile(pot, "utf8"));
    return najdbe.length ? `\nPREVERBA SQL (popravi resnicne napake, namerno kodo pusti):\n${najdbe.join("\n")}` : "";
  } catch {
    return " SQL preverba ni bila izvedena.";
  }
}
