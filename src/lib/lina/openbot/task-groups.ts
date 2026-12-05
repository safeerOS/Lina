/**
 * Redosled in zdruzevanje opravil za zavihek Racunalnik (po vzoru CopilotKit/OpenBot in OpenDuet).
 *
 * Adapted from CopilotKit/OpenBot (`app/src/lib/tasks/groups.ts`), MIT License, Copyright (c) 2026 CopilotKit.
 */

export type VrstaStanjaOpravila =
  | "ready_for_review"
  | "needs_input"
  | "failed"
  | "working"
  | "resolved";

/** Od zgoraj navzdol: caka potrditev/pregled, potrebuje vnos, napaka, v teku, koncano. */
export const VRSTNI_RED_OPRAVIL: readonly VrstaStanjaOpravila[] = [
  "ready_for_review",
  "needs_input",
  "failed",
  "working",
  "resolved",
];

function rang(s: VrstaStanjaOpravila): number {
  const i = VRSTNI_RED_OPRAVIL.indexOf(s);
  return i === -1 ? VRSTNI_RED_OPRAVIL.length : i;
}

export const HRANI_KONCANA_MS = 7 * 24 * 60 * 60 * 1000;

export type OpraviloNaMizi<T = unknown> = {
  id: string;
  naslov: string;
  stanje: VrstaStanjaOpravila;
  posodobljeno: string;
  vir: "orkestrator" | "agent" | "rutina";
  podatki: T;
};

/** Ali opravilo caka na lastnika (odobritev, odgovor, predaja ali napaka). */
export function cakaLastnika(stanje: VrstaStanjaOpravila): boolean {
  return (
    stanje === "ready_for_review" ||
    stanje === "needs_input" ||
    stanje === "failed"
  );
}

/** Preslika fazo Lininega orkestratorja v enotno stanje delovne mize. */
export function stanjeIzFazeOrkestratorja(faza: string, nepreverjeno = false): VrstaStanjaOpravila {
  if (nepreverjeno) return "failed";
  switch (faza) {
    case "caka-potrditev":
      return "ready_for_review";
    case "caka-lastnika":
    case "caka-pomocnika":
      return "needs_input";
    case "napaka":
    case "ustavljeno":
      return "failed";
    case "tece":
      return "working";
    case "koncano":
    default:
      return "resolved";
  }
}

/** Preslika stanje zunanjega agenta (claude-naloge) v enotno stanje delovne mize. */
export function stanjeIzStanjaAgenta(stanje: string): VrstaStanjaOpravila {
  switch (stanje) {
    case "caka":
    case "nepopolno":
      return "ready_for_review";
    case "napaka":
    case "poteklo":
    case "zamujeno":
    case "odklonjeno":
    case "preklicano":
      return "failed";
    case "dodeljeno":
    case "zaganja":
    case "tece":
      return "working";
    case "koncano":
    default:
      return "resolved";
  }
}

function casMs(iso: string | null | undefined): number {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : 0;
}

/** Razvrsti opravila po pomembnosti za uporabnika (caka tebe najprej, znotraj skupine najnovejsa naprej). */
export function urediOpravila<T>(
  opravila: readonly OpraviloNaMizi<T>[],
  zdaj = Date.now(),
): OpraviloNaMizi<T>[] {
  return [...opravila]
    .filter(
      (o) =>
        o.stanje !== "resolved" ||
        zdaj - casMs(o.posodobljeno) <= HRANI_KONCANA_MS,
    )
    .sort(
      (a, b) =>
        rang(a.stanje) - rang(b.stanje) ||
        casMs(b.posodobljeno) - casMs(a.posodobljeno),
    );
}

/** Koliko opravil na delovni mizi aktivno caka odlocitev uporabnika. */
export function prestejCakajoca<T>(opravila: readonly OpraviloNaMizi<T>[]): number {
  return opravila.filter((o) => cakaLastnika(o.stanje)).length;
}
