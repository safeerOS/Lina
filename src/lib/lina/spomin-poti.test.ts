import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it, test } from "node:test";
import { jeSkrivnost } from "./spomin.ts";

/**
 * Filter skrivnosti je vsak niz z 32+ znaki in stevko imel za kljuc, torej tudi pot do datoteke in spletni naslov. Posledica: Lina si
 * naloge ali pogovora, ki pove, kje je datoteka, ni zapomnila in je urnik s potjo zavrnila kot skrivnost.
 */
const POTI = [
  "/home/uporabnik/Lina-naloge/naredi-tabelo-prihodkov-mxyjk4iy/prihodki.xlsx",
  "/home/uporabnik/Documents/Projekt/2026-09-09/porocila/STANJE-ZDAJ.md",
  "~/Dokumenti/racuni/2026/december/prejeti/dobavitelji",
  "/home/uporabnik/Moji dokumenti/Racuni2026/December12/Dobavitelji/Elektro",
  "/media/uporabnik/disk2/Slike/2026-12-22/Druzina/IMG_20261222_101500.jpg",
  "src/components/lina2/pogovor-potrditve-0264.test.ts",
  "openline/android/app/src/main/kotlin/LinaPogovorPogled2.kt",
  "https://github.com/primer/projekt/releases/tag/v0.2.63-android-samostojna",
  "https://primer.si/novice/kako-narediti-varnostno-kopijo-racunalnika-2026",
  "racun_2026_12_dobavitelj_elektro_sever.pdf",
  "NADALJEVANJE-2026-12-22-porocilo-0264.md",
];

// ponovljivi »nakljucni« bajti: preizkus ne sme pasti enkrat na nekaj tisoc tekov
let stevec = 0;
const bajti = (n: number) => Buffer.concat(Array.from({ length: Math.ceil(n / 32) }, () => createHash("sha256").update(`poti-${stevec++}`).digest())).subarray(0, n);
const med = (od: number, dokler: number) => od + (bajti(4).readUInt32LE() % (dokler - od));
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", MALE = ABC.toLowerCase(), STEVKE = "0123456789";
const iz = (abeceda: string, n: number) => { const b = bajti(n * 2); return Array.from({ length: n }, (_, i) => abeceda[b.readUInt16LE(i * 2) % abeceda.length]).join(""); };
const BESEDE = ["orange", "marble", "velvet", "anchor", "bridge", "garden", "rocket", "silver", "jungle", "castle"];
const KLJUCI: Record<string, () => string> = {
  base64: () => bajti(med(24, 49)).toString("base64"),
  base64url: () => bajti(med(24, 49)).toString("base64url"),
  hex: () => bajti(med(16, 33)).toString("hex"),
  uuid: () => bajti(16).toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-"),
  base32: () => iz(ABC + "234567", med(32, 57)),
  base36: () => iz(MALE + STEVKE, med(32, 57)),
  aws: () => iz(ABC + MALE + STEVKE + "/+", 40),
  zeton24: () => iz(ABC + MALE + STEVKE, med(28, 32)),
  "obnovitvena koda": () => Array.from({ length: 8 }, () => iz(MALE + STEVKE, 4)).join("-"),
  "serijska stevilka": () => Array.from({ length: 7 }, () => iz(ABC + STEVKE, 5)).join("-"),
  "skupine malih crk": () => Array.from({ length: 6 }, () => iz(MALE, med(5, 9)) + iz(STEVKE, 1)).join("-"),
  "skupine velikih crk": () => Array.from({ length: 5 }, () => iz(ABC, med(5, 7)) + iz(STEVKE, 1)).join("-"),
  "geslo iz besed": () => `${Array.from({ length: 5 }, () => BESEDE[med(0, BESEDE.length)]!).join("-")}-${med(1000, 9999)}`,
  "geslo iz zlepljenih besed": () => `${Array.from({ length: 5 }, () => BESEDE[med(0, BESEDE.length)]!.replace(/^./, (c) => c.toUpperCase())).join("")}${med(1000, 9999)}`,
  "v poti": () => `/home/uporabnik/.config/program/${bajti(24).toString("base64url")}`,
  "v naslovu": () => `https://primer.si/ponastavi/${bajti(24).toString("base64url")}`,
};

