import { t2 } from "./besedila.ts";
import { Ikona } from "./domov.tsx";
import { OPIS_STANJA, type StanjeDela } from "./stanje-dela.ts";

/** Edini izris stanja (stanje-dela.ts): ikona, beseda in barva; `podrobno` je dodatek (npr. »Poslušam«), ne drugo stanje. */
export function ZnackaStanja({ stanje, podrobno }: { stanje: StanjeDela; podrobno?: string }) {
  const o = OPIS_STANJA[stanje];
  return (
    <span className="lina-znacka-stanja" data-stanje={stanje} style={{ color: o.barva }}>
      <Ikona ime={o.ikona} />
      <span>{t2(o.beseda)}</span>
      {podrobno ? <span className="lina-znacka-stanja-podrobno">· {podrobno}</span> : null}
    </span>
  );
}
