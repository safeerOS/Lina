import type { Jezik } from "@/lib/lina/besedila.ts";
import { t2, type Beseda2 } from "./besedila.ts";

/** Naloga 81 (POROCILO-50): oznake orodij v kartici potrditve; orodje brez oznake ostane po imenu (vedno vidno, kaj se bo zgodilo). */
const OZNAKE: Readonly<Record<string, Beseda2>> = {
  naprava_zazeni_aplikacijo: "orodjeNapravaZazeniAplikacijo",
  naprava_poslji_besedilo: "orodjeNapravaPosljiBesedilo",
  naprava_poslji_datoteko: "orodjeNapravaPosljiDatoteko",
};

export function oznakaOrodja(ime: string, jezik?: Jezik): string {
  const k = Object.hasOwn(OZNAKE, ime) ? OZNAKE[ime] : undefined;
  return k ? t2(k, jezik) : ime;
}
