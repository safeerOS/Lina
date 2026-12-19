import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { najdbeSql, preveriSql } from "./preverba-sql.server.ts";

const mapa = mkdtempSync(path.join(tmpdir(), "lina-sql-"));
after(() => rmSync(mapa, { recursive: true, force: true }));

describe("preverba zapisanega SQL", () => {
  for (const [sql, vzorec] of [
    ["SELECT *\nFROM k\nWHERE mesto = NULL;", /^vrstica 3: primerjava z NULL/],
    [`SELECT ${"a".repeat(90)};\nSELECT a FROM t WHERE b = NULL;`, /^vrstica 2: primerjava z NULL/],
    ["UPDATE k SET a = 1 WHERE b <> null", /primerjava z NULL/],
    ["SELECT kat, SUM(z) FROM n\nWHERE SUM(z) > 5 GROUP BY kat;", /^vrstica 2: WHERE se izvede pred/],
    ["SELECT 1;\n\nDELETE FROM k;", /^vrstica 3: brez WHERE/],
    ["UPDATE k SET a = (SELECT b FROM c WHERE c.i = 1)", /^vrstica 1: brez WHERE/],
    ["SELECT s.ime, n.id FROM s LEFT JOIN n ON n.s = s.id\nWHERE n.stanje = 'ok'", /^vrstica 2: pogoj na n v WHERE/],
    ["SELECT s.ime FROM s LEFT JOIN shema.narocila ON narocila.s = s.id WHERE narocila.x IN (1)", /pogoj na narocila/],
    ["SELECT s.ime, COUNT(*) FROM s LEFT JOIN n ON n.s = s.id GROUP BY s.id", /COUNT\(\*\) pri LEFT JOIN/],
    ["SELECT a\nFROM t\nLIMIT 3 OFFSET 3", /^vrstica 3: OFFSET brez ORDER BY/],
    ["DELETE FROM k\nGO\nSELECT a FROM t WHERE b = 1", /^vrstica 1: brez WHERE/],
    ["WITH a AS (\n  SELECT x FROM t WHERE y = NULL\n)\nSELECT * FROM a", /^vrstica 2: primerjava z NULL/],
    ["SELECT a FROM t\nWHERE a NOT IN (SELECT b FROM c WHERE (d = 1)) AND e IS NOT NULL", /^vrstica 2: ce podpoizvedba vrne tudi NULL/],
  ] as Array<[string, RegExp]>) {
    it(`najde: ${sql.slice(0, 60).replace(/\n/g, " ")}`, () => {
      const n = najdbeSql(sql);
      assert.equal(n.length, 1, n.join(" | "));
      assert.match(n[0], vzorec);
    });
  }

  it("povprecje razmerij po vrsticah", () => {
    for (const sql of ["SELECT AVG((r.promet - r.strosek) / r.promet) FROM r", "SELECT AVG(100.0 * dobicek / NULLIF(promet, 0)) FROM r", "SELECT regija, ROUND(AVG(dobicek/promet), 1) FROM r GROUP BY regija"])
      assert.match(najdbeSql(sql).join(), /^vrstica 1: povprecje razmerij/, sql);
  });

  it("pravilne poizvedbe nimajo opomb", () => {
    for (const sql of [
      "SELECT AVG(cena / 100), AVG(1.0 / 3), AVG(1.0 / cena), AVG(popust), 100.0 * SUM(promet - strosek) / SUM(promet), AVG(a) / AVG(b) FROM r",
      "UPDATE k SET a = NULL, b = CASE WHEN c > 1 THEN 1 END, d = NULL WHERE id = 1",
      "INSERT INTO k (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET b = NULL",
      "INSERT INTO k (a) VALUES (1) ON DUPLICATE KEY UPDATE b = NULL",
      "SELECT * FROM n WHERE z > (SELECT AVG(z) FROM n WHERE s = 'a') ORDER BY z",
      "SELECT COUNT(*) FILTER (WHERE a = 1), SUM(b) FROM n",
      "SELECT kat, SUM(z) FROM n WHERE s = 1 GROUP BY kat HAVING SUM(z) > 5",
      "SELECT s.ime FROM s LEFT JOIN n ON n.s = s.id WHERE n.id IS NULL",
      "SELECT s.ime FROM s LEFT JOIN n ON n.s = s.id WHERE s.mesto = 'Celje'",
      "SELECT s.ime FROM s LEFT JOIN n ON n.s = s.id WHERE n.x = 1 OR s.y = 2",
      "SELECT s.ime, COUNT(n.id) FROM s LEFT JOIN n ON n.s = s.id GROUP BY s.id",
      "-- DELETE FROM k\n/* WHERE a = NULL */ SELECT 'DELETE FROM k; WHERE a = NULL', \"a = NULL\" FROM k WHERE b = 'it''s'",
      "CREATE TABLE a (b INT DEFAULT NULL REFERENCES c(d) ON DELETE CASCADE)",
      "CREATE FUNCTION f() RETURNS void AS $$ BEGIN DELETE FROM k; END $$ LANGUAGE plpgsql",
      // oblike vsakdanjih porocil (delez, osip, kohorte, tekoce vsote); poizvedbe so nase
      "SELECT ROUND(100.0 * SUM(stanje = 'preklic') / COUNT(*), 1) AS delez FROM racuni WHERE leto <> 2024",
      "SELECT COUNT(*) FROM racuni r LEFT JOIN placila p USING (racun) WHERE r.stanje = 'poslan' AND p.racun IS NULL",
      "SELECT tip, COUNT(*) FROM (SELECT CASE WHEN n = 1 THEN 'nov' ELSE 'stalen' END tip FROM (SELECT stranka, COUNT(*) n FROM racuni GROUP BY stranka)) GROUP BY tip",
      "SELECT COUNT(*) FROM (SELECT stranka FROM racuni GROUP BY stranka HAVING MAX(dan) < date('2026-06-30', '-120 days'))",
      "SELECT a FROM t WHERE a NOT IN (SELECT b FROM c WHERE b IS NOT NULL) OR a NOT IN (1, 2)",
      "SELECT ime FROM osebe o WHERE placa > (SELECT AVG(placa) FROM osebe WHERE oddelek = o.oddelek) AND naziv NOT LIKE 'Vodja%'",
      "WITH RECURSIVE m(d) AS (SELECT '2026-01-01' UNION ALL SELECT date(d, '+1 month') FROM m WHERE d < '2026-06-01') SELECT m.d, COUNT(r.id) FROM m LEFT JOIN racuni r ON r.mesec = m.d GROUP BY m.d",
      "WITH f AS (SELECT s, MIN(dan) c FROM r GROUP BY s) SELECT c, COUNT(*), SUM(EXISTS (SELECT 1 FROM r o WHERE o.s = f.s AND o.dan > c)) FROM f GROUP BY c",
      "SELECT mes, z, AVG(z) OVER (ORDER BY mes ROWS 2 PRECEDING), z - LAG(z) OVER w FROM (SELECT mes, SUM(x) z FROM r GROUP BY mes) WINDOW w AS (ORDER BY mes) ORDER BY mes",
      "SELECT a.izd, b.izd, COUNT(*) FROM post a JOIN post b ON a.r = b.r AND a.izd < b.izd GROUP BY a.izd, b.izd",
      "EXEC porocilo @od = NULL",
      "SELECT 1 FROM t WHERE a=1\nGO\nCREATE PROCEDURE p @a INT = NULL AS SELECT 1",
      "SELECT 1 FROM t WHERE a=1\nDECLARE @x INT = NULL",
      "SELECT a FROM t WHERE a=1\nSELECT SUM(b) FROM u",
      "SELECT d.ime, COUNT(*) FROM racuni o LEFT JOIN sifrant d ON d.id = o.sifra GROUP BY d.ime",
      "SELECT o.sifra, COUNT(*) FROM racuni o LEFT JOIN sifrant d ON d.id = o.sifra GROUP BY o.sifra",
      "SELECT a.id, COUNT(*) FROM a LEFT JOIN b ON a.id = b.id GROUP BY a.id",
      "SELECT stanje, COUNT(*) FROM s LEFT JOIN n ON n.s = s.id GROUP BY stanje",
      "SELECT s.mesto, n.stanje, COUNT(*) FROM s LEFT JOIN n ON n.s = s.id GROUP BY s.mesto, n.stanje",
      "SELECT a.id FROM a LEFT JOIN b ON b.a = a.id LEFT JOIN c ON c.b = b.id WHERE c.id IS NULL AND b.x = 1",
      "SELECT a FROM t ORDER BY a LIMIT 3 OFFSET 3",
      "SELECT x FROM UNNEST(y) WITH OFFSET WHERE x > 1",
      "",
    ]) assert.deepEqual(najdbeSql(sql), [], sql);
  });

  it("datoteka: opomba, meja velikosti in branje, ki ne uspe", async () => {
    const pot = path.join(mapa, "a b.sql");
    writeFileSync(pot, "DELETE FROM k;");
    assert.match(await preveriSql(pot), /^\nPREVERBA SQL .*\nvrstica 1: brez WHERE/);
    writeFileSync(pot, "SELECT 1;");
    assert.equal(await preveriSql(pot), "");
    writeFileSync(pot, "a".repeat(50_001));
    assert.match(await preveriSql(pot), /prevelika/);
    assert.match(await preveriSql(path.join(mapa, "ni.sql")), /ni bila izvedena/);
  });

  it("velika neugodna datoteka ne ustavi Line", () => {
    const t0 = performance.now();
    for (const s of ["(SELECT ".repeat(20_000), "(".repeat(200_000), "= NULL ".repeat(28_000), "WHERE a=1 ".repeat(20_000), "LEFT JOIN a ".repeat(16_000), "UPDATE a ".repeat(22_000), "WHERE\n" + "a=NULL\n".repeat(7_000), "[a ".repeat(16_000), "SET WHERE ON ".repeat(1_000) + "= NULL ".repeat(5_000), "OFFSET ".repeat(7_000), "AVG(a ".repeat(8_000), "AVG(" + "a/".repeat(24_000), "(SELECT 1 ".repeat(4_500) + ")".repeat(4_500)]) najdbeSql(s.slice(0, 50_000));
    assert.ok(performance.now() - t0 < 4_000, `${performance.now() - t0} ms`);
  });
});
