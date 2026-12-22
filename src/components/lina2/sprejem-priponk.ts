/** Eno pravilo sprejema priponk za izbiro datoteke (atribut accept) in lepljenje (Ctrl+V). Vrsto po vsebini preveri streznik. */
export const SPREJME_PRIPONKE = "image/*,application/pdf,video/*,audio/*,text/*,.docx,.odt,.xlsx,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.srt,.vtt,.py,.ts,.js,.kt,.java,.sh";

/** Datoteka ustreza SPREJME_PRIPONKE tako, kot jo brskalnik presodi pri izbiri: koncnica, tocna vrsta ali skupina vrst. */
export function sprejmePriponko(f: { name: string; type: string }): boolean {
  const ime = f.name.toLowerCase();
  const vrsta = f.type.toLowerCase();
  return SPREJME_PRIPONKE.split(",").some((v) => (v.startsWith(".") ? ime.endsWith(v) : v.endsWith("/*") ? vrsta.startsWith(v.slice(0, -1)) : vrsta === v));
}
