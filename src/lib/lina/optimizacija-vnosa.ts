/**
 * Optimizacija vnesenih podatkov uporabnika pred pošiljanjem modelu (namizna Lina):
 * - odstrani nevidne nadzorne in zero-width znake (ohrani nove vrstice in tabulatorje),
 * - stisne odvečne prazne vrstice in podvojene zaporedne vrstice pri prilepljenih dnevnikih/zapiskih,
 * - ohrani bloke kode (```...```) nedotaknjene,
 * - pri zelo dolgih vnosih ohrani začetek in konec (ključne napake, poti, številke) namesto slepega rezanja konca.
 */

const NEVIDNI_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g;

export type RezultatOptimizacijeVnosa = {
  besedilo: string;
  izvirnihZnakov: number;
  skrajsano: boolean;
};

export function optimizirajVnos(vnos: string, najvecZnakov = 12_000): RezultatOptimizacijeVnosa {
  const izvirnihZnakov = vnos.length;
  if (!vnos.trim()) return { besedilo: "", izvirnihZnakov, skrajsano: false };

  const brezNevidnih = vnos.replace(/\r\n?/g, "\n").replace(NEVIDNI_RE, "");
  const vrstice = brezNevidnih.split("\n");
  const ven: string[] = [];
  let vKodi = false;
  let prejsnja: string | null = null;
  let ponovitev = 0;

  for (const v of vrstice) {
    if (v.trimStart().startsWith("```")) {
      vKodi = !vKodi;
      prejsnja = null;
      ponovitev = 0;
      ven.push(v.trimEnd());
      continue;
    }
    if (vKodi) {
      ven.push(v);
      continue;
    }
    const cista = v.trimEnd();
    if (cista.length > 0 && cista === prejsnja) {
      ponovitev++;
      if (ponovitev === 1) ven.push("[... ponovljena vrstica izpuščena ...]");
      continue;
    }
    prejsnja = cista;
    ponovitev = 0;
    ven.push(cista);
  }

  const zdruzeno = ven.join("\n").trim().replace(/\n{3,}/g, "\n\n");
  if (najvecZnakov <= 0 || zdruzeno.length <= najvecZnakov) {
    return { besedilo: zdruzeno, izvirnihZnakov, skrajsano: zdruzeno.length < izvirnihZnakov };
  }

  const glava = Math.floor((najvecZnakov * 65) / 100);
  const rep = Math.max(200, najvecZnakov - glava - 60);
  const besedilo =
    `${zdruzeno.slice(0, glava).trimEnd()}\n\n[... srednji del (${zdruzeno.length - glava - rep} znakov) optimizirano izpuščen ...]\n\n${zdruzeno.slice(-rep).trimStart()}`;
  return { besedilo, izvirnihZnakov, skrajsano: true };
}
