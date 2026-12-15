/**
 * Lina uporablja Orco (stablyai/orca, MIT) kot orodje: seznam terminalov, branje izpisa, posiljanje besedila, odpiranje zavihka z ukazom.
 * Tu so samo ciste funkcije (oblika klica, razrez ukaza); izvedba in pravila so v lina-kernel.server.ts (orodje »orca«).
 * Lastnik 8. 12. 2026: »lina naj zna uporabljati tudi orca«. Komentarji brez sumnikov.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";

export const DEJANJA_ORCE = ["seznam", "preberi", "poslji", "odpri"] as const;
const ROCAJ = /^term_[A-Za-z0-9-]{1,80}$/;
// krmilni in nevidni znaki (nova vrstica, Escape, C1, locila vrstic, smerni znaki, nicelna sirina, nenavadni presledki):
// v terminalu bi bili tipke, v vprasanju lastniku pa bi prikaz locili od tega, kar se izvede
// (Default_Ignorable: izbirniki razlicic, Hangul polnila ... - skrito besedilo za agenta, ki ga lastnik v vprasanju ne vidi; U+2800 prazen Braille;
// Co zasebna raba, Cs osamljen nadomestek: CLI bi dobil U+FFFD, lastnik pa videl drugo)
const jeKrmilni = (v: string) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cs}\u2800]|[^\P{Zs} ]/u.test(v);
// shortcut: pravilo Kernela (lina-kernel.py, pod odtisom zaveze) zavrne argument z imenom nad 255 bajtov kot neveljaven vhod;
// dvigni, ko bo pravilo to preneslo. Daljso nalogo Lina zapise v datoteko in agentu poslje pot.
export const NAJVEC_BESEDILA_ORCE = 240;

export type KlicOrce = { argv: string[]; /** besedilo, ki ga terminal dobi (poslji, odpri) */ vsebina: string | null; /** mapa novega zavihka (odpri) */ mapa: string | null };

/** Besedilo za terminal: neprazno, omejeno, brez krmilnih znakov, ne zacne z »-« (CLI bi ga bral kot zastavico). */
function besedilo(v: unknown, ime: string, najvec: number): string | { napaka: string } {
  if (typeof v !== "string" || !v.trim()) return { napaka: `Orca: manjka ${ime}.` };
  if (Buffer.byteLength(v, "utf8") > najvec) return { napaka: `Orca: ${ime} je predolgo (najvec ${najvec} bajtov; daljso nalogo zapisi v datoteko in poslji pot).` };
  if (jeKrmilni(v)) return { napaka: `Orca: ${ime} vsebuje krmilne znake ali novo vrstico (v terminalu bi bili tipke).` };
  if (v.startsWith("-")) return { napaka: `Orca: ${ime} se ne sme zaceti z »-«.` };
  return v;
}

/** Argumenti orodja -> natancno ena od stirih oblik klica Orcinega CLI; vse drugo je napaka (nikoli prost seznam argumentov modela). */
export function argvOrce(cli: string, a: Record<string, unknown>): KlicOrce | { napaka: string } {
  const rocaj = () => (typeof a.terminal === "string" && ROCAJ.test(a.terminal) ? a.terminal : null);
  // JSON: polja so locena (naslov s presledki ne more ponarediti stolpca ali vrstice); --limit drzi izpis pod mejo Kernela
  if (a.dejanje === "seznam") return { argv: [cli, "terminal", "list", "--json", "--limit", "50"], vsebina: null, mapa: null };
  if (a.dejanje === "preberi" || a.dejanje === "poslji") {
    const r = rocaj();
    if (!r) return { napaka: "Orca: manjka veljaven terminal (rocaj term_... iz dejanja seznam)." };
    if (a.dejanje === "preberi") return { argv: [cli, "terminal", "read", "--terminal", r], vsebina: null, mapa: null };
    const b = besedilo(a.besedilo, "besedilo", NAJVEC_BESEDILA_ORCE);
    if (typeof b !== "string") return b;
    // vedno --enter: brez njega gre besedilo v terminal dobesedno, z morebitnimi krmilnimi bajti
    return { argv: [cli, "terminal", "send", "--terminal", r, "--text", b, "--enter"], vsebina: b, mapa: null };
  }
  if (a.dejanje === "odpri") {
    const m = besedilo(a.mapa, "mapa", NAJVEC_BESEDILA_ORCE);
    if (typeof m !== "string") return m;
    if (!path.isAbsolute(m)) return { napaka: "Orca: mapa mora biti absolutna pot projekta, ki ga Orca pozna." };
    const n = besedilo(a.naslov ?? "Lina", "naslov", 80);
    if (typeof n !== "string") return n;
    const u = besedilo(a.ukaz, "ukaz", NAJVEC_BESEDILA_ORCE);
    if (typeof u !== "string") return u;
    return { argv: [cli, "terminal", "create", "--worktree", `path:${path.normalize(m)}`, "--title", n, "--command", u], vsebina: u, mapa: path.normalize(m) };
  }
  return { napaka: `Orca: dejanje mora biti eno od: ${DEJANJA_ORCE.join(", ")}.` };
}

