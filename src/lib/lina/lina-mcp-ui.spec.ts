/** Stikalo Lina MCP: izris v pravem Reactu in klici gumbov (sl in en). Streznisko preverbo lastnika preizkusa lina-mcp.test.ts. */
import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { LinaMcpPogled, PRIVZETI_KLJUC } from "../../components/lina2/lina-mcp-stikalo.tsx";

type Lastnosti = Parameters<typeof LinaMcpPogled>[0];
const IZKLOPLJENO: Lastnosti["st"] = { naVoljo: true, vklopljen: false, koda: null, nastavitve: null };
const VKLOPLJENO: Lastnosti["st"] = { naVoljo: true, vklopljen: true, koda: null, nastavitve: { claude: "VNOS-CLAUDE", codex: "VNOS-CODEX", cursor: "VNOS-CURSOR" }, nastavitveBranja: { claude: "BRANJE-CLAUDE", codex: "BRANJE-CODEX", cursor: "BRANJE-CURSOR" } };
/** Stara datoteka, bralni kljuc se ni izdan. */
const SAMO_DEJANJA: Lastnosti["st"] = { naVoljo: true, vklopljen: true, koda: null, nastavitve: VKLOPLJENO.nastavitve };
const lastnosti = (x: Partial<Lastnosti> = {}): Lastnosti => ({ id: "mcp", st: IZKLOPLJENO, zaposlen: false, sporocilo: { besedilo: "" }, napaka: "", kljuc: "branje", onKljuc: vi.fn(), onUkaz: vi.fn(), onKopiraj: vi.fn(), ...x });
const html = (x: Partial<Lastnosti> = {}) => renderToStaticMarkup(createElement(LinaMcpPogled, lastnosti(x)));

function elementi(n: ReactNode, vrsta: string): Array<ReactElement<Record<string, any>>> {
  if (Array.isArray(n)) return n.flatMap((x) => elementi(x, vrsta));
  if (!isValidElement<Record<string, any>>(n)) return [];
  return [...(n.type === vrsta ? [n] : []), ...elementi(n.props.children as ReactNode, vrsta)];
}
afterEach(() => vi.unstubAllGlobals());

