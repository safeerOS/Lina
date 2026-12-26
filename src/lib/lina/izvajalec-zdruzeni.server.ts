/**
 * Zdruzeni izvajalec za Lino (lastnik 28. 11. 2026):
 * Lina je vedno razpolozljiva za naloge s telefona. Naloge izvaja samostojno preko svojega
 * avtonomnega orkestratorja z vgrajenimi orodji (raziskovanje, programiranje, Gradle CLI, gradnja APK/deb),
 * ali pa poišče pomoč drugega agenta (dodeli_pomocniku), ki jo lastnik odobri na telefonu.
 * Če je Claude Code aktiven in naloga izrecno zahteva Claude Code, jo preda njemu.
 */
import type { Izvajalec, Naloga, Dogodek } from "./asistent.server.ts";
import type { Dokaz, VirNadaljevanja } from "./kanal-claude.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { IzvajalecClaudeCode } from "./asistent.server.ts";
import { jeKanalSvetovalca } from "./svetovalec-telefon.server.ts";
import { jeKanalZaslona } from "./zaslon-telefon.server.ts";
import { prosiZaPonavljanje } from "./ponavljanje.ts";

export type MoznostiIzvajalcaLina = {
  orkestrator: IzvajalecOrkestrator;
  claude: IzvajalecClaudeCode;
};

export class IzvajalecLina implements Izvajalec {
  readonly ime = "lina-zdruzeni";
  readonly orkestrator: IzvajalecOrkestrator;
  readonly claude: IzvajalecClaudeCode;
  private readonly aktivni = new Map<string, Izvajalec>();

  constructor(moznosti: MoznostiIzvajalcaLina) {
    this.orkestrator = moznosti.orkestrator;
    this.claude = moznosti.claude;
  }

  /**
   * Lina je vedno razpolozljiva, ko je njen avtonomni orkestrator vklopljen (ali ce je Claude Code odprt).
   * Telefon tako ne dobi vec "claude-code-ni" 503 napake.
   */
  async razpolozljiv(): Promise<boolean> {
    const orkVklopljen = await this.orkestrator.razpolozljiv().catch(() => false);
    if (orkVklopljen) return true;
    return await this.claude.razpolozljiv().catch(() => false);
  }

  async zacni(naloga: Naloga, naDogodek: (d: Dogodek) => void, preklicana?: () => boolean): Promise<void> {
    // id kanala ni naloga: seja Claude Code je ne bi prepoznala, ustavitev pa bi sla kanalu
    if (jeKanalSvetovalca(naloga.id) || jeKanalZaslona(naloga.id)) throw new Error("Ta id velja samo za podpisan kanal, ne za nalogo.");
    const claudeAktiven = await this.claude.razpolozljiv().catch(() => false);
    const orkAktiven = await this.orkestrator.razpolozljiv().catch(() => false);

    // Ce naloga izrecno zahteva Claude Code in je ta na voljo, uporabi Claude Code
    const izrecnoClaude = /\bclaude\b/i.test(naloga.besedilo);
    // rutino shrani (ali zanjo vprasa) izvajalec orkestratorja; seja Claude Code bi stavek izvedla enkrat
    const izbrani: Izvajalec = ((izrecnoClaude && claudeAktiven) || !orkAktiven) && !prosiZaPonavljanje(naloga.besedilo)
      ? this.claude
      : this.orkestrator;

    this.aktivni.set(naloga.id, izbrani);

    try {
      await izbrani.zacni(naloga, (d) => {
        if (d.vrsta === "izid") {
          this.aktivni.delete(naloga.id);
        }
        naDogodek(d);
      }, preklicana);
    } catch (napaka) {
      this.aktivni.delete(naloga.id);
      throw napaka;
    }
  }

  async obnovi(nalogaId: string, posiljatelj: string, naDogodek: (d: Dogodek) => void): Promise<boolean> {
    const ok = await this.orkestrator.obnovi(nalogaId, posiljatelj, (d) => {
      if (d.vrsta === "izid") this.aktivni.delete(nalogaId);
      naDogodek(d);
    });
    if (ok) this.aktivni.set(nalogaId, this.orkestrator);
    return ok;
  }

  async odobri(nalogaId: string, zahtevaId: string, dovoli: boolean, posiljatelj: string, dokaz?: Dokaz, zgostitev?: string): Promise<void> {
    const izbrani = this.aktivni.get(nalogaId) ?? this.orkestrator;
    await izbrani.odobri(nalogaId, zahtevaId, dovoli, posiljatelj, dokaz, zgostitev);
  }

  async ustavi(nalogaId: string, dokaz?: Dokaz): Promise<void> {
    // Linin zaslon: zavrnjena ustavitev (tece druga naloga) mora do telefona, allSettled spodaj bi jo pogoltnil
    const izbrani = this.aktivni.get(nalogaId) ?? (jeKanalZaslona(nalogaId) ? this.orkestrator : undefined);
    if (izbrani) {
      await izbrani.ustavi(nalogaId, dokaz);
      this.aktivni.delete(nalogaId);
    } else {
      await Promise.allSettled([
        this.orkestrator.ustavi(nalogaId, dokaz),
        this.claude.ustavi(nalogaId, dokaz),
      ]);
      this.aktivni.delete(nalogaId);
    }
  }

  async nadaljuj(nalogaId: string, besedilo: string, posiljatelj: string, dokaz?: Dokaz, vir?: VirNadaljevanja): Promise<void> {
    const izbrani = this.aktivni.get(nalogaId) ?? this.orkestrator;
    if (izbrani.nadaljuj) {
      await izbrani.nadaljuj(nalogaId, besedilo, posiljatelj, dokaz, vir);
    }
  }

  zapri(): void {
    this.claude.zapri();
  }
}
