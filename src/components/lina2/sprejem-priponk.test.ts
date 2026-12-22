import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { sprejmePriponko } from "./sprejem-priponk.ts";

test("lepljenje sprejme iste vrste kot izbira datoteke", () => {
  const da: [string, string][] = [
    ["ponudba.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["DOPIS.ODT", ""], ["slika.png", "image/png"],
    ["racun.pdf", "application/pdf"], ["zapis", "text/plain"], ["cenik.csv", "application/vnd.ms-excel"], ["Cenik.XLSX", ""],
  ];
  for (const [name, type] of da) assert.equal(sprejmePriponko({ name, type }), true, name);
  for (const name of ["cenik.xls", "arhiv.zip", "docx", "program.exe"]) assert.equal(sprejmePriponko({ name, type: "application/octet-stream" }), false, name);
});

test("polje pogovora in izbira datoteke uporabljata skupno pravilo", async () => {
  const koda = await readFile(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(koda, /clipboardData\.files\)\.filter\(sprejmePriponko\)/);
  assert.match(koda, /accept=\{SPREJME_PRIPONKE\}/);
  assert.match(koda, /import \{ SPREJME_PRIPONKE, sprejmePriponko \} from "\.\/sprejem-priponk\.ts"/);
});
