import { createPrivateKey } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { inspect } from "node:util";

/**
 * Kljuc racuna storitve Google (trajna prijava, lastnik 26. 12. 2026): preverba vsebine in varno branje. Zamisel za ovoj, ki se povsod
 * izpise zakrit, in za zavrnitev simbolnih povezav: DeskDive (github.com/lymvista/DeskDive, src/config/credentials.rs, MIT ali Apache-2.0).
 * Napake nikoli ne nosijo vsebine. Komentarji so brez sumnikov.
 */
export type PodatkiKljuca = {
  type: "service_account";
  project_id: string;
  private_key_id: string;
  private_key: string;
  client_email: string;
  client_id?: string;
  token_uri: string;
  /** Kljuc je naredila Lina (in ga ob odjavi sme preklicati pri Googlu); pri uvozu se polje zavrze. */
  lina_ustvarila?: true;
};

const ZAKRITO = "[zakrito]";
const NASLOV_ZETONA = "https://oauth2.googleapis.com/token";
export const NAJVEC_ZNAKOV_KLJUCA = 20_000;

/** Vrednost, ki se v izpisu, JSON in nizu pokaze zakrita; vsebino da samo izdaj(). */
export class KljucStoritve {
  readonly #podatki: PodatkiKljuca;
  constructor(podatki: PodatkiKljuca) {
    this.#podatki = podatki;
  }
  get projekt(): string {
    return this.#podatki.project_id;
  }
  get racun(): string {
    return this.#podatki.client_email;
  }
  get id(): string {
    return this.#podatki.private_key_id;
  }
  get linin(): boolean {
    return this.#podatki.lina_ustvarila === true;
  }
  izdaj(): PodatkiKljuca {
    return { ...this.#podatki };
  }
  toJSON(): string {
    return ZAKRITO;
  }
  toString(): string {
    return ZAKRITO;
  }
  [inspect.custom](): string {
    return ZAKRITO;
  }
}

/**
 * Veljaven kljuc ali null. Samo znana polja; token_uri in universe_domain sta stalna, da ponarejena datoteka podpisa in zetona ne
 * preusmeri drugam (Googlovo opozorilo o poverilnicah iz zunanjih virov).
 */
export function preberiKljuc(vsebina: unknown): KljucStoritve | null {
  if (typeof vsebina !== "string" || !vsebina || vsebina.length > NAJVEC_ZNAKOV_KLJUCA) return null;
  try {
    const j = JSON.parse(vsebina) as Record<string, unknown>;
    const { type, project_id, private_key_id, private_key, client_email, client_id, token_uri, universe_domain } = j;
    if (type !== "service_account" || token_uri !== NASLOV_ZETONA) return null;
    if (universe_domain !== undefined && universe_domain !== "googleapis.com") return null;
    if (typeof project_id !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project_id)) return null;
    if (typeof client_email !== "string" || !/^[a-z0-9-]{1,63}@([a-z0-9-]{1,63}\.){1,3}gserviceaccount\.com$/.test(client_email)) return null;
    if (typeof private_key_id !== "string" || !/^[a-f0-9]{16,64}$/.test(private_key_id)) return null;
    if (typeof private_key !== "string" || createPrivateKey(private_key).asymmetricKeyType !== "rsa") return null;
    return new KljucStoritve({
      type,
      project_id,
      private_key_id,
      private_key,
      client_email,
      ...(typeof client_id === "string" && /^\d{1,40}$/.test(client_id) ? { client_id } : {}),
      token_uri,
      ...(j.lina_ustvarila === true ? { lina_ustvarila: true } : {}),
    });
  } catch {
    return null;
  }
}

/** Ali je pot obicajna datoteka v obicajni mapi (brez simbolnih povezav, ki bi branje ali pisanje speljale drugam). */
export function beriKljuc(pot: string): KljucStoritve | null {
  try {
    const d = lstatSync(pot);
    if (!lstatSync(path.dirname(pot)).isDirectory() || !d.isFile() || d.size > NAJVEC_ZNAKOV_KLJUCA) return null;
    return preberiKljuc(readFileSync(pot, "utf8"));
  } catch {
    return null;
  }
}
