/**
 * Lina dela sama; zunanjega agenta (Claude Code, Codex, OpenCode, Antigravity/agy, Gemini, Grok, pi ...)
 * pokliče SAMO, ce ji lastnik to izrecno naroci v svojih besedah (cilj naloge ali sporocilo v pogovoru).
 */

// A3 (pregled svetovalca): omemba ni naročilo. Zunanji agent samo v izrecni obliki: ukaz za predajo (daj, prepusti, pošlji, uporabi, naj ...)
// takoj pred imenom/vlogo agenta ali »s/z/prek« + ime. »Popravi napako v agentu za klice« je delo NA agentu, ne predaja agentu.
const UKAZ = "(?:daj|dajte|dodeli|dodelite|prepusti|prepustite|po[sš]lji|po[sš]ljite|predaj|predajte|nalo[zž]i|naro[cč]i|pokli[cč]i|delegiraj|delegirajte|prosi|vpra[sš]aj|naj|uporabi|uporabite|za[zž]eni|let|ask|hand\\s+(?:it\\s+)?(?:off\\s+)?to|hand\\s+over\\s+to|send\\s+(?:it\\s+)?to|delegate\\s+to|use|have|call)";
const KDO = "(?:claud\\w*|codex\\w*|opencode\\w*|open[ -]code|antigravity|agy|gemini\\w*|grok\\w*|chatgpt\\w*|aider|kimi|cursor\\w*|pi[ -]agent\\w*|zunanj\\w*\\s+(?:agent\\w*|pomo[cč]nik\\w*)|external\\s+agent\\w*|helper\\s+agent\\w*|pomo[cč]nik\\w*|agent\\w*)";
const IZRECNO = new RegExp(`\\b${UKAZ}\\b[^.!?\\n]{0,30}?\\b${KDO}\\b|\\b(?:prek|preko|via|z\\s+pomo[cč]jo|s\\s+pomo[cč]jo)\\s+${KDO}\\b|\\b[sz]\\s+${KDO}\\b|\\b${KDO}\\b[^.!?\\n]{0,20}\\bnaj\\b`, "i");

/** Ali lastnik IZRECNO naroča predajo zunanjemu agentu ali pomočniku (ne le omenja). Prazno ali manjkajoče besedilo = ne. */
export function lastnikZahtevaZunanjegaAgenta(besedilo: string | null | undefined): boolean {
  if (typeof besedilo !== "string" || !besedilo.trim()) return false;
  return IZRECNO.test(besedilo);
}

export const SPOROCILO_SAMOSTOJNO =
  "Zunanjega agenta ne klicem: lastnik tega ni izrecno narocil. Nalogo opravi sama s svojimi orodji (branje, pisanje, iskanje, preizkusi).";
