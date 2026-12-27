/** Lastnik 27. 12. 2026 (»Naloga se more vedno narediti«): tudi naloga prek ACP (OpenCode, Grok) gre skozi isti zagon in dobi zapisan razlog dela v izvirni mapi. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog, type Odvisnosti } from "./claude-naloge.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";

const linux = process.platform === "linux" ? false : "peskovnik bwrap je samo na Linuxu";
const KOREN = mkdtempSync(path.join(tmpdir(), "bk-"));
const zapri: (() => void)[] = [];
after(() => {
  for (const z of zapri) z();
  rmSync(KOREN, { recursive: true, force: true });
});

describe("naloga prek ACP brez kopije", { skip: linux }, () => {
  for (const agent of ["opencode", "grok"]) {
    it(`${agent}: mapa brez gita -> naloga tece prek ACP v izvirniku, razlog ni-cist-git je zapisan`, async () => {
      const [dom, podatki] = [path.join(KOREN, agent[0]!, "d"), path.join(KOREN, agent[0]!, "p")];
      const projekt = path.join(dom, "projekt");
      for (const m of [projekt, podatki, path.join(dom, ".grok"), path.join(dom, ".local/share/opencode"), path.join(dom, "bin")]) mkdirSync(m, { recursive: true });
      for (const p of [".grok/auth.json", ".local/share/opencode/auth.json"]) writeFileSync(path.join(dom, p), "{}");
      for (const p of ["opencode", "grok", "claude"]) writeFileSync(path.join(dom, "bin", p), "#!/bin/sh\n", { mode: 0o755 });
      const token = await setupOwner("geslo-test-1234", podatki);
      await potrdiOpozorilo(podatki);
      const acp: string[] = [];
      const o: Odvisnosti = {
        dom, platforma: "linux", preveriZagon: async (_p, a) => ({ koda: 0, izpis: a[0] === "models" ? "You are logged in with grok.com." : "grok 1.0.13", potekel: false }),
        najdi: (p) => (["bwrap", "xterm", "systemd-run"].includes(p) ? `/usr/bin/${p}` : ["opencode", "grok", "claude"].includes(p) ? path.join(dom, "bin", p) : null),
        zazeni: async () => assert.fail("naloga ACP ne sme v terminal"),
        zazeniAcp: async (_r, _n, _u, cwd, _e, _p, m) => {
          if (m.zapri) zapri.push(m.zapri);
          acp.push(cwd);
          return 4_200_000;
        },
      };
      const s = await ukazClaudeNalog(token, { ukaz: "dodeli", agent, mapa: projekt, besedilo: "Popravi.", pogoj: "zdaj" }, podatki, o);
      const n = s.naloge[0]!;
      assert.deepEqual(acp, [projekt]);
      assert.deepEqual([n.stanje, n.kopija, n.brezKopije], ["tece", null, "ni-cist-git"]);
    });
  }
});
