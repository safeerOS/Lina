/**
 * Pogled »Grafi«: sveče lastnikovih pozicij (TradingView Lightweight Charts + vtičnik namiga iz OpenCharts, MIT; glej
 * opencharts/NOTICE). Samo branje: brez naročil, hitrega nakupa, pozicij pri posredniku in denarnice. Knjižnica grafov se naloži
 * šele v brskalniku (dinamičen uvoz v useEffect, brez SSR). Logotip TradingView (attributionLogo, privzeto vklopljen) ostane.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { grafiSimboliFn, grafiSveceFn } from "@/lib/lina/functions.ts";
import { t2 } from "../lina2/besedila.ts";
import { ustvariAdapterGrafov, type Simbol } from "./adapter.ts";

function css(ime: string, rezerva: string): string {
  const v = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(ime).trim();
  return v || rezerva;
}

export function GrafiPanel() {
  const [simboli, setSimboli] = useState<Simbol[] | null>(null);
  const [izbran, setIzbran] = useState<string | null>(null);
  const [okvir, setOkvir] = useState<string>("");
  const [napaka, setNapaka] = useState(false);
  // stevilcna alternativa platnu za bralnik zaslona (Grok D I7)
  const [povzetek, setPovzetek] = useState("");
  const plosca = useRef<HTMLDivElement>(null);

  const adapter = useMemo(
    () =>
      ustvariAdapterGrafov({
        naloziSimbole: () => grafiSimboliFn(),
        naloziSvece: async (id) => {
          const i = id.indexOf(":");
          const z = await grafiSveceFn({ data: { vrsta: id.slice(0, i), simbol: id.slice(i + 1) } });
          setOkvir(z.okvir);
          return z;
        },
      }),
    [],
  );

  useEffect(() => {
    let ziv = true;
    adapter.marketData
      .getSymbols()
      .then((s) => {
        if (!ziv) return;
        setSimboli(s);
        setIzbran((x) => x ?? s[0]?.id ?? null);
      })
      .catch(() => ziv && setNapaka(true));
    return () => {
      ziv = false;
    };
  }, [adapter]);

  useEffect(() => {
    const el = plosca.current;
    if (!el || !izbran) return;
    let ziv = true;
    let pocisti = () => {};
    setNapaka(false);
    setPovzetek("");
    void (async () => {
      const [lc, { TooltipPrimitive }, ind] = await Promise.all([
        import("lightweight-charts"),
        import("./opencharts/lib/chart-plugins/tooltip/tooltip.ts"),
        import("./opencharts/lib/indicators.ts"),
      ]);
      if (!ziv) return;
      const crnilo = css("--color-ink", "#222");
      const graf = lc.createChart(el, {
        autoSize: true,
        layout: { background: { color: "transparent" }, textColor: crnilo },
        grid: { vertLines: { visible: false }, horzLines: { color: css("--color-rule", "#ddd") } },
      });
      const sveceS = graf.addCandlestickSeries({ upColor: css("--color-moss", "#2e7d32"), downColor: css("--color-signal", "#c62828"), borderVisible: false, wickUpColor: css("--color-moss", "#2e7d32"), wickDownColor: css("--color-signal", "#c62828") });
      const smaS = graf.addLineSeries({ color: css("--color-brass", "#a07800"), lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      const emaS = graf.addLineSeries({ color: crnilo, lineWidth: 1, lineStyle: lc.LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
      sveceS.attachPrimitive(new TooltipPrimitive({ lineColor: css("--color-rule", "rgba(0,0,0,0.2)") }));
      const odjava = adapter.marketData.subscribe((d) => {
        if (d.symbol === izbran) sveceS.update({ time: Math.floor(d.timestamp / 1000) as never, open: d.open, high: d.high, low: d.low, close: d.close });
      });
      adapter.marketData.setSymbolInterest([izbran]);
      pocisti = () => {
        odjava();
        graf.remove();
      };
      try {
        const sv = await adapter.marketData.getCandles({ symbol: izbran, timeframe: "1d" });
        if (!ziv) return;
        const cas = (x: number) => x as never;
        sveceS.setData(sv.map((s) => ({ time: cas(s.time), open: s.open, high: s.high, low: s.low, close: s.close })));
        smaS.setData(ind.sma(sv, 20).map((p) => ({ time: cas(p.time), value: p.value })));
        emaS.setData(ind.ema(sv, 50).map((p) => ({ time: cas(p.time), value: p.value })));
        graf.timeScale().fitContent();
        if (sv.length > 0) {
          const st = (x: number) => x.toLocaleString();
          const vrednosti: Record<string, string> = { n: String(sv.length), zadnja: st(sv[sv.length - 1].close), min: st(Math.min(...sv.map((s) => s.low))), max: st(Math.max(...sv.map((s) => s.high))) };
          setPovzetek(t2("grafPovzetek").replace(/\{(n|zadnja|min|max)\}/g, (_, k: string) => vrednosti[k]));
        }
      } catch {
        if (ziv) setNapaka(true);
      }
    })();
    return () => {
      ziv = false;
      pocisti();
    };
  }, [adapter, izbran]);

  return (
    <section className="opencharts" aria-labelledby="grafi-naslov">
      <h2 id="grafi-naslov">{t2("grafNaslov")}</h2>
      <p className="opencharts-namig">{t2("grafNamig")}</p>
      {simboli === null && !napaka ? <p>{t2("grafNalaganje")}</p> : null}
      {simboli?.length === 0 ? <p>{t2("grafPrazno")}</p> : null}
      {simboli && simboli.length > 0 ? (
        <div className="opencharts-postavitev">
          <ul className="opencharts-seznam" aria-label={t2("grafSeznam")}>
            {simboli.map((s) => (
              <li key={s.id}>
                <button type="button" className="opencharts-simbol" aria-pressed={s.id === izbran} onClick={() => setIzbran(s.id)}>
                  {s.ime}
                </button>
              </li>
            ))}
          </ul>
          <div className="opencharts-graf">
            {okvir ? <p className="opencharts-okvir">{okvir === "4h" ? t2("grafOkvir4h") : t2("grafOkvir1d")}</p> : null}
            <div ref={plosca} className="opencharts-platno" role="img" aria-label={povzetek ? `${t2("grafPlatno")}: ${povzetek}` : t2("grafPlatno")} />
          </div>
        </div>
      ) : null}
      {napaka ? <p role="alert">{t2("grafNapaka")}</p> : null}
    </section>
  );
}

export default GrafiPanel;
