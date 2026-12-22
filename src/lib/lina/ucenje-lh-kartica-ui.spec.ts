/** Pregled 0.2.64 (nadgradnja 2): kartica ucenja brez dodatka pove, kaj je ostalo shranjeno, in omogoci izbris (izris v pravem Reactu). */
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { sl2 } from "../../components/lina2/besedila.ts";
import { UcenjeBrezDodatka } from "../../components/lina2/ucenje-lh-kartica.tsx";

type Lastnosti = Parameters<typeof UcenjeBrezDodatka>[0];
const POT = "/home/x/.config/Lina/ucenje-lh.json";
const lastnosti = (x: Partial<Lastnosti> = {}): Lastnosti => ({ s: { shranjeno: { enot: 3, pot: POT } }, potrdi: false, sporocilo: "", onPotrdi: vi.fn(), onIzbrisi: vi.fn(), ...x });
const html = (x: Partial<Lastnosti> = {}) => renderToStaticMarkup(createElement(UcenjeBrezDodatka, lastnosti(x)));
/** Gumbi izrisanega drevesa (otroska komponenta izbrisa se poklice kot funkcija). */
function gumbi(n: ReactNode): Array<ReactElement<Record<string, any>>> {
  if (Array.isArray(n)) return n.flatMap(gumbi);
  if (!isValidElement<Record<string, any>>(n)) return [];
  if (typeof n.type === "function") return gumbi((n.type as (p: unknown) => ReactNode)(n.props));
  return [...(n.type === "button" ? [n] : []), ...gumbi(n.props.children as ReactNode)];
}

describe("kartica učenja brez dodatka", () => {
  it("vsi trije vzroki: število enot, datoteka in gumb za izbris; ime paketa samo, kjer ga je mogoče namestiti", () => {
    for (const [vzrok, besedilo] of [[undefined, sl2.lhNiDodatka], ["nevarna-mapa", sl2.lhNevarno], ["ni-podprto", sl2.lhNiPodprto]] as const) {
      const h = html({ s: { shranjeno: { enot: 3, pot: POT }, ...(vzrok ? { vzrok } : {}) } });
      expect(h).toContain(besedilo);
      expect(h).toContain("učnih enot: 3");
      expect(h).toContain(POT);
      expect(h).toContain(sl2.lhIzbrisiVse);
    }
    expect(sl2.lhNiDodatka).toContain("lina-ucenje-lh");
  });
  it("izbris šele po vprašanju, ki imenuje datoteko; preklic ne izbriše", () => {
    const onPotrdi = vi.fn();
    const onIzbrisi = vi.fn();
    const [prvi] = gumbi(UcenjeBrezDodatka(lastnosti({ onPotrdi, onIzbrisi })));
    prvi!.props.onClick();
    expect(onPotrdi).toHaveBeenCalledWith(true);
    expect(onIzbrisi).not.toHaveBeenCalled();
    expect(html({ potrdi: true })).toContain(sl2.lhPotrdiBrez);
    const [da, ne] = gumbi(UcenjeBrezDodatka(lastnosti({ potrdi: true, onPotrdi, onIzbrisi })));
    ne!.props.onClick();
    expect(onPotrdi).toHaveBeenLastCalledWith(false);
    expect(onIzbrisi).not.toHaveBeenCalled();
    da!.props.onClick();
    expect(onIzbrisi).toHaveBeenCalledTimes(1);
  });
  it("rezervne kopije: število in mapa sta vidna tudi, ko glavne datoteke ni več", () => {
    const h = html({ s: { ostankov: 2, mapa: "/home/x/.config/Lina" } });
    expect(h).toContain(`${sl2.lhOstankov}: 2 (/home/x/.config/Lina)`);
    expect(h).not.toContain("<button");
    expect(html()).not.toContain(sl2.lhOstankov);
  });
  it("brez shranjenih podatkov ni števila in gumba; izid izbrisa ostane viden", () => {
    const h = html({ s: {}, sporocilo: sl2.lhIzbrisano });
    expect(h).not.toContain("<button");
    expect(h).not.toContain("učnih enot");
    expect(h).toContain(`role="status"`);
    expect(h).toContain(sl2.lhIzbrisano);
  });
});