describe("stikalo Lina MCP", () => {
  it("izklopljeno: oznaka, opis (kaj dovoli in da potrdi lastnik), 44 px, brez vnosa", () => {
    const h = html();
    expect(h).toMatch(/<label class="izbira[^"]*"><input type="checkbox" aria-describedby="mcp"\/>/);
    expect(h).toContain(sl2.mcpNaslov);
    expect(h).toContain(`<p id="mcp" class="mt-1 text-xs text-[var(--color-moss)]">${sl2.mcpOpis}</p>`);
    expect(sl2.mcpOpis).toContain("samo, ko v Lini odgovorite »da, pomočnik«");
    expect(en2.mcpOpis).toContain("only after you reply »da, pomočnik« in Lina");
    for (const o of [sl2.mcpOpis, en2.mcpOpis]) expect(o.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    expect(h).not.toContain("<button");
    expect(h).not.toContain('role="alert"');
  });

  it("stikalo poslje vklop in izklop; zaposleno ali ni na voljo = onemogoceno", () => {
    const onUkaz = vi.fn();
    const [polje] = elementi(LinaMcpPogled(lastnosti({ onUkaz })), "input");
    polje!.props.onChange({ target: { checked: true } });
    polje!.props.onChange({ target: { checked: false } });
    expect(onUkaz.mock.calls).toEqual([[{ vklop: true }], [{ vklop: false }]]);
    expect(html({ st: VKLOPLJENO, zaposlen: true }).match(/<(?:input|button)[^>]* aria-disabled="true"/g)).toHaveLength(2);
    expect(html({ st: VKLOPLJENO, zaposlen: true })).not.toMatch(/ disabled=""/);
    expect(html({ st: { ...IZKLOPLJENO, naVoljo: false, koda: "skripta" } })).toMatch(/<input[^>]* disabled=""/);
    expect(html({ st: { ...VKLOPLJENO, naVoljo: false, koda: "skripta", nastavitve: null } })).not.toMatch(/<input[^>]* disabled=""/);
    expect(html({ st: VKLOPLJENO })).toMatch(/<input[^>]*checked/);
  });

  it("vklopljeno: trije vnosi izbranega kljuca, vsak svoj gumb z imenom programa; privzeto bralni kljuc, vnosi za dejanja sele po izrecni izbiri", () => {
    for (const [kljuc, predpona, drugi] of [["branje", "BRANJE", "VNOS"], ["dejanja", "VNOS", "BRANJE"]] as const) {
      const onKopiraj = vi.fn();
      const h = html({ st: VKLOPLJENO, kljuc });
      for (const v of ["CLAUDE", "CODEX", "CURSOR"]) {
        expect(h, kljuc).toContain(`>${predpona}-${v}</pre>`);
        expect(h, kljuc).not.toContain(`${drugi}-${v}`);
      }
      const gumbi = elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO, kljuc, onKopiraj })), "button");
      expect(gumbi.map((g) => g.props.children)).toEqual(["Kopiraj za Claude Code", "Kopiraj za Codex", "Kopiraj za Cursor", sl2.mcpNovZeton]);
      for (const g of gumbi.slice(0, 3)) g.props.onClick();
      expect(onKopiraj.mock.calls).toEqual([[`${predpona}-CLAUDE`, "Claude Code", kljuc], [`${predpona}-CODEX`, "Codex", kljuc], [`${predpona}-CURSOR`, "Cursor", kljuc]]);
    }
    expect(PRIVZETI_KLJUC).toBe("branje");
  });

  // Pregled 20. 12. 2026 (najdba 6): oznaka vnosa in sporocilo o kopiranju povesta, za kateri kljuc gre; po zamenjavi kljuca starega sporocila ni.
  it("vnos in sporocilo o kopiranju imenujeta kljuc; sporocilo za drug kljuc se po zamenjavi kljuca ne pokaze", () => {
    for (const [kljuc, ime] of [["branje", sl2.mcpKljucBranje], ["dejanja", sl2.mcpKljucDejanja]] as const) {
      const h = html({ st: VKLOPLJENO, kljuc });
      // oznaka <pre> (aria-labelledby) pove program IN kljuc
      expect(h, kljuc).toContain(`<p id="mcp-claude" class="text-xs font-semibold">Claude Code, ${ime} <code>.mcp.json</code></p><pre tabindex="0" role="group" aria-labelledby="mcp-claude"`);
    }
    const status = (x: Partial<Lastnosti>) => /<p role="status"[^>]*>(.*?)<\/p>/.exec(html({ st: VKLOPLJENO, ...x }))![1];
    const kopirano = { besedilo: "KOPIRANO BRALNI", kljuc: "branje" } as const;
    expect(status({ kljuc: "branje", sporocilo: kopirano })).toBe("KOPIRANO BRALNI");
    expect(status({ kljuc: "dejanja", sporocilo: kopirano })).toBe("");
    // sporocilo brez kljuca (nov zeton) velja za oba
    expect(status({ kljuc: "dejanja", sporocilo: { besedilo: "NOV ZETON" } })).toBe("NOV ZETON");
    // brez bralnega kljuca je izbran kljuc za dejanja, tudi ce stanje izbire pravi »branje«
    expect(/<p role="status"[^>]*>(.*?)<\/p>/.exec(html({ st: SAMO_DEJANJA, kljuc: "branje", sporocilo: { besedilo: "K", kljuc: "dejanja" } }))![1]).toBe("K");
    const onKopiraj = vi.fn();
    elementi(LinaMcpPogled(lastnosti({ st: SAMO_DEJANJA, kljuc: "branje", onKopiraj })), "button")[0]!.props.onClick();
    expect(onKopiraj.mock.calls).toEqual([["VNOS-CLAUDE", "Claude Code", "dejanja"]]);
    for (const b of [sl2, en2]) {
      expect(b.mcpKopirano).toContain("{program}");
      expect(b.mcpKopirano).toContain("{kljuc}");
    }
    expect(sl2.mcpKopirano).not.toBe(en2.mcpKopirano);
  });

  it("za VSAK izdan kljuc pise, kaj sme: bralni samo stanje in cakanje, kljuc za dejanja z vaso potrditvijo; ena poved o meji; kljuca za urejanje ni", () => {
    for (const kljuc of ["branje", "dejanja"] as const) {
      const h = html({ st: VKLOPLJENO, kljuc });
      expect(h).toContain(sl2.mcpKljucBranjeOpis);
      expect(h).toContain(sl2.mcpKljucDejanjaOpis);
      expect(h).toContain(sl2.mcpKljucMeja);
    }
    expect(sl2.mcpKljucBranjeOpis).toBe("Samo stanje naloge in čakanje na konec naloge; ne vidi zaslona, ne klika, ne piše in ne odpira naslovov.");
    expect(en2.mcpKljucBranjeOpis).toMatch(/^Only task status and waiting for a task to finish; it cannot see the screen, click, type or open addresses\.$/);
    expect(sl2.mcpKljucDejanjaOpis).toMatch(/čakajo vašo potrditev v Lini\.$/);
    expect(en2.mcpKljucDejanjaOpis).toMatch(/wait for your confirmation in Lina\.$/);
    expect(sl2.mcpKljucMeja).toBe("Program MCP teče pod vašim računom in ključ prebere iz Linine mape, zato bralni ključ omejuje priklopljenega agenta, ne programa, ki teče kot vi.");
    expect(en2.mcpKljucMeja).toMatch(/runs under your account and reads the key from Lina's folder, so the read key limits a connected agent, not a program running as you\.$/);
    for (const b of [sl2, en2]) {
      const mcp = Object.entries(b).filter(([k]) => k.startsWith("mcp")).map(([, v]) => v).join("\n");
      expect(b.mcpKljucMeja.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
      expect(mcp).not.toMatch(/urejanj|edit key|tretji ključ|third key|od zunaj vklop|enable.*from outside/i);
      for (const k of ["mcpKljuci", "mcpKljucBranje", "mcpKljucBranjeOpis", "mcpKljucDejanja", "mcpKljucDejanjaOpis", "mcpKljucMeja"] as const) expect(b[k]).toBeTruthy();
    }
    for (const k of ["mcpKljuci", "mcpKljucBranje", "mcpKljucBranjeOpis", "mcpKljucDejanja", "mcpKljucDejanjaOpis", "mcpKljucMeja", "mcpNovZetonOpis"] as const) {
      expect(sl2[k]).not.toBe(en2[k]);
      expect(sl2[k]).not.toMatch(/(?<![\p{L}])(tvoj\p{L}*|tebe|tebi|ti)(?![\p{L}])/iu);
    }
    // nov zeton zamenja OBA kljuca: lastnik to izve pred potrditvijo
    expect(sl2.mcpNovZetonOpis).toMatch(/oba ključa/);
    expect(sl2.mcpNovZetonVprasanje).toMatch(/oba ključa/i);
    expect(en2.mcpNovZetonVprasanje).toMatch(/both keys/i);
  });

  it("izbira kljuca: skupina dveh radijskih gumbov z oznako, bralni je prvi; tipkovnica (izvorni radio), opis vezan na gumb", () => {
    const h = html({ st: VKLOPLJENO });
    expect(h).toMatch(new RegExp(`<fieldset[^>]*><legend[^>]*>${sl2.mcpKljuci}</legend>`));
    const radii = elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO })), "input").filter((i) => i.props.type === "radio");
    expect(radii.map((r) => [r.props.value, r.props.checked, r.props.name])).toEqual([["branje", true, "mcp-kljuc"], ["dejanja", false, "mcp-kljuc"]]);
    expect(h.indexOf(sl2.mcpKljucBranje)).toBeLessThan(h.indexOf(sl2.mcpKljucDejanja));
    expect(h).toMatch(new RegExp(`<label class="izbira[^"]*"><input type="radio"[^>]*aria-describedby="mcp-kljuc-branje"[^>]*/>${sl2.mcpKljucBranje}</label><p id="mcp-kljuc-branje"`));
    expect(h).toMatch(new RegExp(`<label class="izbira[^"]*"><input type="radio"[^>]*aria-describedby="mcp-kljuc-dejanja"[^>]*/>${sl2.mcpKljucDejanja}</label><p id="mcp-kljuc-dejanja"`));
    const onKljuc = vi.fn();
    const [b, d] = elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO, onKljuc })), "input").filter((i) => i.props.type === "radio");
    d!.props.onChange();
    b!.props.onChange();
    expect(onKljuc.mock.calls).toEqual([["dejanja"], ["branje"]]);
    expect(elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO, kljuc: "dejanja" })), "input").filter((i) => i.props.type === "radio").map((r) => r.props.checked)).toEqual([false, true]);
    expect(html({ st: VKLOPLJENO, kljuc: "dejanja" }).match(/<input type="radio"[^>]*>/g)!.map((r) => r.includes('checked=""'))).toEqual([false, true]);
    // vnosi povedo, za kateri kljuc so
    expect(h).toContain(sl2.mcpNastavitve);
    expect(radii.every((r) => !("disabled" in r.props) && r.props.tabIndex === undefined)).toBe(true);
  });

  it("bralni kljuc se ni izdan (stara datoteka): samo kljuc za dejanja z opisom in vnosi, brez izbire; izklopljeno: nic o kljucih", () => {
    for (const kljuc of ["branje", "dejanja"] as const) {
      const h = html({ st: SAMO_DEJANJA, kljuc });
      expect(h).toContain(">VNOS-CLAUDE</pre>");
      expect(h).toContain(sl2.mcpKljucDejanjaOpis);
      expect(h).not.toContain(sl2.mcpKljucBranjeOpis);
      expect(h).not.toContain('type="radio"');
    }
    const izklopljeno = html();
    for (const b of [sl2.mcpKljuci, sl2.mcpKljucBranjeOpis, sl2.mcpKljucDejanjaOpis, sl2.mcpKljucMeja]) expect(izklopljeno).not.toContain(b);
  });

  it("nov zeton najprej vprasa; brez potrditve se ne zgodi nic", () => {
    const onUkaz = vi.fn();
    const confirm = vi.fn((_: string) => false);
    vi.stubGlobal("window", { confirm });
    const nov = elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO, onUkaz })), "button").at(-1)!;
    nov.props.onClick();
    expect(confirm).toHaveBeenCalledWith(sl2.mcpNovZetonVprasanje);
    expect(onUkaz).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    nov.props.onClick();
    expect(onUkaz.mock.calls).toEqual([[{ vklop: true, novZeton: true }]]);
  });

  it("napaka je vidna z razlogom", () => {
    for (const [koda, b] of [["pot", sl2.mcpNapakaPot], ["vticnica", sl2.mcpNapakaVticnica], ["geslo", sl2.mcpNapakaGeslo]] as const) expect(html({ st: { ...IZKLOPLJENO, koda } })).toContain(`role="alert" class="mt-1 text-xs text-[var(--color-signal)]">${b}`);
    for (const [koda, b] of [["windows", sl2.mcpNapakaWindows], ["skripta", sl2.mcpNapakaSkripta]] as const) expect(html({ st: { ...IZKLOPLJENO, naVoljo: false, koda } })).toContain(b);
    expect(html({ napaka: "NAPAKA" })).toMatch(/role="alert"[^>]*>NAPAKA</);
    expect(html({ sporocilo: { besedilo: "KOPIRANO" } })).toMatch(/role="status"[^>]*>KOPIRANO</);
  });

  it("stikalo je na kartici agentov; strezniski funkciji dobita sejo lastnika", () => {
    const beri = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
    const kartica = beri("../../components/lina2/racunalnik.tsx").split("export function AgentiKartica")[1]!.split("\nexport function ")[0]!;
    expect(kartica).toContain("<LinaMcpStikalo />");
    const f = beri("./functions.ts");
    expect(f).toContain("stanjeLinaMcpLastnik(await sessionToken())");
    expect(f).toContain("nastaviLinaMcpLastnik(data?.vklop, await sessionToken(), undefined, {}, data?.novZeton)");
  });
});
