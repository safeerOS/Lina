import { Fragment, type ReactNode } from "react";
import { razclemiMarkdown, type Blok, type Vrstica } from "./markdown-mini.ts";

function vrsticaZ(v: Vrstica[], brezPovezav: boolean): ReactNode {
  return v.map((x, k) =>
    x.t === "b" ? <strong key={k}>{x.v}</strong>
    : x.t === "i" ? <em key={k}>{x.v}</em>
    : x.t === "k" ? <code key={k} className="rounded bg-[var(--color-sheet)] px-1 py-0.5 text-[0.92em]">{x.v}</code>
    : x.t === "a" && !brezPovezav ? <a key={k} href={x.href} target="_blank" rel="noopener noreferrer nofollow" className="underline">{x.v}</a>
    : <Fragment key={k}>{x.v}</Fragment>,
  );
}

function blok(b: Blok, k: number, brezPovezav: boolean): ReactNode {
  const vrstica = (v: Vrstica[]) => vrsticaZ(v, brezPovezav);
  switch (b.t) {
    case "odstavek":
      return <p key={k} className="mb-[.75em] last:mb-0">{b.vrstice.map((v, i) => <Fragment key={i}>{i > 0 ? <br /> : null}{vrstica(v)}</Fragment>)}</p>;
    case "naslov":
      return <p key={k} className={`mb-[.5em] font-semibold ${b.stopnja === 1 ? "text-[1.2em]" : b.stopnja === 2 ? "text-[1.1em]" : ""}`}>{vrstica(b.vsebina)}</p>;
    case "seznam": {
      const Oznaka = b.urejen ? "ol" : "ul";
      return <Oznaka key={k} className={`mb-[.75em] pl-6 ${b.urejen ? "list-decimal" : "list-disc"}`}>{b.postavke.map((p, i) => <li key={i}>{vrstica(p)}</li>)}</Oznaka>;
    }
    case "koda":
      return (
        <div key={k} className="mb-[.75em]">
          <pre className="overflow-x-auto rounded-xl bg-[var(--color-sheet)] p-3 text-[0.88em] leading-relaxed"><code>{b.besedilo}</code></pre>
          <button type="button" className="mt-1 text-xs underline" onClick={() => void navigator.clipboard?.writeText(b.besedilo)}>Kopiraj</button>
        </div>
      );
    case "tabela":
      return (
        <div key={k} className="mb-[.75em] overflow-x-auto">
          <table className="text-[0.92em]">
            <thead><tr>{b.glava.map((c, i) => <th key={i} className="border-b border-[var(--color-rule)] px-2 py-1 text-left">{vrstica(c)}</th>)}</tr></thead>
            <tbody>{b.vrstice.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-2 py-1">{vrstica(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
  }
}

/**
 * Varen izris odgovora Line (C1): React vozlišča, brez surovega HTML-ja. brezPovezav: osnutek med pretakanjem še ni šel skozi
 * preverbo virov, zato povezava v njem ni klikljiva (ostane besedilo).
 */
export function MarkdownMini({ besedilo, brezPovezav = false }: { besedilo: string; brezPovezav?: boolean }) {
  return <>{razclemiMarkdown(besedilo).map((b, k) => blok(b, k, brezPovezav))}</>;
}
