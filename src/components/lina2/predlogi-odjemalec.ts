import { nastaviPredlogeFn, zabeleziObiskFn } from "@/lib/lina/functions.ts";
import { ustvariVerigoObiskov } from "@/lib/lina/predlogi.ts";

/**
 * NALOGA-67: odjemalec osebnih predlogov. Obiski zaslonov, izklop in »Pozabi« (spomin.ts) gredo po vrsti v eni verigi, zato obisk na
 * poti ne pristane za brisanjem. Napaka (odjava, brez streznika) nikoli ne zrusi vmesnika.
 */
export const verigaPredlogov = ustvariVerigoObiskov((stran) => zabeleziObiskFn({ data: { stran } }));

export const zabeleziObiskZaslona = verigaPredlogov.obisk;

export function nastaviPredloge(vklop: boolean) {
  return verigaPredlogov.vVerigi(() => nastaviPredlogeFn({ data: { vklop } }));
}