describe("filter skrivnosti: poti, imena datotek in naslovi niso kljuci", () => {
  it("navadna pot, ime datoteke in naslov se zapomnijo", () => {
    for (const p of POTI) for (const s of [p, `Datoteko sem shranila v ${p}.`]) assert.equal(jeSkrivnost(s), false, s);
  });

  it("mapa Linine naloge se zapomni ob vsakem casu (oznaka na koncu imena je cas, npr. n0gwhnue); kljuc v njej ostane skrivnost", () => {
    const mapa = () => `~/Lina-naloge/naredi-programcek-gorivo-js-ki-izrac-${(1_798_000_000_000 + med(0, 2_000_000_000) * 100).toString(36)}`;
    const zavrnjene = Array.from({ length: 2000 }, mapa).filter((m) => jeSkrivnost(`Program je v ${m}/gorivo.js.`) || jeSkrivnost(`Odprla sem ${m}`));
    assert.deepEqual(zavrnjene, [], `${zavrnjene.length} od 2000`);
    for (const k of [KLJUCI.hex!(), KLJUCI.base64url!(), "qwrtzxcv1"]) for (const m of [`${mapa()}/${k}`, `${mapa()}${k}`]) assert.equal(jeSkrivnost(m), true, m);
  });

  it("nakljucen kljuc ostane skrivnost, tudi v poti ali naslovu", () => {
    for (const [vrsta, nov] of Object.entries(KLJUCI)) {
      const usli = Array.from({ length: 2000 }, nov).filter((k) => /\d/.test(k) && (k.match(/\d/g)?.length ?? 0) >= 4 && !jeSkrivnost(`Zapomni si ${k} za jutri.`));
      assert.deepEqual(usli, [], `${vrsta}: ${usli.length} od 2000`);
    }
  });

  it("nakljucne crke v skupinah tudi v naslovu skoraj nikoli niso videti kot besede", () => {
    const kljuc = () => `https://primer.si/deli/${Array.from({ length: 5 }, () => iz(MALE, med(7, 11)) + iz(STEVKE, 1)).join("-")}`;
    const usli = Array.from({ length: 2000 }, kljuc).filter((k) => !jeSkrivnost(k));
    assert.ok(usli.length < 40, `${usli.length} od 2000, npr. ${usli[0]}`);
  });

  it("redke oblike, ki jih nakljucni vzorec ne zadene", () => {
    for (const k of ["4e09fa0b-760e-4873-abbd-feafbfaabe72", "lakomarinepotaselivaresonamuka12", "PONUDNIK-hk94-aem3-6km5-mti3-lpco-kapu", "shramba-hk9x4-a3m3q-6km5w-obnovitev"])
      for (const b of [k, `https://primer.si/deli/${k}`]) assert.equal(jeSkrivnost(`Zapomni si ${b}`), true, b);
  });

  it("kljuc ob navadni poti ostane skrivnost; dolg niz ne zadrzi Line", () => {
    assert.equal(jeSkrivnost(`${POTI[0]} ${KLJUCI.hex!()}`), true);
    assert.equal(jeSkrivnost("geslo je /home/uporabnik/Dokumenti/racuni/2026/december"), true, "beseda geslo velja naprej");
    const zacetek = performance.now();
    for (const s of ["a".repeat(200_000) + "1", "Ab".repeat(100_000) + "1", "a-1".repeat(70_000), "A1".repeat(100_000), "eyJ-".repeat(20_000), "password=f(".repeat(50_000), "geslo-".repeat(40_000)]) jeSkrivnost(s);
    assert.ok(performance.now() - zacetek < 3000, `${performance.now() - zacetek} ms`);
  });
});

