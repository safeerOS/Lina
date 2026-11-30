/**
 * Naloga 61: seznam varnih kljucev lokalne nastavitve gita v svojem modulu (prej v claude-naloge-vodja.server.ts), da ga uporabi tudi
 * razvojni tok brez uvoza modula claude-naloge (claude-naloge.test.ts: zaprt nabor uvoznikov). Komentarji brez sumnikov.
 *
 * N1: kljuci lokalne nastavitve, ki ne morejo izvesti ukaza ali premakniti repozitorija (seznam dovoljenih, fail-closed). Vse drugo
 * (filter.*, merge.*.driver, diff.*, include*, core.worktree, core.sshCommand, gpg.*, alias.* ...) = zavrnitev.
 */
export const VARNE_NASTAVITVE =
  /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|safecrlf|quotepath|hookspath|fsmonitor|attributesfile|longpaths|checkstat|trustctime)|extensions\.(objectformat|worktreeconfig)|remote\..+\.(url|pushurl|fetch|prune|prunetags|tagopt|mirror|skipdefaultupdate|gh-resolved)|branch\..+\.(remote|pushremote|merge|rebase|description|vscode-merge-base)|submodule\..+\.(url|active)|user\.(name|email)|(commit|tag)\.gpgsign|init\.defaultbranch|pull\.(rebase|ff)|push\.default|lfs\.repositoryformatversion|coderabbit\..+)$/i;

/**
 * Naloga 107: konci vrstic iz lastnikove (sistemske in globalne) nastavitve. Git for Windows ima sistemski core.autocrlf=true; Linin git
 * (GIT_CONFIG_NOSYSTEM, GLOBAL = prazna naprava) ga ne vidi, zato drevo z zacasnim indeksom na CRLF kopiji ni enako HEAD^{tree}.
 * Prenesena sta SAMO core.autocrlf in core.eol, z vrednostjo iz zaprtega nabora (nikoli surov niz), kot -c. Vse drugo iz lastnikove
 * nastavitve (core.fsmonitor, core.hooksPath, filter.*, include.*, alias.* ...) ostane nedosegljivo. Lokalna nastavitev kopije prevlada
 * kot v gitu: kljuca, ki ga ima kopija, ne podamo (-c bi prevladal nad lokalno). Globalna prevlada nad sistemsko.
 */
export const KONCI_VRSTIC_VZOREC = "^core\\.(autocrlf|eol)$";
const VREDNOSTI_KONCEV: Record<string, Record<string, string>> = {
  "core.autocrlf": { true: "true", yes: "true", on: "true", "1": "true", false: "false", no: "false", off: "false", "0": "false", "": "false", input: "input" },
  "core.eol": { lf: "lf", crlf: "crlf", native: "native" },
};

/** Izpisa `git config --system|--global -z --get-regexp KONCI_VRSTIC_VZOREC` (»kljuc\nvrednost\0«) in kljuci lokalne nastavitve -> -c. */
export function konciVrsticLastnika(sistemska: string, globalna: string, lokalni: Iterable<string> = []): string[] {
  const vzeto = new Map<string, string>();
  for (const izpis of [sistemska, globalna]) {
    for (const vnos of izpis.split("\0")) {
      const i = vnos.indexOf("\n");
      const kljuc = (i < 0 ? vnos : vnos.slice(0, i)).toLowerCase();
      if (!Object.hasOwn(VREDNOSTI_KONCEV, kljuc)) continue;
      const dovoljene = VREDNOSTI_KONCEV[kljuc]!;
      // kljuc brez »=« je pri gitu true; neveljavna vrednost: git bi koncal z napako, zato kljuca ne podamo (tudi ne nizje ravni)
      const surovo = i < 0 ? "true" : vnos.slice(i + 1).trim().toLowerCase();
      // hasOwn: »constructor«, »__proto__« niso vrednosti iz nabora
      const v = Object.hasOwn(dovoljene, surovo) ? dovoljene[surovo] : undefined;
      if (v) vzeto.set(kljuc, v);
      else vzeto.delete(kljuc);
    }
  }
  const lok = new Set([...lokalni].map((k) => k.toLowerCase()));
  return [...vzeto].filter(([k]) => !lok.has(k)).flatMap(([k, v]) => ["-c", `${k}=${v}`]);
}

/**
 * Naloga 61 (svetovalec po slepem pregledu): agent brez kopije ima izvirni projekt zapisljiv (ovojPeskovnika), zato tudi pripeta
 * (lastnikova) nastavitev izvora ne sme imeti kljucev, ki izvedejo ukaz ali vkljucijo drugo nastavitev. Seznam prepovedanih (ne
 * dovoljenih), da lastnikovi neizvrsljivi kljuci (coderabbit.*, branch.*) ne ustavijo razvojnega toka.
 */
export const IZVRSLJIVE_NASTAVITVE =
  // naloga 70: trace2.* (cilj sledi = pot zapisa); git 2.43 ga iz lokalne nastavitve ne bere (preverjeno), zavrnjen za prihodnje razlicice
  // naloga 87 (R2-9): hook.* (kavlji iz nastavitve v novejsem gitu; core.hooksPath jih ne izklopi) in trailer.*.cmd/command (commit --trailer)
  /^(hook\.|trailer\..+\.(cmd|command)$|trace2\.|filter\.|include(if)?\.|gpg\.|credential\.|url\.|uploadpack\.|pager\.|diff\..+\.(textconv|command)$|merge\..+\.driver$|core\.(sshcommand|gitproxy|askpass|pager|editor|alternaterefscommand|worktree)$|remote\..+\.(uploadpack|receivepack|proxy|vcs)$|sequence\.editor$|submodule\..+\.update$|http\.|protocol\.|diff\.external$|extensions\.partialclone$|remote\..+\.(promisor|partialclonefilter)$)/i;

