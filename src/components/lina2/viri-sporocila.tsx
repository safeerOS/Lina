import { t2 } from "./besedila.ts";

export type VirSporocila = { id: string; naslov: string; ime?: string; izsek: string };

/**
 * Znacke preverjenih virov pod Lininim odgovorom (lastnik 25. 12. 2026): klik ali Enter pokaze izsek iz prebranega vira, da lahko
 * uporabnik trditev preveri sam. <details> da tipkovnico in fokus brez skripte in brez gibanja. Odgovor, ki je navajal vire, pa
 * nobeden ni preverjen, dobi opombo namesto znack.
 */
/** Povezava samo za vir iz registra naloge (oznaka Vn, naslov https); ime dokumenta nikoli ne postane povezava. */
const jeSpletni = (v: { id: string; naslov: string }) => /^V\d+$/.test(v.id) && v.naslov.startsWith("https://");

export function ViriSporocila({ viri, brezPreverjenihVirov }: { viri?: VirSporocila[]; brezPreverjenihVirov?: true }) {
  if (viri?.length) {
    return (
      <div className="lina-viri" role="group" aria-label={t2("pogViri")}>
        {viri.map((v) => (
          <details key={v.id} className="lina-vir">
            {/* spletni vir: oznaka iz besedila in ime strani; naslov iz registra (res prebran) je povezava, njen napis je naslov sam */}
            {jeSpletni(v) ? <summary>[{v.id}] {v.ime ?? v.naslov}</summary> : <summary>{v.naslov}{v.ime ? ` · ${v.ime}` : ""}</summary>}
            {v.izsek ? <p>{v.izsek}</p> : null}
            {jeSpletni(v) ? <a href={v.naslov} target="_blank" rel="noopener noreferrer nofollow">{v.naslov}</a> : null}
          </details>
        ))}
      </div>
    );
  }
  return brezPreverjenihVirov ? <p className="lina-brez-virov">{t2("pogBrezVirov")}</p> : null;
}
