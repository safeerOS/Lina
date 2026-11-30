// Naloga 98: preizkusi poteka zbiranja podatkov (kolicina, rok, telefon, povzetek, potrditev) potrebujejo podroben potek.
// pravila.server.ts ga prebere iz okolja enkrat, ob nalaganju modula (PRIVZETO_PODROBNO), zato ta uvoz stoji v datoteki
// preizkusa PRED vsemi drugimi. Brez njega je izid odvisen od tega, ali je zaganjalnik (scripts/test.mjs, CI,
// z-mejo-pomnilnika.sh) spremenljivko prenesel: skupni tek 29. 11. 2026 jo je izgubil in dal 25 laznih padcev.
process.env.LINA_PODROBNI_POTEK = "1";

export {};
