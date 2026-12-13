import assert from "node:assert/strict";
import { test } from "node:test";
import { razclemiMarkdown, razclemiVrstico } from "./markdown-mini.ts";

test("C1: seznam, naslov, koda, tabela in poudarki se razclenijo; surovi HTML in nevarne povezave ostanejo besedilo", () => {
  const b = razclemiMarkdown("## Naslov\n\n- **eno**\n- dve\n\n1. prvo\n2. drugo\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nKoncni `kos` besedila.");
  assert.deepEqual(b.map((x) => x.t), ["naslov", "seznam", "seznam", "koda", "tabela", "odstavek"]);
  assert.equal((b[1] as { urejen: boolean }).urejen, false);
  assert.equal((b[2] as { urejen: boolean }).urejen, true);
  assert.equal((b[3] as { besedilo: string }).besedilo, "const a = 1;");
  assert.equal((b[4] as { vrstice: unknown[] }).vrstice.length, 1);
  const v = razclemiVrstico("<img src=x onerror=alert(1)> [klik](javascript:alert(1)) [ok](https://safeer.si/a)");
  assert.ok(v.every((x) => x.t !== "a" || x.href === "https://safeer.si/a"), "samo http/https povezava");
  assert.equal(v.filter((x) => x.t === "a").length, 1);
  assert.match(v.map((x) => x.v).join(""), /<img src=x onerror=alert\(1\)>/);
  assert.deepEqual(razclemiMarkdown("```\nneskoncana"), [{ t: "koda", jezik: "", besedilo: "neskoncana" }]);
});