// programi, ki samo zazenejo naslednji program: pravilo presodi tega
// rezervirane besede lupine ({ ! if then do ...) zacnejo ukaz enako kot ovoj (slepi pregled 4 N8)
const OVOJI = new Set(["sudo", "doas", "env", "nohup", "time", "exec", "command", "builtin", "nice", "setsid", "timeout", "busybox", "coproc",
  "{", "}", "!", "if", "then", "elif", "else", "while", "until", "do"]);

/**
 * Besedilo za terminal kot ukazi lupine: razrez po ; & | ( ) ` v sezname argumentov (brez ovojev in SPREMENLJIVKA=vrednost na zacetku); < > glej spodaj.
 * Nezaprt narekovaj (sporocilo agentu z apostrofom, komentar lupine): razrez se ponovi brez pomena narekovajev. To je druga mreza pred Lininim seznamom
 * prepovedanih ukazov, ne razclenjevalnik lupine: imena, sestavljenega med izvajanjem ($x, $(...)), ne vidi.
 */
export function kosiUkaza(b: string, brezNarekovajev = false): string[][] {
  const kosi: string[][] = [];
  let kos: string[] = [];
  let t = "";
  let ima = false;
  let nar: string | null = null;
  // zamenjava ukaza ($(...) ali `...`) se v dvojnih narekovajih izvede: od tam naprej razrez kot brez narekovajev
  let razsuto = brezNarekovajev;
  // preusmeritev (< >): cilj je svoj kos [cat|tee, cilj]; ukaz se presodi brez ciljev in z njimi (razsuto se ne ve, ali je bil > v narekovajih)
  let preus: string | null = null;
  let cilji = new Set<number>();
  const brezOvojev = (k: string[]) => {
    // ovoj tudi s potjo (/usr/bin/env), stevilski argument ovoja (timeout 9); slepi pregled 4 N3, N8
    while (k.length && (OVOJI.has(path.basename(k[0]!)) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(k[0]!) || (/^\d+(\.\d+)?[smhd]?$/.test(k[0]!) && k.length > 1))) k.shift();
    if (k.length) kosi.push(k);
  };
  const konecBesede = () => {
    if (ima) {
      if (preus) {
        kosi.push([preus, t]);
        cilji.add(kos.length);
        preus = null;
      }
      kos.push(t);
    }
    t = "";
    ima = false;
  };
  const konecKosa = () => {
    konecBesede();
    // »A=1 >/tmp/x prog«, »2>/dev/null prog«: brez ciljev; »X="$(true)>" prog« (> v narekovajih): z njimi. Ovoji odpadejo v obeh.
    if (cilji.size) brezOvojev(kos.filter((_, j) => !cilji.has(j)));
    // > v narekovajih po razsutju: beseda za ciljem je lahko program (slepi pregled 4 N1)
    for (const j of cilji) if (j + 1 < kos.length) brezOvojev(kos.slice(j));
    brezOvojev(kos);
    kos = [];
    preus = null;
    cilji = new Set();
  };
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (nar === '"' && (c === "`" || (c === "$" && b[i + 1] === "("))) {
      nar = null;
      razsuto = true;
      if (c === "$") t += c;
      else i--;
    } else if (nar) {
      if (c === nar) nar = null;
      else if (c === "\\" && nar === '"' && i + 1 < b.length) t += b[++i];
      else t += c;
    } else if (c === "$" && (b[i + 1] === '"' || b[i + 1] === "'")) {
      // $"..." je brez prevoda "..." (d$"d" je dd); $' in $" Kernel zavrne ze prej (CodeRabbit 4, 5)
    } else if ((c === '"' || c === "'") && razsuto) {
      // po razsutju narekovaj ne odpira in ne zapira; pri ponovitvi brez narekovajev ga izpustimo kot lupina ('dd' je dd, sicer obid seznama prepovedanih)
      if (brezNarekovajev) ima = true;
    } else if (c === "'" || c === '"') {
      nar = c;
      ima = true;
    } else if (c === "\\" && i + 1 < b.length) {
      t += b[++i];
      ima = true;
    } else if (/\s/.test(c)) konecBesede();
    else if (c === "<" || c === ">") {
      // preusmeritev je branje ali pisanje poti: pravilo jo presodi kot cat (<) ali tee (>), npr. < ~/.aws/credentials, > podatki Line;
      // >>, >|, >&pot, <> so ista preusmeritev
      // stevilka ali {ime} tik pred preusmeritvijo (2>, {x}>) je opisnik, ne beseda ukaza (slepi pregled 4 N2)
      if (ima && !preus && /^(\d+|\{[A-Za-z_][A-Za-z0-9_]*\})$/.test(t)) {
        t = "";
        ima = false;
      } else konecBesede();
      preus = c === "<" ? "cat" : "tee";
      if (i + 1 < b.length && "|&><".includes(b[i + 1]!)) i++;
    } else if (";&|()`".includes(c)) konecKosa();
    else {
      t += c;
      ima = true;
    }
  }
  if (nar) return kosiUkaza(b, true);
  konecKosa();
  return kosi;
}

