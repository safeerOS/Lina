/** Interval, ki ne poizveduje, dokler je okno skrito, in ob vrnitvi takoj osvezi (pregled 11. 12., U-20). */
export function intervalVidno(
  fn: () => void,
  ms: number,
  doc: Pick<Document, "hidden" | "addEventListener" | "removeEventListener"> = document,
): () => void {
  const tik = () => {
    if (!doc.hidden) fn();
  };
  const c = setInterval(tik, ms);
  doc.addEventListener("visibilitychange", tik);
  return () => {
    clearInterval(c);
    doc.removeEventListener("visibilitychange", tik);
  };
}
