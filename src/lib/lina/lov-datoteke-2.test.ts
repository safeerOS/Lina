/**
 * Lov 24. 12. 2026, podrocje datoteke: narekovaj kot znak za palec (24") sredi polja CSV. Excel, LibreOffice in Python tak narekovaj berejo
 * dobesedno; Linin bralnik z njim odpre polje v narekovajih in pogoltne naslednje vrstice, vsota pa je tiho napacna.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { izvleciBesedilo, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { vsotePriponk } from "./vsote-priponk.server.ts";

const MONITORJI = 'Artikel;Cena\nMonitor 24";199,00\nMonitor 27";499,00\nKabel;5,00\n';
const CEVI = 'Artikel;Cena\nCev 1/2";12,00\nKoleno;3,00\nVentil;20,00\nTesnilo;1,00\n';
const bajti = (s: string) => new TextEncoder().encode(s);

async function sestej(ime: string, vsebina: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "lov_"));
  const mapa = path.join(root, MAPA_PREJETIH_DATOTEK);
  await mkdir(mapa, { recursive: true });
  await writeFile(path.join(mapa, ime), vsebina);
  const orodje = orodjaLine(root).find((o) => o.definicija.ime === "izracunaj_tabelo")!;
  const r = (await orodje.izvedi({ pot: path.join(mapa, ime), racun: "sestej", stolpec: "Cena" }, { root } as never)) as { ok: boolean; rezultat?: string; napaka?: string };
  return r.ok ? r.rezultat! : `NAPAKA: ${r.napaka}`;
}

test("vsota stolpca Cena v ceniku monitorjev je 703,00 in ne 504,00", async () => {
  assert.match(await sestej("monitorji.csv", MONITORJI), /703,00/);
});

test("en sam znak za palec ne pogoltne ostalih vrstic: vsota je 36,00", async () => {
  assert.match(await sestej("cevi.csv", CEVI), /36,00/);
});

test("priponka v pogovoru: vsota, ki jo program poda modelu, steje vse tri vrstice", async () => {
  assert.match(await vsotePriponk([{ ime: "monitorji.csv", bajti: bajti(MONITORJI) }]), /703,00/);
});

test("prebrano besedilo ima vsak artikel v svoji vrstici, narekovaj ostane", async () => {
  const { besedilo } = await izvleciBesedilo("monitorji.csv", bajti(MONITORJI), MEJE_LASTNIKA);
  assert.equal(besedilo.trim(), 'Artikel | Cena\nMonitor 24" | 199,00\nMonitor 27" | 499,00\nKabel | 5,00');
});

test("prej pravilno branje ostane: polje v narekovajih z locilom, novo vrstico in podvojenim narekovajem, tudi s presledkom pred njim", async () => {
  const beri = async (s: string) => (await izvleciBesedilo("a.csv", bajti(s), MEJE_LASTNIKA)).besedilo.trim();
  assert.equal(await beri('Artikel;Cena\n"Monitor 24""";199,00\n"Miza; hrast";5,00\n'), 'Artikel | Cena\nMonitor 24" | 199,00\nMiza; hrast | 5,00');
  assert.match(await beri('Ime,Opis,Cena\nMiza, "hrast, oreh",5\nStol, "bor, jesen",7\n'), /Miza \| +hrast, oreh \| 5\nStol \| +bor, jesen \| 7/);
});
