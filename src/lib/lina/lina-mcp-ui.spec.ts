/** Stikalo Lina MCP: izris v pravem Reactu in klici gumbov (sl in en). Streznisko preverbo lastnika preizkusa lina-mcp.test.ts. */
import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { LinaMcpPogled } from "../../components/lina2/lina-mcp-stikalo.tsx";

type Lastnosti = Parameters<typeof LinaMcpPogled>[0];
const IZKLOPLJENO: Lastnosti["st"] = { naVoljo: true, vklopljen: false, koda: null, nastavitve: null };
const VKLOPLJENO: Lastnosti["st"] = { naVoljo: true, vklopljen: true, koda: null, nastavitve: { claude: "VNOS-CLAUDE", codex: "VNOS-CODEX", cursor: "VNOS-CURSOR" } };
const lastnosti = (x: Partial<Lastnosti> = {}): Lastnosti => ({ id: "mcp", st: IZKLOPLJENO, zaposlen: false, sporocilo: "", napaka: "", onUkaz: vi.fn(), onKopiraj: vi.fn(), ...x });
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

  it("vklopljeno: trije vnosi, vsak svoj gumb z imenom programa", () => {
    const onKopiraj = vi.fn();
    const h = html({ st: VKLOPLJENO });
    for (const v of ["VNOS-CLAUDE", "VNOS-CODEX", "VNOS-CURSOR"]) expect(h).toContain(`>${v}</pre>`);
    const gumbi = elementi(LinaMcpPogled(lastnosti({ st: VKLOPLJENO, onKopiraj })), "button");
    expect(gumbi.map((g) => g.props.children)).toEqual(["Kopiraj za Claude Code", "Kopiraj za Codex", "Kopiraj za Cursor", sl2.mcpNovZeton]);
    for (const g of gumbi.slice(0, 3)) g.props.onClick();
    expect(onKopiraj.mock.calls).toEqual([["VNOS-CLAUDE", "Claude Code"], ["VNOS-CODEX", "Codex"], ["VNOS-CURSOR", "Cursor"]]);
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
    expect(html({ sporocilo: "KOPIRANO" })).toMatch(/role="status"[^>]*>KOPIRANO</);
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
