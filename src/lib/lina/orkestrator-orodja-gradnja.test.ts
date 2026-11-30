import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { ustvariRegister } from "./orkestrator.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";

async function nastaviDovoljeneMape(root: string, mape: string[]) {
  await mkdir(root, { recursive: true });
  const podpisi = {
    podpisMap: await podpisSeznama(root, "mape", mape),
    podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []),
  };
  await writeFile(
    path.join(root, "claude-naloge.json"),
    JSON.stringify({ v: 1, mape, naloge: [], prepovedane: [], ...podpisi }),
  );
}

test("orodjaLine: vsa nova orodja za programiranje in paketiranje so registrirana", () => {
  const tmp = os.tmpdir();
  const orodja = orodjaLine(tmp);
  const imena = orodja.map((o) => o.definicija.ime);

  assert.ok(imena.includes("uredi_kodo"));
  assert.ok(imena.includes("zazeni_preizkuse"));
  assert.ok(imena.includes("zgradi_deb_paket"));
  assert.ok(imena.includes("zgradi_apk"));
  assert.ok(imena.includes("namesti_apk_na_telefon"));

  const register = ustvariRegister(orodja);
  assert.ok(register.has("uredi_kodo"));
  assert.ok(register.has("zgradi_deb_paket"));
  assert.ok(register.has("zgradi_apk"));
  assert.ok(register.has("namesti_apk_na_telefon"));
});

test("uredi_kodo: zamenjava kosa kode v obstojeci datoteki", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-test-uredi-")));
  try {
    const rootData = path.join(baza, "podatki");
    const proj = path.join(baza, "projekt");
    await mkdir(proj, { recursive: true });
    await nastaviDovoljeneMape(rootData, [proj]);

    const testFile = path.join(proj, "test.ts");
    await writeFile(testFile, "const a = 1;\nconst b = 2;\n", "utf8");

    const orodja = orodjaLine(rootData);
    const uredi = orodja.find((o) => o.definicija.ime === "uredi_kodo")!;
    assert.ok(uredi);

    const izid = await uredi.izvedi(
      {
        pot: testFile,
        vrsta: "zamenjaj",
        staraVsebina: "const b = 2;",
        novaVsebina: "const b = 42;",
      },
      { nalogaId: "t1", signal: new AbortController().signal },
    );

    assert.ok("ok" in izid && izid.ok);
    const nova = await readFile(testFile, "utf8");
    assert.equal(nova, "const a = 1;\nconst b = 42;\n");
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("uredi_kodo: zapis nove datoteke z ustvariMape: true", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-test-uredi-novo-")));
  try {
    const rootData = path.join(baza, "podatki");
    const proj = path.join(baza, "projekt");
    await mkdir(proj, { recursive: true });
    await nastaviDovoljeneMape(rootData, [proj]);

    const testFile = path.join(proj, "podmapa/nova/skripta.py");

    const orodja = orodjaLine(rootData);
    const uredi = orodja.find((o) => o.definicija.ime === "uredi_kodo")!;
    assert.ok(uredi);

    const izid = await uredi.izvedi(
      {
        pot: testFile,
        vrsta: "zapisi",
        novaVsebina: "print('pozdrav iz Line')\n",
        ustvariMape: true,
      },
      { nalogaId: "t2", signal: new AbortController().signal },
    );

    assert.ok("ok" in izid && izid.ok);
    const vsebina = await readFile(testFile, "utf8");
    assert.equal(vsebina, "print('pozdrav iz Line')\n");
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("zazeni_preizkuse: sprejme specificen varni ukaz", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-test-preizkusi-")));
  try {
    const rootData = path.join(baza, "podatki");
    const proj = path.join(baza, "projekt");
    await mkdir(proj, { recursive: true });
    await nastaviDovoljeneMape(rootData, [proj]);

    let zagnanUkaz = "";

    const orodja = orodjaLine(rootData, {
      preizkus: async (_mapa, ukaz) => {
        zagnanUkaz = ukaz;
        return { koda: 0, izpis: "Preizkusi uspesni" };
      },
    });

    const preizkusi = orodja.find((o) => o.definicija.ime === "zazeni_preizkuse")!;
    assert.ok(preizkusi);

    const izid = await preizkusi.izvedi(
      {
        mapa: proj,
        ukaz: "npm run typecheck",
      },
      { nalogaId: "t3", signal: new AbortController().signal },
    );

    assert.ok("ok" in izid && izid.ok);
    assert.equal(zagnanUkaz, "npm run typecheck");
    assert.ok(izid.rezultat.includes("Preizkusi uspesni"));
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("naloga 82: uredi_kodo zamenja dobesedno (nova vsebina z $&, $$, $` in $' se ne razsiri)", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-test-uredi-dolar-")));
  try {
    const rootData = path.join(baza, "podatki");
    const proj = path.join(baza, "projekt");
    await mkdir(proj, { recursive: true });
    await nastaviDovoljeneMape(rootData, [proj]);
    const f = path.join(proj, "skripta.sh");
    await writeFile(f, "echo start\nPID=x\n", "utf8");
    const uredi = orodjaLine(rootData).find((o) => o.definicija.ime === "uredi_kodo")!;
    const nova = "PID=$$; s=\"$&\"; a='$`'; b=\"$'\"";
    const izid = await uredi.izvedi({ pot: f, vrsta: "zamenjaj", staraVsebina: "PID=x", novaVsebina: nova }, { nalogaId: "t82", signal: new AbortController().signal });
    assert.ok("ok" in izid && izid.ok);
    assert.equal(await readFile(f, "utf8"), `echo start\n${nova}\n`);
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});
