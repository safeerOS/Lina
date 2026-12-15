/**
 * Linger (15. 12. 2026): ali je izjema fetch nastala, PREDEN je zahteva odsla (ime ni razreseno, povezava zavrnjena, omrezje
 * nedosegljivo). Takrat je izid posiljanja znan (nic ni odslo); vse drugo po oddaji je »izid ni znan«.
 * Node (undici) da kodo v cause.code ali, pri vec naslovih, v cause.errors[i].code (AggregateError).
 */
const PRED_ODDAJO = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

export function napakaPredOddajo(e: unknown): boolean {
  const cause = (e as { cause?: { code?: unknown; errors?: unknown } } | null)?.cause;
  const kode = [cause?.code, ...(Array.isArray(cause?.errors) ? cause.errors.map((x) => (x as { code?: unknown } | null)?.code) : [])];
  const nizi = kode.filter((k): k is string => typeof k === "string");
  return nizi.length > 0 && nizi.every((k) => PRED_ODDAJO.has(k));
}
