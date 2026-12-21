// Brez uvoza kode Line (src/lib/lina): vticnik streznika ne sme imeti svoje kopije stanja Line (naloga-g3b.test.ts).
// Konec streznika na prosnjo lupine (Linux in Windows enako, 25. 11. 2026). Lupina poslje {lina: "koncaj"} prek kanala IPC namesto
// signala: na Windows je SIGTERM trd konec (TerminateProcess), zato poslusalci SIGTERM (zapiranje HTTP, tunel, agenti, rok izhoda v
// server/plugins/lina-izhod.ts) ne bi stekli in OpenLine, tunel ter RSDO bi ostali brez starsa. Prosnja sprozi iste poslusalce.
// Ce se kanal zapre (lupina je umrla, npr. koncana v upravitelju opravil), streznik prav tako konca - nikoli ne ostane brez lupine.

type ProcesZIpc = {
  on(dogodek: "message", f: (sporocilo: unknown) => void): unknown;
  on(dogodek: "disconnect", f: () => void): unknown;
  emit(dogodek: "SIGTERM", signal: "SIGTERM"): boolean;
  channel?: unknown;
};

export function jeProsnjaZaKonec(sporocilo: unknown): boolean {
  return typeof sporocilo === "object" && sporocilo !== null && (sporocilo as { lina?: unknown }).lina === "koncaj";
}

/**
 * U1: streznik se konca sam (posodobitev, v istem koraku kot zadnja preverba, da nic ne tece). Ista pot kot prosnja lupine; cist izhod
 * streznika zapre tudi lupino. Brez lupine (razvojni zagon) ne naredi nicesar in vrne false.
 */
export function koncajStreznik(p: Pick<ProcesZIpc, "emit" | "channel"> = process as unknown as ProcesZIpc): boolean {
  return p.channel ? p.emit("SIGTERM", "SIGTERM") : false;
}

/** Prijavi konec na prosnjo lupine. Brez kanala IPC (razvojni zagon, CI) ne naredi nicesar in vrne false. */
export function prijaviKonecLupine(p: ProcesZIpc = process as unknown as ProcesZIpc): boolean {
  if (!p.channel) return false;
  let zacet = false;
  const koncaj = () => {
    if (zacet) return;
    zacet = true;
    p.emit("SIGTERM", "SIGTERM");
  };
  p.on("message", (m) => {
    if (jeProsnjaZaKonec(m)) koncaj();
  });
  p.on("disconnect", koncaj);
  return true;
}
