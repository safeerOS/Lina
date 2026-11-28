import { useState } from "react";
import { setupOwnerFn } from "@/lib/lina/functions.ts";

export function VnosGeslaLastnika({ onNastavljeno }: { onNastavljeno?: () => void }) {
  const [geslo, setGeslo] = useState("");
  const [ponovi, setPonovi] = useState("");
  const [napaka, setNapaka] = useState("");
  const [uspeh, setUspeh] = useState("");
  const [zaposlen, setZaposlen] = useState(false);

  async function shrani(e: React.FormEvent) {
    e.preventDefault();
    setNapaka("");
    setUspeh("");
    if (geslo.length < 8) {
      setNapaka("Geslo mora imeti vsaj 8 znakov.");
      return;
    }
    if (ponovi && geslo !== ponovi) {
      setNapaka("Gesli se ne ujemata.");
      return;
    }
    setZaposlen(true);
    try {
      await setupOwnerFn({ data: { password: geslo } });
      setUspeh("Geslo lastnika je uspešno nastavljeno!");
      setGeslo("");
      setPonovi("");
      onNastavljeno?.();
    } catch (err) {
      setNapaka(err instanceof Error ? err.message : "Napaka pri shranjevanju gesla.");
    } finally {
      setZaposlen(false);
    }
  }

  return (
    <form onSubmit={shrani} className="mt-3 flex flex-col gap-3 rounded-2xl border border-[var(--color-rule)] bg-[var(--color-sheet)] p-4 text-sm">
      <div className="flex flex-col gap-1">
        <span className="font-semibold text-[var(--color-ink)]">Nastavitev gesla lastnika</span>
        <span className="text-xs text-[var(--color-moss)]">
          Geslo bo odklenilo izvajanje nalog na računalniku in zavarovalo delo agentov. Mora imeti vsaj 8 znakov.
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-[var(--color-moss)]">Novo geslo</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={geslo}
            onChange={(e) => setGeslo(e.target.value)}
            placeholder="Vsaj 8 znakov..."
            className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--aurora-1)]"
            disabled={zaposlen}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-[var(--color-moss)]">Ponovite geslo</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={ponovi}
            onChange={(e) => setPonovi(e.target.value)}
            placeholder="Ponovni vnos..."
            className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--aurora-1)]"
            disabled={zaposlen}
          />
        </label>
      </div>

      {napaka ? <p role="alert" className="text-xs text-[var(--color-signal)]">{napaka}</p> : null}
      {uspeh ? <p role="status" className="text-xs text-[var(--color-moss)] font-medium">{uspeh}</p> : null}

      <div className="flex items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={zaposlen || geslo.length < 8}
          className="rounded-xl bg-[var(--color-ink)] px-5 py-2 text-xs font-medium text-[var(--color-sheet)] shadow-sm hover:opacity-90 disabled:opacity-50"
        >
          {zaposlen ? "Shranjujem..." : "Shrani geslo"}
        </button>
      </div>
    </form>
  );
}
