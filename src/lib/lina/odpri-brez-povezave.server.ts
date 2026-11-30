import { constants } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";

/**
 * NALOGA-97: odpiranje datoteke brez sledenja simbolni povezavi tudi tam, kjer O_NOFOLLOW ne obstaja (Windows).
 * `constants.O_NOFOLLOW` je na Windows undefined, zato je `open(pot, O_RDONLY | (O_NOFOLLOW ?? 0))` tam sledil povezavi
 * (dokaz na pravem Windows: claude-naloge.test.ts »porocilo, ki je simbolna povezava« je prebralo tujo datoteko).
 * Z O_NOFOLLOW (Linux): nespremenjeno, en klic open z O_NOFOLLOW. Brez njega: lstat pred odprtjem (povezava ali spoj NTFS = ELOOP, kot
 * O_NOFOLLOW) in po odprtju primerjava rocaja z lstat poti (ino + dev), da povezava, podtaknjena med preverbo in odprtjem, ni uporabljena.
 * Izbira po zmoznosti (O_NOFOLLOW obstaja), ne po imenu platforme; `imaNofollow` je vbrizgljiv za preizkus na Linuxu.
 */
export async function odpriBrezPovezave(
  pot: string, zastavice: number, nacin?: number, imaNofollow: boolean = constants.O_NOFOLLOW !== undefined,
): Promise<FileHandle> {
  // vsiljen »true« brez O_NOFOLLOW (Windows) ne sme izklopiti preverbe: zastavica bi bila 0 in open bi sledil povezavi
  if (imaNofollow && constants.O_NOFOLLOW !== undefined) return open(pot, zastavice | constants.O_NOFOLLOW, nacin);
  const pred = await lstat(pot, { bigint: true }).catch((e: NodeJS.ErrnoException) => {
    // nova datoteka (O_CREAT): poti se ni; preverba po odprtju spodaj
    if (e.code === "ENOENT" && (zastavice & constants.O_CREAT) !== 0) return null;
    throw e;
  });
  if (pred?.isSymbolicLink()) throw povezava(pot);
  const h = await open(pot, zastavice, nacin);
  try {
    const st = await h.stat({ bigint: true });
    const po = await lstat(pot, { bigint: true });
    if (po.isSymbolicLink() || po.ino !== st.ino || po.dev !== st.dev) throw povezava(pot);
  } catch (e) {
    await h.close().catch(() => undefined);
    throw e;
  }
  return h;
}

function povezava(pot: string): NodeJS.ErrnoException {
  const e: NodeJS.ErrnoException = new Error(`ELOOP: simbolna povezava se ne odpre, open '${pot}'`);
  e.code = "ELOOP";
  return e;
}
