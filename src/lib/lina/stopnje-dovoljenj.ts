/**
 * Tri stopnje dovoljenj (ideja iz arhitekturnega predloga lastnika, 19. 12. 2026): uporabnik na kartici nalog vidi, kaj Lina
 * naredi sama, kaj z omejitvijo in kaj vedno samo z njegovo potrditvijo, ter kako to spremenita Turbo in »brez omejitve«.
 * Opis, ne pravilo: varovala so v orkestratorju; tretja stopnja (TURBO_ZAVORA v orkestrator.server.ts) se s stikali NE spremeni.
 */
export type StopnjaDovoljenja = { kljuc: "samodejno" | "omejeno" | "potrditev"; stanje: "samodejno" | "turbo" | "potrditev" };

export function stopnjeDovoljenj(o: { turbo: boolean }): StopnjaDovoljenja[] {
  return [
    { kljuc: "samodejno", stanje: "samodejno" },
    // Turbo ne velja po zaznanem vbrizgu ali sumljivi vsebini (orkestrator.server.ts) - zato posebno stanje »turbo«, ne »samodejno«.
    { kljuc: "omejeno", stanje: o.turbo ? "turbo" : "potrditev" },
    { kljuc: "potrditev", stanje: "potrditev" },
  ];
}