// samo crke, stevke in nekaj locil; brez novih vrstic in krmilnih znakov, zaporedni presledki strnjeni (stolpci so loceni z dvema)
const cisto = (v: unknown, najvec: number) =>
  typeof v === "string" ? v.replace(/[^\p{L}\p{N} .,:;()@~_/=+-]|\p{Default_Ignorable_Code_Point}/gu, "").replace(/ {2,}/g, " ").trim().slice(0, najvec) : "";

/**
 * Izpis `terminal list --json` -> vrstice za Lino: rocaj, naslov (60), stanje, agent, mapa. Predogled (vsebina terminala) izpuscen:
 * Naslov in mapo doloca program v terminalu: vsako polje posebej omejeno, izid ni zaupen. null = ni berljiv.
 */
export function vrsticeSeznama(stdout: string): string[] | null {
  let d: { ok?: unknown; result?: { terminals?: unknown } } | null;
  try {
    d = JSON.parse(stdout);
  } catch {
    return null;
  }
  const t = d?.result?.terminals;
  if (d?.ok !== true || !Array.isArray(t)) return null;
  return (t as Array<Record<string, unknown> | null>)
    .filter((x) => typeof x?.handle === "string" && ROCAJ.test(x.handle))
    .map((x) => [x!.handle as string, cisto(x!.title, 60) || "-", x!.connected === true ? "povezan" : "ni povezan", cisto(x!.agentIdentity, 30) || "-", cisto(x!.worktreePath, 200) || "-"].join("  "));
}

/** ECC pregled 0.2.44: kljuc enojne potrditve vsebuje samo polja, ki jih argvOrce res porabi (JSON, da locilo ne trci). */
export function kljucEnojneOrce(a: Record<string, unknown>): string | null {
  // ECC 0.2.45 R8: kratko besedilo (do 15 znakov: »y«, »ja«, »continue«, »tak«, Enter, tudi kratek ukaz) je lahko odgovor na vprasanje,
  // ki ga terminal ravno kaze - vsakic ga vidi lastnik. Merilo je dolzina brez presledkov ter nevidnih in krmilnih znakov, ne seznam besed (pregled: bel seznam ne zajame vseh jezikov).
  if (a.dejanje === "poslji" && [...String(a.besedilo ?? "").replace(/[\s\p{Cc}\p{Cf}]/gu, "")].length <= 15) return JSON.stringify(["poslji-kratko", randomUUID()]);
  if (a.dejanje === "poslji") return JSON.stringify(["poslji", a.terminal ?? "", a.besedilo ?? ""]);
  if (a.dejanje === "odpri") return JSON.stringify(["odpri", a.mapa ?? "", a.ukaz ?? ""]);
  return null;
}
