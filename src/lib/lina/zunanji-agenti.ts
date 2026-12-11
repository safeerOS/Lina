/**
 * Lina dela sama; zunanjega agenta (Claude Code, Codex, OpenCode, Antigravity/agy, Gemini, Grok, pi ...)
 * pokliče SAMO, ce ji lastnik to izrecno naroci v svojih besedah (cilj naloge ali sporocilo v pogovoru).
 */
const IMENA = /\b(claude(?:[ -]?code)?|codex|opencode|open[ -]code|antigravity|agy|gemini|grok|open[ -]?ai|chatgpt|pi[ -]agent\w*|aider|kimi|cursor)\b/i;
const SPLOSNO = /\b(zunanj\w*\s+(agent\w*|pomo[cč]nik\w*)|pomo[cč]nik\w*|agent\w*|external\s+agent\w*|helper\s+agent\w*|delegat\w*|delegir\w*|predaj\w*\s+agent\w*)\b/i;

/** Ali lastnikovo besedilo izrecno omenja zunanjega agenta ali pomocnika. Prazno ali manjkajoce besedilo = ne. */
export function lastnikZahtevaZunanjegaAgenta(besedilo: string | null | undefined): boolean {
  if (typeof besedilo !== "string" || !besedilo.trim()) return false;
  return IMENA.test(besedilo) || SPLOSNO.test(besedilo);
}

export const SPOROCILO_SAMOSTOJNO =
  "Zunanjega agenta ne klicem: lastnik tega ni izrecno narocil. Nalogo opravi sama s svojimi orodji (branje, pisanje, iskanje, preizkusi).";
