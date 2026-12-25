import { t2 } from "./besedila.ts";

export type VirSporocila = { id: string; naslov: string; ime?: string; izsek: string };

/**
 * Znacke preverjenih virov pod Lininim odgovorom (lastnik 25. 12. 2026): klik ali Enter pokaze izsek iz prebranega vira, da lahko
 * uporabnik trditev preveri sam. <details> da tipkovnico in fokus brez skripte in brez gibanja. Odgovor, ki je navajal vire, pa
 * nobeden ni preverjen, dobi opombo namesto znack.
 */
export function ViriSporocila({ viri, brezPreverjenihVirov }: { viri?: VirSporocila[]; brezPreverjenihVirov?: true }) {
  if (viri?.length) {
    return (
      <div className="lina-viri" role="group" aria-label={t2("pogViri")}>
        {viri.map((v) => (
          <details key={v.id} className="lina-vir">
            <summary>{v.naslov}{v.ime ? ` · ${v.ime}` : ""}</summary>
            <p>{v.izsek}</p>
          </details>
        ))}
      </div>
    );
  }
  return brezPreverjenihVirov ? <p className="lina-brez-virov">{t2("pogBrezVirov")}</p> : null;
}
