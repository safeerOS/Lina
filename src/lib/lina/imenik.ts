import type { CallSession } from "./types.ts";

export const MEJA_STIKOV = 1000;
const MEJA_IMENA = 80;
const MEJA_OPOMBE = 300;

export type StikImenik = {
  id: string;
  ime: string;
  telefon: string;
  opomba: string;
  ustvarjeno?: string;
};

export type VhodStika = {
  ime?: string;
  /** s kartice klica: obstojece stevilke ne prepise (pregled ecc 19. 12. 2026) */
  samoNov?: boolean;
  telefon?: string;
  opomba?: string;
};

export type OciscenStik = {
  ime: string;
  telefon: string;
  opomba: string;
};

export type PrikazKlica = {
  sid: string;
  kdaj: string;
  ime: string;
  telefon: string;
  shranjen: boolean;
  kaj: string;
  zakljucen: boolean;
};

export type MoznostiTelefona = {
  /** Pretvorba domace vodilne 0 v +386 (privzeto true za slovensko obliko; false ohrani vodilno 0 brez +386). */
  slovenska?: boolean;
};

/**
 * Telefon v primerljivo obliko: samo stevke in vodilni +.
 * Mednarodna oblika (+ ali 00) se vedno ohrani kot +<stevke>.
 * Vodilna 0 se pretvori v +386 samo, ce stevilka nima mednarodne oblike, je vklopljen slovenski nacin
 * in ustreza slovenski dolzini (0 + nenicna stevka, najvec 9 stevk).
 * Stevilka brez + in brez vodilne 0 nikoli ne postane slovenska.
 */
export function normalizirajTelefon(vhod: string, moznosti: MoznostiTelefona = {}): string {
  const slovenska = moznosti.slovenska ?? true;
  const surovo = vhod.trim().replace(/[^\d+]/g, "");
  if (!surovo) return "";
  if (surovo.startsWith("+")) {
    const stevke = surovo.replace(/\D/g, "");
    return stevke ? `+${stevke}` : "";
  }
  const stevke = surovo.replace(/\D/g, "");
  if (stevke.startsWith("00")) {
    const brezNicel = stevke.slice(2);
    return brezNicel ? `+${brezNicel}` : "";
  }
  if (slovenska && /^0[1-9]\d{0,7}$/.test(stevke)) {
    return `+386${stevke.slice(1)}`;
  }
  return stevke;
}

export function ocistiStik(vhod: VhodStika, moznosti?: MoznostiTelefona): OciscenStik | string {
  const ime = typeof vhod.ime === "string" ? vhod.ime.replace(/\s+/g, " ").trim() : "";
  const telefon = typeof vhod.telefon === "string" ? normalizirajTelefon(vhod.telefon, moznosti) : "";
  const opomba = typeof vhod.opomba === "string" ? vhod.opomba.trim() : "";
  if (!ime) return "Vpišite ime stika.";
  if (ime.length > MEJA_IMENA) return `Ime je predolgo (največ ${MEJA_IMENA} znakov).`;
  if (telefon.replace(/\D/g, "").length < 6) return "Vpišite veljavno telefonsko številko.";
  if (opomba.length > MEJA_OPOMBE) return `Opomba je predolga (največ ${MEJA_OPOMBE} znakov).`;
  return { ime, telefon, opomba };
}

function poisciStik(imenik: readonly StikImenik[], telefon: string, moznosti?: MoznostiTelefona): StikImenik | undefined {
  const t = normalizirajTelefon(telefon, moznosti);
  if (t.replace(/\D/g, "").length < 6) return undefined;
  return imenik.find((s) => s.telefon === t);
}

export function kajJeHotel(c: CallSession): string {
  const o = c.order;
  const delo = [
    o.quantity ? `${o.quantity}×` : "",
    o.productName ?? o.requestedProduct ?? "",
    o.materialName ?? o.requestedMaterial ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  const zelel = c.povzetek?.zelel && c.povzetek.zelel !== "Ni povedal izdelka." ? c.povzetek.zelel : "";
  const besede =
    c.transcript
      .filter((l) => l.role === "stranka")
      .map((l) => l.text)
      .sort((a, b) => b.length - a.length)[0] ?? "";
  const besedilo = (o.povprasevanje || delo || zelel || besede || o.notes || "").replace(/\s+/g, " ").trim();
  return besedilo.length > 160 ? `${besedilo.slice(0, 157)}…` : besedilo;
}

/** Prevzeti klici za zacetno stran: najnovejsi najprej, brez vaj, ime iz imenika ima prednost. */
export function kliciZaPrikaz(
  klici: readonly CallSession[],
  imenik: readonly StikImenik[],
  najvec = 20,
  moznosti?: MoznostiTelefona,
): PrikazKlica[] {
  return klici
    .filter((c) => !c.vaja && !c.zavrnjen)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, najvec)
    .map((c) => {
      const telefon = normalizirajTelefon(c.stik?.telefon || c.order.phone || c.from || "", moznosti);
      const stik = poisciStik(imenik, telefon, moznosti);
      const ime = stik?.ime || c.stik?.ime || c.order.customerName || c.povzetek?.kdo || "";
      return {
        sid: c.callSid,
        kdaj: c.updatedAt,
        ime,
        telefon,
        shranjen: Boolean(stik),
        kaj: kajJeHotel(c),
        zakljucen: c.status === "zakljucen",
      };
    });
}

/** Koliko klicev je novih od zadnjega ogleda (ISO cas); brez ogleda so vsi novi. */
export function steviloNovih(klici: ReadonlyArray<{ kdaj: string }>, zadnjiOgled?: string | null): number {
  if (!zadnjiOgled) return klici.length;
  return klici.filter((k) => k.kdaj > zadnjiOgled).length;
}