test("spremenljivka okolja z geslom ali kljucem je skrivnost, primarni kljuc tabele ni", () => {
  for (const s of ["DB_PASSWORD=Skrivno1", "export MY_DB_PASS: abc", `STRIPE_KEY_API_KEY="abcdefgh"`, "GH_TOKEN=abc123def456", "db_password=skrivno", "const dbPassword = 'skrivno';", "AWS_SECRET_ACCESS_KEY: abc",
    "GITHUB_TOKEN=abc123def", "NPM_TOKEN: xy12ab34", "DB_TOKEN=abc123", "ENCRYPTION_KEY=abc123xyz", "encryptionKey: 'skrivno'", "DB_PASSWORD=str-Abc123", "DB_PASSWORD=true-horse9", "DB_PASSWORD=moja.macka", "DB_PASSWORD=this.Zq7", "DB_PASSWORD=(Zq7", `userPassword: "Moja macka 7"`]) assert.equal(jeSkrivnost(s), true, s);
  for (const s of ["PRIMARY_KEY = id1", `STORAGE_KEY = "nastavitve-teme-v2"`, "const CACHE_KEY = 'seznam';", "SORT_KEY=name", "MAX_TOKEN: 4000", "MAX_PASS = 3", "process.env.DB_PASSWORD;", "const dbPassword = process.env.DB_PASSWORD;", "dbPassword: string",
    `forgotPassword: "Pozabljeno geslo",`, "oldPassword = passwordField.value", "const accessToken = await getToken();", "const userPassword: z.string().min(8)", "clientSecret={clientSecret}", "API_KEY = process.env.API_KEY", "DB_PASSWORD=$OLD_PASSWORD", "DB_PASSWORD=$(cat /run/geslo)", `STORAGE_KEY = "safeer_v2"`, "showPassword = !showPassword;", "hasPassword: !!user.password,", "resetPassword: '/reset-password',"]) assert.equal(jeSkrivnost(s), false, s);
});

test("druga skrivnost v isti vrstici, poverilnice v naslovu in glava Authorization", () => {
  for (const b of [
    "const db_password = process.env.P; ADMIN_PASSWORD=Xk9mQ2pLz", "type_secret: string, DB_PASSWORD=Xk9mQ2pLz",
    "baza je postgres://app:poletje@db/x", "Authorization: Basic dXNlcjpwYXNz", '"authorization": "Token abcdefgh"',
  ]) assert.equal(jeSkrivnost(b), true, b);
  for (const b of ["https://primer.si:8080/pot@2x.png", "Authorization: Basic ne deluje", "client_secret = settings.CLIENT_SECRET", "http://localhost:3000/a"]) assert.equal(jeSkrivnost(b), false, b);
});

