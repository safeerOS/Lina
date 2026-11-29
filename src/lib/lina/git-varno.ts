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
 * Naloga 61 (svetovalec po slepem pregledu): agent brez kopije ima izvirni projekt zapisljiv (ovojPeskovnika), zato tudi pripeta
 * (lastnikova) nastavitev izvora ne sme imeti kljucev, ki izvedejo ukaz ali vkljucijo drugo nastavitev. Seznam prepovedanih (ne
 * dovoljenih), da lastnikovi neizvrsljivi kljuci (coderabbit.*, branch.*) ne ustavijo razvojnega toka.
 */
export const IZVRSLJIVE_NASTAVITVE =
  // naloga 70: trace2.* (cilj sledi = pot zapisa); git 2.43 ga iz lokalne nastavitve ne bere (preverjeno), zavrnjen za prihodnje razlicice
  // naloga 87 (R2-9): hook.* (kavlji iz nastavitve v novejsem gitu; core.hooksPath jih ne izklopi) in trailer.*.cmd/command (commit --trailer)
  /^(hook\.|trailer\..+\.(cmd|command)$|trace2\.|filter\.|include(if)?\.|gpg\.|credential\.|url\.|uploadpack\.|pager\.|diff\..+\.(textconv|command)$|merge\..+\.driver$|core\.(sshcommand|gitproxy|askpass|pager|editor|alternaterefscommand|worktree)$|remote\..+\.(uploadpack|receivepack|proxy|vcs)$|sequence\.editor$|submodule\..+\.update$|http\.|protocol\.|diff\.external$|extensions\.partialclone$|remote\..+\.(promisor|partialclonefilter)$)/i;

