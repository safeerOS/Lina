/**
 * Lov 24. 12. 2026, podrocje datoteke: Lina odpre lastnikov ZIP, spremeni eno datoteko in shrani nov ZIP. Imena s šumniki so v njem zapisana v
 * UTF-8, oznake za UTF-8 (bit 11 zastavic, APPNOTE 4.4.4) pa ni, zato Raziskovalec, unzip in Python po pravilih ZIP preberejo CP437: datoteke
 * in mape se razpakirajo s pokvarjenimi imeni.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { odpriZipDatoteko, preglejRazlike, shraniNovZip } from "./zunanja-koda.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const IMENA = ["Cenik žaga/Račun št. 1.txt", "beri.txt"];

/** Lastnikov ZIP skozi Linino pot: odpri, spremeni beri.txt, preglej, shrani nov ZIP. */
async function novZip(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lov_"));
  const zip = path.join(dir, "projekt.zip");
  await writeFile(zip, ustvariZip(IMENA.map((pot) => ({ pot, vsebina: "Žaga Šmarje\n" }))));
  const seja = await odpriZipDatoteko(zip, dir);
  await writeFile(path.join(seja.delovnaMapa, "beri.txt"), "novo\n");
  const razlike = await preglejRazlike(seja.id, dir);
  return (await shraniNovZip(seja.id, razlike.sha256, { dir })).ciljnaPot;
}

const imaPython = (() => {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

test("nov ZIP: drug program vidi imena s sumniki", { skip: !imaPython && "ni programa python3" }, async () => {
  const vidna = execFileSync("python3", ["-I", "-X", "utf8", "-c", "import sys,zipfile;print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))", await novZip()], { encoding: "utf8" });
  assert.deepEqual(vidna.trim().split("\n").sort(), [...IMENA].sort());
});

test("nov ZIP: oznaka UTF-8 je v obeh glavah vsakega vnosa", async () => {
  const b = await readFile(await novZip());
  for (const [podpis, odmik] of [["PK\x03\x04", 6], ["PK\x01\x02", 8]] as const) {
    let vnosov = 0;
    for (let i = b.indexOf(podpis, 0, "latin1"); i >= 0; i = b.indexOf(podpis, i + 4, "latin1")) {
      vnosov++;
      assert.equal(b.readUInt16LE(i + odmik) & 0x800, 0x800, `glava na ${i}`);
    }
    assert.equal(vnosov, IMENA.length);
  }
});
