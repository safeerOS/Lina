/** F2: lastnik lahko ustavi cakanje na odgovor (gumb Ustavi). Sporocilo je ze na streznik; odgovor se zapise v zgodovino, ko ga Lina konca. */
export class Ustavljeno extends Error {
  constructor() {
    super("ustavljeno");
    this.name = "Ustavljeno";
  }
}

/** Vrne rezultat dela ali zavrne z [Ustavljeno], takoj ko se signal sprozi (delo samo ostane v teku; rezultat lahko se vedno obdelas sam). */
export function zUstavitvijo<T>(delo: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void delo.catch(() => undefined);
    return Promise.reject(new Ustavljeno());
  }
  return new Promise<T>((resolve, reject) => {
    const naUstavi = () => reject(new Ustavljeno());
    signal.addEventListener("abort", naUstavi, { once: true });
    delo.then(
      (v) => { signal.removeEventListener("abort", naUstavi); resolve(v); },
      (e) => { signal.removeEventListener("abort", naUstavi); reject(e); },
    );
  });
}
