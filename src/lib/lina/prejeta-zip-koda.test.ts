/**
 * Lastnik 12. 12. 2026: »ce ji dam zip projekta, mora prebrati kodo in predlagati popravke«. Zip s telefona se shrani v prejete-datoteke
 * (podatki Line), zato ga odpri_zunanjo_kodo mora smeti brati SAMO od tam; druge poti v podatkih Line ostanejo zaprte.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { shraniPrejetoDatoteko } from "./prejete-datoteke.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const orodje = (root: string) => orodjaLine(root).find((x) => x.definicija.ime === "odpri_zunanjo_kodo")!;

describe("zip projekta s telefona: Lina ga odpre in prebere kodo", () => {
  it("shranjen zip se odpre z odpri_zunanjo_kodo (brez vpisane dovoljene mape)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zip-"));
    const zip = ustvariZip([{ pot: "src/a.ts", vsebina: "export const a = 1;\n" }]);
    const sh = await shraniPrejetoDatoteko(root, "projekt.zip", zip);
    assert.ok(sh.ok, JSON.stringify(sh));
    if (!sh.ok) return;
    const r = await orodje(root).izvedi({ vir: "zip", pot: sh.pot }, { root } as any);
    assert.ok((r as any).ok, JSON.stringify(r));
    assert.match(String((r as any).rezultat), /uspesno odprta/);
  });

  it("druga datoteka v podatkih Line ostane zaprta", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-zip-"));
    await mkdir(path.join(root, "drugo"), { recursive: true });
    const zip = ustvariZip([{ pot: "a.txt", vsebina: "x" }]);
    await writeFile(path.join(root, "drugo", "x.zip"), zip);
    const r = await orodje(root).izvedi({ vir: "zip", pot: path.join(root, "drugo", "x.zip") }, { root } as any);
    assert.equal((r as any).ok, false);
  });
});