test("sklic ali koda na zacetku ne opravici ostanka: izraz se prebere do konca (zunanji pregled 26. 12. 2026)", () => {
  const T = "Tajna123";
  for (const s of [
    // dobesedni del ob sklicu
    `DB_PASSWORD=\${PREFIX}${T}`, `DB_PASSWORD=\${PREFIX:-}${T}`, `DB_PASSWORD=\${prefix-${T}}`, `DB_PASSWORD=$(true)${T}`, `DB_PASSWORD="\${A}${T}"`, `DB_PASSWORD="\${A} ${T}"`, `DB_PASSWORD="\${A}"${T}`, `DB_PASSWORD="$A"'${T}'`, `DB_PASSWORD="\${A}"$(echo ${T})`, `db_password = """\n${T}\n"""`, `DB_PASSWORD=$A-${T}`, `DB_PASSWORD=\${A:-\${B:-${T}}}`, `DB_PASSWORD=$(echo ${T})`, `db_password: \${A}${T}`,
    // oklepaj, ki se ne zapre, zanikanje brez stikala, dve besedi
    "DB_PASSWORD = (Zq7", "DB_PASSWORD: (Zq7", "DB_PASSWORD: [Zq7m", "DB_PASSWORD: {Zq7m}", "DB_PASSWORD: <Zq7m>x1", "DB_PASSWORD = !Tajna", "DB_PASSWORD: !Tajna", "DB_PASSWORD = !tajna;", "DB_PASSWORD: myPass(123", "DB_PASSWORD = !a.b).c9", 'db_password: "!$%&/()=?"', 'DB_PASSWORD= "moja skrivnost"', '{"db_password": "moja skrivnost"}', '{"db_password": "Moja skrivnost"}',
    // beseda iz kode in za njo geslo, privzeta vrednost ob branju iz okolja
    `db_password = true ${T}`, `db_password = new ${T}`, `db_password = string ${T}`, `const dbPassword = process.env.P ?? "${T}";`, `db_password = os.getenv("DB_PASSWORD", "${T}")`, `db_password = cfg.value ? "${T}" : ""`, `const o = { db_password: { value: "${T}" } };`,
  ]) assert.equal(jeSkrivnost(s), true, s);
  for (const s of [
    "DB_PASSWORD=$OLD_PASSWORD node a.js", 'DB_PASSWORD="$OLD_PASSWORD"', 'DB_PASSWORD="$A"$B node a.js', "DB_PASSWORD=${DB_PASSWORD:-$B}", "DB_PASSWORD=${A}_${B}", "GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}", "DB_PASSWORD=[zakrito]", 'DB_PASSWORD="[zakrito]"', "const env = `ENCRYPTION_KEY=${k}\\nPORT=${v}\\n`;", "db_password: [GESLO]", "POST grant?refresh_token=${enc(d)}&grant_type=refresh_token", "GEMINI_API_KEY=... python a.py",
    "self._access_token = self._download_json(", "const accessToken = (await getToken()).value;", 'const dbPassword = process.env.P ?? "";', "db_password = process.env.P || fallback;", "db_password = os.getenv('DB_PASSWORD')", 'accessToken = createHash("sha256").update(x).digest("hex");', "showPassword = !visible", "const noPassword = !cfg.password", "dbPassword: string | null;",
    "onPassword: (v) => void", "const [apiKey, setApiKey] = useState(\"\");", "clientSecret: this.a.clientSecret ? '***REDACTED***' : undefined,", 'wrongPassword: "Napačno geslo.",', '"Repeat password": "Ponovi geslo",', "db_password: { type: 'string', minLength: 8 },", "client_secret = None", "def f(self, client_secret: str = None):", "getInfo(accessToken: string): Promise<Info>;",
    "Lastnik zeli, da gesla nikoli ne zapisem.", "Nastavitev db_password je v datoteki .env na strezniku.", "Za prijavo uporabi password manager, ne lista na mizi.",
  ]) assert.equal(jeSkrivnost(s), false, s);
});

test("okoljska spremenljivka in nastavitev z nakljucnim geslom iz crk, stevk in locil: neodvisna resnica", () => {
  let seme = 20261226;
  const r = () => ((seme = (Math.imul(seme, 1103515245) + 12345) & 0x7fffffff) >>> 8) / 0x800000;
  const izb = (a: string) => a[Math.floor(r() * a.length)]!;
  const uslo: string[] = [];
  for (let i = 0; i < 20_000; i++) {
    // prvi znak je pogosto oklepaj, klicaj ali dolar: tam se zacne tudi koda
    const g = (r() < 0.6 ? izb("([{<!$/.") : "") + Array.from({ length: 7 + Math.floor(r() * 9) }, () => izb("abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789()[]{}!$%&*+=?.-")).join("") + izb("abcdefgh23456789");
    const s = [`DB_PASSWORD=${g}`, `DB_PASSWORD = ${g}`, `smtp_password: ${g}`, `DB_PASSWORD=\${PREFIX}${g}`, `{"api_token": "${g}"}`][i % 5]!;
    if (!jeSkrivnost(s)) uslo.push(s);
  }
  assert.ok(uslo.length <= 20, `${uslo.length} od 20000: ${uslo.slice(0, 12).join("  |  ")}`);
});
