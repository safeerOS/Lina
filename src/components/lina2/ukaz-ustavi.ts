/**
 * Ukaz »ustavi« v pogovoru = gumb »Ustavi vse« (odlocitev 17. 12. 2026: namesto globalne tipke Esc Esc, da Lina ne spremlja tipk).
 * Samo celo sporocilo; »ustavi glasbo« ali »kako ustavim ...« gre modelu. Izvede ga vmesnik lastnika, brez modela in tudi med
 * odgovorom. Nadaljevanje je samo gumb. Komentarji brez sumnikov.
 */
const USTAVI = /^(?:lina[,!]?\s+)?(?:ustavi(?:\s+(?:se|vse))?|stop(?:\s+(?:everything|all))?)(?:,?\s+(?:lina|prosim|please))?[.!]*$/i;

export const jeUkazUstavi = (besedilo: string): boolean => USTAVI.test(besedilo.trim());
