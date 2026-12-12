import path from "node:path";

/**
 * Ali je `p` znotraj `koren`. Ime, ki se zacne z dvema piconama (npr. `..data`), je navadno ime pod korenom;
 * zunaj sta samo `..`, `../...` in absolutna relativna pot (drug pogon). `vkljuciKoren` doloca, ali sam koren steje kot znotraj.
 */
export function znotrajPoti(koren: string, p: string, vkljuciKoren: boolean): boolean {
  const rel = path.relative(koren, p);
  if (rel === "") return vkljuciKoren;
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
