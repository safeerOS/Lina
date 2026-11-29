/**
 * Naloga 61: seznam varnih kljucev lokalne nastavitve gita v svojem modulu (prej v claude-naloge-vodja.server.ts), da ga uporabi tudi
 * razvojni tok brez uvoza modula claude-naloge (claude-naloge.test.ts: zaprt nabor uvoznikov). Komentarji brez sumnikov.
 *
 * N1: kljuci lokalne nastavitve, ki ne morejo izvesti ukaza ali premakniti repozitorija (seznam dovoljenih, fail-closed). Vse drugo
 * (filter.*, merge.*.driver, diff.*, include*, core.worktree, core.sshCommand, gpg.*, alias.* ...) = zavrnitev.
 */
export const VARNE_NASTAVITVE =
  /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|safecrlf|quotepath|hookspath|fsmonitor|attributesfile|longpaths|checkstat|trustctime)|extensions\.(objectformat|worktreeconfig)|remote\..+\.(url|pushurl|fetch|prune|prunetags|tagopt|mirror|skipdefaultupdate|gh-resolved)|branch\..+\.(remote|pushremote|merge|rebase|description|vscode-merge-base)|submodule\..+\.(url|active)|user\.(name|email)|(commit|tag)\.gpgsign|init\.defaultbranch|pull\.(rebase|ff)|push\.default|lfs\.repositoryformatversion)$/i;
