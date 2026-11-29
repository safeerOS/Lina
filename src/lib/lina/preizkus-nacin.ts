// Naloga 88: preverba POSIX nacina datoteke v preizkusih. Na Windows nacin nima pomena (Node vrne 0o666 / 0o777 ne glede na chmod);
// mape Line tam varuje podedovan ACL profila (icacls na testnem PC: samo SYSTEM, Administrators in uporabnik). Preskok je VIDEN
// (vrstica »# PRESKOCENO« v izpisu preizkusa); na Linuxu je preverba nespremenjena.
import assert from "node:assert/strict";
import { imaPosixDovoljenja } from "./platforma.server.ts";

export function assertNacin(mode: number, pricakovan: number, sporocilo?: string): void {
  if (imaPosixDovoljenja()) {
    assert.equal(mode & 0o777, pricakovan, sporocilo);
    return;
  }
  console.log(`# PRESKOCENO na Windows: nacin 0o${pricakovan.toString(8)}${sporocilo ? ` (${sporocilo})` : ""} - POSIX nacin tam nima pomena`);
}

/** Skupina in drugi nimajo nobenega dostopa (mode & 0o077 === 0); na Windows viden preskok kot zgoraj. */
export function assertBrezDostopaDrugim(mode: number, sporocilo?: string): void {
  if (imaPosixDovoljenja()) {
    assert.equal(mode & 0o077, 0, sporocilo);
    return;
  }
  console.log(`# PRESKOCENO na Windows: brez dostopa skupini in drugim${sporocilo ? ` (${sporocilo})` : ""} - POSIX nacin tam nima pomena`);
}
