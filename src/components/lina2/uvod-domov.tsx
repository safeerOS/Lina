import { JezikPreklop } from "@/components/jezik-preklop.tsx";
import { t2 } from "./besedila.ts";

/**
 * UI-6: trije koraki do prvega klica v prazni kartici »Zadnji klici«. Brez carovnika in brez shranjene zastavice: koncanost je izracunana
 * iz stanja (telefon ali linija, mozgani). `telefon` null = se ne vemo (brez gumba, dokler stanje ni prebrano).
 */
export function UvodDomov({ telefon, mozgani, onTelefon, onMozgani }: { telefon: boolean | null; mozgani: boolean; onTelefon: () => void; onMozgani: () => void }) {
  const stanje = (koncan: boolean | null, gumb: string, onKlik: () => void) =>
    koncan ? <span className="lina-uvod-koncan">✓ {t2("uvodKoncano")}</span>
      : koncan === null ? <span><span aria-hidden="true">…</span><span className="sr-only">{t2("domCipNeznano")}</span></span>
      : <button type="button" className="lina-gumb-glavni" onClick={onKlik}>{gumb}</button>;
  return (
    <>
      <p className="lina-karta-prazno">{t2("uvodNaslov")}</p>
      <ol className="lina-uvod">
        <li><JezikPreklop /></li>
        <li><span>{t2("uvodTelefon")}</span>{stanje(telefon, t2("navTelefon"), onTelefon)}</li>
        <li><span>{t2("uvodMozgani")}</span>{stanje(mozgani, t2("uvodIzberiMozgane"), onMozgani)}</li>
      </ol>
    </>
  );
}
