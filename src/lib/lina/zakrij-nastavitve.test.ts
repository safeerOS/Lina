/**
 * Zakrivanje skrivnosti v datotekah, ki jih bere Lina v Zedu (lastnik 26. 12. 2026: »sprejeta omejitev« ni izid).
 * Vsi preizkusi gredo skozi zakriteVrstice ali celo verigo do modela, da na stari kodi padejo na trditvi. Vse vrednosti so izmisljene.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { filtrirajIzhod } from "./izhodni-filter.ts";
import { modelAcp } from "./zed-acp.server.ts";
import { zakrijUkaze } from "./zakrij-nastavitve.ts";
import { zakrijIzsek, zakriteVrstice } from "./zed-acp.ts";

const z = (b: string, ime = "") => zakriteVrstice(b, ime).join("\n");
/** Izmisljen nakljucen niz; sestavljen, da ga pregled skrivnosti v repozitoriju ne steje za pravega. */
const D = ["Zq7mTv9x", "Kp2LsD8f"].join("");

/** Pari, ki si nasprotujejo: isto ali podobno ime, enkrat skrivnost in enkrat navadna nastavitev. */
const ZAKRIJ: Array<[string, string, string?]> = [
  // stavek z besedo »geslo« je napis samo pod imenom stikala (forgotPassword), sicer je geslo
  ["a.json", '{"db_password": "Moje geslo zelenazaba"}'],
  // A: imena, ki jih seznam ni poznal; dolga vrednost in navadna beseda
  ...["passwords", "tokens", "APP_KEY", "SECRET_KEY_BASE", "jwt_key", "passcode", "psk", "salt", "auth", "DB_PASSWORD_PROD", "token2", "userToken", "wifi-psk", "GESLO_BAZE", "session_key", "adminPwd", "tajni.passphrase.x"].flatMap((k): Array<[string, string]> =>
    [D, "zelenazaba", "zelena-zaba", "moje staro ime 7", "Zelena zaba"].flatMap((v): Array<[string, string]> => [["a.yml", `${k}: ${v}`], ["a.json", `{"${k}": "${v}"}`], ["a.toml", `${k} = "${v}"`], ["a.env", `${k}=${v}`], ["a.ini", `${k} = ${v}`]])),
  // A: pari name/value v obeh vrstnih redih
  ["a.yml", "env:\n  - name: DB_PASSWORD\n    value: zelenazaba"], ["a.yml", "env:\n  - value: zelenazaba\n    name: DB_PASSWORD"], ["a.yml", `env:\n  - name: DB_PASSWORD\n    # opomba\n\n    value: "zelena zaba"`],
  ["a.json", '{"environment": [{"name": "LOG", "value": "debug"}, {"name": "API_TOKEN", "value": "zelenazaba"}]}'], ["a.json", '[{"Value": "zelenazaba", "Key": "DbPassword"}]'], ["a.toml", '[[env]]\nname = "DB_PASSWORD"\nvalue = "zelenazaba"'],
  ["web.config", '<appSettings><add key="DbPassword" value="zelenazaba" /></appSettings>'], ["app.config", '<add value="zelenazaba"\n     key="ApiToken"/>'], ["web.config", '<add name="x" connectionString="Server=a;User Id=ana;Password=zelena zaba;Pooling=true"/>'],
  ["app.config", '<setting name="DbPassword" serializeAs="String">\n  <value>zelenazaba</value>\n</setting>'], ["settings.xml", "<server><id>x</id><password>zelenazaba</password></server>"], ["a.xml", "<password>\n  <![CDATA[zelenazaba]]>\n</password>"],
  ["a.xml", "<property><name>db.password</name><value>zelenazaba</value></property>"], ["a.plist", "<dict><key>Ime</key><string>x</string><key>Password</key><string>zelenazaba</string></dict>"], ["web.config", '<!-- <add key="DbPassword" value="zelenazaba"/> -->'],
  ["AndroidManifest.xml", '<application><meta-data android:name="com.a.API_KEY" android:value="zelenazaba"/></application>'], ["appsettings.json", '{"Jwt": {"Key": "zelenazaba", "Issuer": "a.si"}}'], ["appsettings.json", '{"Encryption": {"Issuer": "a.si", "Key": "zelena zaba"}}'],
  // A: sidro, oznaka, prazna vrstica, komentar, naslednja vrstica
  ...["&geslo zelenazaba", "!!str zelenazaba", "&a !!str 'zelena zaba'", "\n\n    zelenazaba", "\n    # opomba\n    zelenazaba", "# opomba\n\n    # se ena\n    zelenazaba", "&a\n    zelenazaba", "zelena\n    zaba7x", "|\n\n    zelenazaba\n\n    zaba", "&a |\n    zelenazaba", '"zelena\n    zaba7x"', "#zelenazaba"].map((v): [string, string] => ["a.yml", `x:\n  db_password: ${v}\n  host: h`]),
  ["a.json", '{"db_password":\n    "zelenazaba"}'], ["a.json", '{\n  "db_password"\n  :\n  "zelenazaba"\n}'], ["a.jsonc", '{"db_password": // opomba\n  "zelenazaba"}'], ["a.toml", 'db_password = """\nzelenazaba"""'], ["a.toml", "db_password = '''\nzelena\nzaba7x\n'''"], ["a.toml", 'tokens = [\n  "zelenazaba", # prvi\n  "zaba7x",\n]'],
  ["a.ini", "db_password = zelena\n  zaba7x\nhost = h"], ["a.properties", "db.password=zelena\\\nzaba7x\nhost=h"], ["a.env", 'DB_PASSWORD="zelena\nzaba7x\nstaro"\nHOST=h'],
  ["a.yml", "encryption_keys:\n  - zelenazaba"], ["a.json", '{"signingKeys": ["zelenazaba"]}'],
  // skrivno ime nad vrednostjo
  ["a.yml", "passwords:\n  - zelenazaba\n  - zaba7x"], ["a.yml", "passwords:\n- zelenazaba"], ["a.yml", "tokens:\n  ana: zelenazaba"], ["a.yml", "passwords:\n  - baza: zelenazaba\n    id: 1"], ["a.yml", "secrets:\n  - name: baza\n    value: zelenazaba"], ["a.json", '{"tokens": {"ana": "zelenazaba"}}'], ["a.json", '{"db_password": {"value": "zelenazaba"}}'], ["a.ini", "[tokens]\nana = zelenazaba"],
  ["a.yml", "kind: Secret\nstringData:\n  ana: zelenazaba"], ["a.yml", "kind: Secret\ndata:\n  ana: emFiYQ==\n"], ["a.yml", "kind: ConfigMap\ndata:\n  app.properties: |\n    db.password=zelenazaba\n    host=h"],
  // ostanek pri vec besedah, zakomentirana vrstica, ime s presledkom, stikalo v nizu, stevilka
  ["a.yml", "db_password: zelena zaba skace 7"], ["a.env", "DB_PASSWORD=zelena zaba"], ["a.env", "# DB_PASSWORD=zelenazaba"], ["a.yml", "  # db_password: zelenazaba"], ["a.yml", "# db_password: |\n#   zelena zaba\n#   staro zaba\n# host: h"], ["a.yml", "# tokens:\n#   - zelenazaba\n#   - zelena zaba"], ["a.json", '// "db_password": "zelenazaba",'], ["a.ini", "Db Password = zelenazaba"], ["redis.conf", "requirepass zelenazaba"],
  ["a.json", '{"start": "node a.js --db-password=zelenazaba"}'], ["a.yml", 'command: ["a", "--token=zelenazaba"]'], ["a.yml", "db_password: 481516"], ["a.yml", "db_password: 4815162342"], ["a.yml", "url: https://a.si/x?token=zelenazaba&y=1"], ["a.yml", "db_password: !vault zelenazaba"], ["a.yml", "db_password: $(echo zelenazaba)"], ["a.yml", "db_password: ${A}zelenazaba"], ["a.yml", "db_password: ${a-zelenazaba}"], ["a.yml", "db_password: !Zelenazaba"], ["a.yml", "db_password: |\n  moj: zelenazaba\n  host: h"],
  ["a.yml", "- db_password: zelenazaba\n  host: h"], ["a.yml", "{db_password: zelenazaba, host: h}"], ["a.yml", "db_password: >-\r\n  zelenazaba\r\nhost: h"], ["a.properties", "db.password:zelenazaba"], ["a.yml", "secret: zelena-zaba"], ["a.yml", "mongo: mongodb://ana:zelenazaba@h/x"],
  // nakljucen niz ne glede na ime in mesto
  ...["vrednost", "x", "id", "data", "opomba", "podpis"].flatMap((k): Array<[string, string]> => [["a.yml", `${k}: ${D}`], ["a.json", `{"${k}": "${D}"}`], ["a.xml", `<${k}>${D}</${k}>`], ["a.env", `${k.toUpperCase()}=${D}`], ["a.yml", `${k}:\n  - &a ${D}`], ["a.toml", `${k} = [\n  "${D}",\n]`]]),
  ["a.yml", `x: "Zq7!mT$v9,xK;p2L"`], ["a.yml", "x: zq7m-tv9x-kp2l-sd8f"], ["a.yml", `url: https://hooks.primer.si/services/T0/${D}`], ["a.yml", `run: node a.js ${D}`], ["a.yml", `${D}: x`], ["a.yml", `# ${D}`], ["a.yml", "x: 9f86d081884c7d659a2feaa0c55ad015"], ["a.yml", "x: bG96aW5rYSBqZSBza3JpdGE="],
];
/** Te vrstice Lina mora videti in jih sme spremeniti. */
const PUSTI: Array<[string, string]> = [
  // B
  ["a.yml", "secret: ime-skrivnosti"], ["a.json", '{"dependencies": {"jsonwebtoken": "^9", "passport": "~0.7", "js-tokens": ">=4 <10", "keytar": "7.x", "csrf-token": "latest", "minipass": "^7.1.2", "tiktoken": "1.0.21-beta.1"}}'], ["a.yml", "lowpass: auto\nhighpass: 440\nbypass: vedno\ncompass: north"], ["a.json", '{"credentials": "**/*"}'], ["a.json", '{"credentials": "include"}'],
  ["a.json", '{"no-reserved-keys": ["quote-props"], "visitorKeys": "body"}'],
  // imena o skrivnosti, ne skrivnost
  ["a.yml", "- uses: actions/cache@v4\n  with:\n    path: ~/.npm\n    key: npm-odvisnosti\ntls:\n  key: /etc/ssl/a.key"], ["AndroidManifest.xml", '<application android:label="@string/ime"><meta-data android:name="com.a.TEMA" android:value="temna"/></application>'],
  ["a.yml", "token_url: https://primer.si/oauth/token\ntoken_ttl: 3600\npassword_min_length: 12\nsecretName: spletna-potrdila\ntokenizer: gemma\nauth_mode: basic\nauth: none\nkeyboard: sl\nauthor: Ana Novak\nmax_tokens: 128000\ntokens: 4096\npasswordless: true\nuse_secret: true"],
  ["a.yml", "password_file: /run/secrets/baza\nssl_certificate_key: /etc/ssl/a.key\nprivate_key: ./kljuci/a.pem\nsecret: ${{ secrets.BAZA }}\ntoken: $TOKEN\napi_key: ${API_KEY}\nsmtp_pwd: '{{ .Values.geslo }}'\ndb_password: !Ref Geslo\ndb_token: *zeton\ndb_secret: !secret wifi"],
  ["a.json", '{"key": "ime-tipke", "cache_key": "npm-odvisnosti", "primaryKey": "id", "resetPassword": "Ponastavi svoje geslo", "token": {"type": "x"}, "secret": "", "dbPassword": null}'], ["a.yml", "- name: LOG_LEVEL\n  value: debug\n- name: DB_PASSWORD\n  valueFrom:\n    secretKeyRef:\n      name: skrivnosti-baze\n      key: password"],
  ["a.yml", "secrets:\n  baza:\n    file: ./geslo.txt\n  drugo:\n    external: true\nservices:\n  web:\n    secrets:\n      - geslo_baze\n      - source: geslo_baze\n        target: baza\n        gid: skupina"], ["a.yml", "secrets: inherit\npermissions:\n  id-token: write"], ["jeziki/sl.json", '{"passwordLabel": "Geslo", "passwordShort": "Geslo mora imeti vsaj 8 znakov.", "token": "Žeton"}'], ["app/src/main/res/values/strings.xml", '<string name="geslo">Geslo</string>\n<string name="token_opis">Vnesi žeton (dobiš ga v nastavitvah).</string>'],
  ["a.yml", "# token:\n# glej navodila za namestitev\nx: 1"], ["a.yml", "- token: ${A}\n  navadno besedilo\n- x: 1"], ["a.toml", '# api_key = ""\nx = 1 # opomba\n# konec'], ["a.xml", "<x>\n<adminPwd2></adminPwd2>\n</x>"],
  ["nginx.conf", "server {\n  ssl_certificate_key /etc/ssl/a.key;\n  gzip on;\n  include /etc/nginx/mime.types;\n}"],
  // navadne vrednosti pod nevtralnim imenom
  ["a.yml", "image: ghcr.io/primer/spletna-stran:1.24.3-alpine\nuses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683\nruns-on: ubuntu-24.04\nplatform: linux/arm64/v8\ncron: '17 3 * * 1-5'\nbarva: '#1a2b3c'\ncas: 2026-12-26T10:30:00Z\nnode: 22.x\ndigest: sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08\nposta: ana.novak@primer.si\nport: '8080:80'\ntarget: x86_64-unknown-linux-gnu\npomnilnik: 512Mi"],
  ["package-lock.json", '{"node_modules/a": {"version": "4.0.0", "resolved": "https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz", "integrity": "sha512-RdJUflcE3cUzKiMqQgsCu06FPu9UdIJO0beYbPhHN4k6apgJtifcoCtT9bcxOpYBtpD2kCM6Sbzg4CausW/PKQ=="}}'],
  ["a.json", '{"scripts": {"build": "tsc -b && vite build --mode produkcija", "test": "node --test \\"src/**/*.test.ts\\""}, "exports": {"./x": "./dist/es2022/x.mjs"}}'], ["a.yml", "tenant_id: 3f2504e0-4f89-41d3-9a0c-0305e82c3301"],
  // odtis vsebine: pove ga ime ali pot datoteke pred njim
  ["a.json", `{"checksum": "${"9f86d081".repeat(8)}", "ODTIS_KLJUCA": "${"9f86d081".repeat(5)}", "src/a.ts": "${"9f86d081".repeat(8)}"}`],
  ["a.toml", '[tool.ruff]\nline-length = 120\nselect = ["E4", "F401", "UP007"]\ntarget-version = "py312"'], ["a.yml", "run: |\n  npm ci\n  if [ -n \"$TOKEN\" ]; then echo ok; fi\n  export PATH=$HOME/bin:$PATH"],
];

test("nastavitve: skrivnost se zakrije v vsaki obliki zapisa, sosednje nastavitve in stevilo vrstic ostanejo", () => {
  const uslo: string[] = [];
  for (const [ime, b] of ZAKRIJ) for (const konec of ["\n", "\r\n"]) {
    const prej = b.replace(/\r?\n/g, konec);
    const potem = z(prej, ime);
    // nobena beseda ali kos skrivnosti ne sme ostati; »zelena« je v vseh besednih skrivnostih teh primerov
    if (/zelen|zaba|staro|skace|481516|Zq7|zq7|kp2|Kp2|v9,x|K;p|9f86|bG96|emFi/i.test(potem) || potem.split("\n").length !== prej.split("\n").length) uslo.push(`${ime} ${JSON.stringify(prej)} => ${JSON.stringify(potem)}`);
  }
  assert.deepEqual([uslo.length, uslo.slice(0, 12)], [0, []]);
  // v JSON prelom vrstice nic ne pomeni: zakrita je samo vrednost, zgradba ostane
  assert.equal(z('{"db_password"\n: "zelenazaba", "port": 80}', "a.json"), '{"db_password"\n: "[zakrito]", "port": 80}');
  // odmev v ukazu dobi eno oznako
  assert.equal(z("DB_PASSWORD=$(echo zelenazaba) node a.js", "a.sh"), "DB_PASSWORD=$(echo [zakrito]) node a.js");
});

test("nastavitve: navadna vrednost ostane, da jo Lina vidi in sme spremeniti", () => {
  const zakrito: string[] = [];
  for (const [ime, b] of PUSTI) for (const konec of ["\n", "\r\n"]) {
    const prej = b.replaceAll("\n", konec);
    if (z(prej, ime) !== prej) zakrito.push(...z(prej, ime).split("\n").filter((v, i) => v !== prej.split("\n")[i]).map((v) => `${ime} ${v}`));
  }
  assert.deepEqual(zakrito, []);
});

/** Geslo brez imena ob sebi: pove ga ukaz. Velja v vsaki datoteki. */
const UKAZI: string[] = [
  "curl -u ana:zelenazaba https://a.si", "curl -uana:zelenazaba https://a.si", "curl -s --user=ana:zelenazaba https://a.si", `curl --user "ana:zelena zaba" https://a.si`, "curl -u 'ana:zelena:zaba;x' https://a.si", "curl https://a.si \\\n  --proxy-user ana:zelenazaba", `subprocess.run(["curl", "-u", "ana:zelenazaba", url])`, "wget --user ana --password zelenazaba7 https://a.si",
  "mysql -u root -pzelenazaba baza", "mysqldump -p'zelena zaba' baza > a.sql", `mysql -h h -p"zelenazaba" -e 'select 1'`, "mariadb --password=zelenazaba", "redis-cli -h h -a zelenazaba ping", "sshpass -p zelenazaba ssh ana@h", "docker login -u ana -p zelenazaba ghcr.io", "mongosh -u ana -p 'zelena zaba' h",
  "DB_PASSWORD=${A}zelenazaba", 'DB_PASSWORD="${A:-}zelenazaba"', "DB_PASSWORD=${a-zelenazaba}", "DB_PASSWORD=$(true)zelenazaba", 'DB_PASSWORD="${A} zelenazaba"', "DB_PASSWORD=$(cat /run/geslo)zelenazaba",
  "DB_PASSWORD=$(echo zelenazaba)", `export DB_PASSWORD="$(echo 'zelena zaba' | tr -d x)"`, "GESLO=`echo zelenazaba`", "echo zelenazaba | docker login --password-stdin -u ana", `echo "ana:zelenazaba" | sudo chpasswd`, "echo 'zelena zaba' | sudo -S ls", "printf '%s' zelenazaba | gh auth login --password-stdin", "PGPASSWORD=zelenazaba psql -h h",
  "machine a.si login ana password zelenazaba", "machine a.si\n  login ana\n  password zelenazaba\n", "default login ana password zelenazaba", "node a.js --db-password zelenazaba7", `run(["a", "--api-token", "zelenazaba7"])`,
];
/** Enaka stikala v drugem pomenu, sklici in navodila. */
const NISO_GESLA: string[] = [
  "docker run -p3306:3306 mysql:8", "docker run -u 1000:1000 -p 8080:80 -e A=b curl/curl", "sudo -u ana ls", "mysql -u root -p baza", 'curl -u "$U:$P" https://a.si', "curl -u ${U}:${P} https://a.si", "curl -u <uporabnik>:<zeton> https://a.si", 'X=$(echo $GESLO)', "DB_PASSWORD=$(cat /run/secrets/baza)", "DB_PASSWORD=${A:-$B} node a.js", "const env = `ENCRYPTION_KEY=${k.x}\\nPORT=${v}\\n`;", "docker run --name mongo -p 27017:27017 mongo", "VERSION=$(echo 1.2.3)",
  "echo ok | tee a.log", "echo $GESLO | docker login --password-stdin", "mkdir -p /a/b && mysql -h h baza", "python -u a.py", "git push -u origin main", "machine learning and password hygiene", "gh auth login --with-token < zeton.txt", "node a.js --token TOKEN", "curl https://a.si/x:y -o a", "docker login -u ana --password-stdin ghcr.io", "kubectl create secret generic a --from-file=b", `add("--zeton", "--token", default=None, help="x")`, `gpg(["--export-secret-keys", d.odtis])`, "blkid --match-token LABEL=DOM",
];

test("ukazi: geslo v stikalu, cevi, odmevu in netrc se zakrije v vsaki datoteki; vrata, uporabnik in sklic ostanejo", () => {
  const napak: string[] = [];
  for (const ime of ["a.sh", "README.md", "a.py", "", "Dockerfile"]) for (const konec of ["\n", "\r\n"]) {
    for (const b of UKAZI) {
      const potem = z(b.replaceAll("\n", konec), ime);
      if (/zelen|zaba/.test(potem) || potem.split("\n").length !== b.split("\n").length) napak.push(`${ime} UHAJA ${potem}`);
    }
    for (const b of NISO_GESLA) if (z(b, ime) !== b) napak.push(`${ime} ODVEC ${b} => ${z(b, ime)}`);
  }
  assert.deepEqual([...new Set(napak)], []);
});

/** Vse, kar vidi model: zakrivanje po datoteki, se enkrat celo sporocilo (modelAcp) in izhodni filter v callProvider. */
async function doModela(besedilo: string): Promise<string[]> {
  const videl: string[] = [];
  const s = new AbortController().signal;
  await modelAcp("/ni", { ponudnik: async (_n, b) => (videl.push(filtrirajIzhod(b, { vsebinaKlica: false }).besedilo), { ok: true, text: "x", odrezano: false }), svetovalec: async () => null, svetovalciPrvi: async () => false })("sistem", besedilo, s);
  await modelAcp("/ni", { ponudnik: async () => null, svetovalec: async (_n, b) => (videl.push(b), { ok: true, besedilo: "x" } as never), svetovalciPrvi: async () => true })("sistem", besedilo, s);
  return videl;
}

test("koda in cela veriga do modela: ime kljuca in naslov iz predlog ostaneta, privzeto geslo ne; oznaka ob ponovnem prehodu ne raste", async () => {
  const ostane: Array<[string, string]> = [
    ["a.ts", 'const secretKey = "session-key-v2";'], ["a.ts", "const u = `redis://:${cfg?.password}@h`;"], ["a.ts", "const u = `redis://:${a}${b}@h`;"], ["a.ts", "const u = `postgres://${u}:${b}@h/x`;"], ["a.py", 'url = f"redis://:${geslo}@{host}"'],
    ...PUSTI,
  ];
  const napak: string[] = [];
  for (const [ime, b] of ostane) {
    const prvic = z(b, ime);
    if (prvic !== b) napak.push(`${ime} datoteka: ${prvic}`);
    // e-posto ponudniku zakrije skupni filter in jo v odgovoru vrne; to ni stvar tega pravila
    for (const v of await doModela(prvic)) if (v.replace("[E-POSTA-1]", "ana.novak@primer.si") !== b) napak.push(`${ime} model: ${v}`);
  }
  for (const [ime, b] of [...ZAKRIJ, ["a.ts", 'const u = "redis://:${X:-zelenazaba}@h";'], ["a.ts", 'const u = "redis://:${X:?zelenazaba}@h";'], ["a.ts", 'const u = "redis://:${X}zelenazaba@h";'], ["a.ts", 'const secretKey = "zelenazaba-v2x9";']] as Array<[string, string]>) {
    const prvic = z(b, ime);
    for (const v of await doModela(prvic)) if (v !== prvic || /zelen|zaba7x|Zq7mTv/.test(v)) napak.push(`${ime} ${JSON.stringify(b)}: ${JSON.stringify(prvic)} => ${JSON.stringify(v)}`);
  }
  assert.deepEqual([napak.length, napak.slice(0, 12)], [0, []]);
});

test("izsek: vrednost brez vidnega imena se zakrije, z nevtralnim imenom ostane; telo kljuca nosi svojo oznako", () => {
  assert.equal(zakrijIzsek("  value: zelenazaba", "a.yml"), "  value: [zakrito]");
  assert.equal(zakrijIzsek("- name: LOG_LEVEL\n  value: debug", "a.yml"), "- name: LOG_LEVEL\n  value: debug");
  assert.equal(z("  value: debug", "a.yml"), "  value: debug");
});

// ---- lastnosti: resnico pozna generator, ne pregledovalnik; tu ni nobenega uvoza njegovih pravil ----

type Vnos = { k: string; v: string; tajno: boolean };
const mulberry = (seme: number) => () => {
  seme = (seme + 0x6d2b79f5) | 0;
  let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function generator(seme: number) {
  const r = mulberry(seme);
  const izb = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const niz = (abeceda: string, n: number) => Array.from({ length: n }, () => izb([...abeceda])).join("");
  const VELIKE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const zlozi = (deli: string[]) => izb([(d: string[]) => d.join("_"), (d: string[]) => d.join("-"), (d: string[]) => d.join("."), (d: string[]) => d.map((x, i) => (i ? x[0]!.toUpperCase() + x.slice(1) : x)).join(""), (d: string[]) => d.join("_").toUpperCase()])(deli.filter(Boolean).flatMap((d) => d.split("_")));
  const skrivnoIme = () => zlozi([izb(["", "db", "smtp", "moj", "admin", "test", "stripe"]), izb(["password", "geslo", "token", "secret", "api_key", "private_key", "passphrase", "client_secret", "access_token", "credentials", "psk", "salt", "passcode", "encryption_key", "pwd"]), izb(["", "", "prod", "2", "old", "staging", "primary", "backup"])]);
  const nakljucna = () => izb([() => niz(VELIKE + VELIKE.toLowerCase() + "0123456789", 32 + Math.floor(r() * 20)), () => niz("0123456789abcdef", izb([32, 40, 64])), () => `${niz(VELIKE + VELIKE.toLowerCase() + "0123456789+/", 43)}=`, () => niz(`${VELIKE.toLowerCase()}0123456789`, 32), () => `${niz(VELIKE.toLowerCase(), 4)}_${niz(`${VELIKE}0123456789`, 32)}`])();
  const besedna = () => {
    const b = () => izb(["zelena", "poletje", "oblak", "jesen", "kamen", "ptica", "gozdna", "mavrica"]);
    return izb([() => b() + b(), () => `${b()}-${b()}`, () => `${b()} ${b()} ${b()}`, () => `${b()}${1 + Math.floor(r() * 9998)}`, () => b(), () => `${b()[0]!.toUpperCase()}${b()}!`])();
  };
  const NEVTRALNA: Array<[string[], () => string]> = [
    [["host", "streznik", "baza_host"], () => izb(["localhost", "db.primer.si", "192.168.1.20"])], [["port", "max_connections", "timeout_ms"], () => String(1 + Math.floor(r() * 65000))], [["log_level", "nacin", "okolje"], () => izb(["debug", "info", "produkcija", "razvoj"])],
    [["opis", "naslov_strani"], () => izb(["Spletna stran drustva", "Urnik in prijave"])], [["image", "slika"], () => `ghcr.io/primer/stran:${1 + Math.floor(r() * 9)}.${Math.floor(r() * 30)}.1`], [["url", "token_url", "api_endpoint"], () => "https://primer.si/api/v2/seznam"],
    [["pot", "password_file", "ssl_key_path"], () => izb(["/var/lib/stran/podatki", "/run/secrets/baza"])], [["verzija", "version"], () => `${Math.floor(r() * 20)}.${Math.floor(r() * 20)}.${Math.floor(r() * 9)}`], [["cache_key", "primary_key"], () => izb(["npm-odvisnosti", "id"])], [["jezik", "tema"], () => izb(["sl", "temna"])], [["token_ttl", "password_min_length"], () => String(Math.floor(r() * 9000))],
  ];
  const vnos = (): Vnos => {
    const x = r();
    if (x < 0.25) return { k: skrivnoIme(), v: nakljucna(), tajno: true };
    if (x < 0.5) return { k: skrivnoIme(), v: besedna(), tajno: true };
    const [imena, v] = izb(NEVTRALNA);
    return x < 0.65 ? { k: izb(["vrednost", "podpis", "opomba", "podatek", "x"]), v: nakljucna(), tajno: true } : { k: izb(imena), v: v(), tajno: false };
  };
  const vNarekovajih = (v: string) => izb([`"${v}"`, `'${v}'`]);
  const oblike: Record<string, (v: Vnos) => string> = {
    "a.yml": ({ k, v }) => izb([() => `${k}: ${v}`, () => `${k}: ${vNarekovajih(v)}`, () => `${k}: &s${Math.floor(r() * 9)} ${v}`, () => `${k}: !!str ${vNarekovajih(v)}`, () => `${k}:\n  ${v}`, () => `${k}:\n\n  # opomba\n  ${v}`, () => `${k}: |\n  ${v}`, () => `${k}: >-\n\n  ${v}`, () => `- name: ${k}\n  value: ${vNarekovajih(v)}`, () => `- value: ${v}\n  name: ${k}`, () => `skupina: {${k}: ${vNarekovajih(v)}, drugo: 1}`, () => `# ${k}: ${v}`, () => `${k}: ${v} # opomba`])(),
    "a.json": ({ k, v }) => izb([`{"${k}": "${v}"},`, `{"${k}":\n  "${v}"},`, `{"name": "${k}", "value": "${v}"},`, `{"value": "${v}",\n "name": "${k}"},`, `{"skupina": {"${k}": "${v}", "drugo": 1}},`]),
    "a.toml": ({ k, v }) => izb([`"${k}" = "${v}"`, `"${k}" = '${v}'`, `"${k}" = """\n${v}"""`, `skupina = { "${k}" = "${v}", drugo = 1 }`, `# "${k}" = "${v}"`, `"${k}" = "${v}" # opomba`]),
    "a.ini": ({ k, v }) => izb([`${k} = ${v}`, `${k}=${v}`, `[del]\n${k} = ${v}`, `; ${k} = ${v}`, `${k} = "${v}"`]),
    "b.env": ({ k, v }) => ((K) => izb([`${K}=${v}`, `export ${K}="${v}"`, `${K}='${v}'`, `# ${K}=${v}`]))(k.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[-.]/g, "_").toUpperCase()),
    "a.xml": ({ k, v }) => izb([`<${k}>${v}</${k}>`, `<add key="${k}" value="${v}" />`, `<add value='${v}'\n     key='${k}' />`, `<${k}>\n  <![CDATA[${v}]]>\n</${k}>`, `<property><name>${k}</name><value>${v}</value></property>`]),
  };
  return (ime: string) => {
    const vnosi = Array.from({ length: 1 + Math.floor(r() * 7) }, vnos);
    const jedro = vnosi.map(oblike[ime]!).join("\n");
    const b = ime === "a.xml" ? `<koren>\n${jedro}\n</koren>` : ime === "a.json" ? `[\n${jedro}\n{}]` : jedro;
    return { b: r() < 0.5 ? b.replaceAll("\n", "\r\n") : b, vnosi };
  };
}

test("lastnosti: nakljucen niz pod vsakim imenom in beseda pod skrivnim nista v izhodu; vrstica brez skrivnosti je nespremenjena", () => {
  const SEME = 20261226;
  const naredi = generator(SEME);
  const uhaja: string[] = [];
  const odvec: string[] = [];
  let skrivnosti = 0;
  for (let i = 0; i < 3000; i++) for (const ime of ["a.yml", "a.json", "a.toml", "a.ini", "b.env", "a.xml"]) {
    const { b, vnosi } = naredi(ime);
    const kosi = vnosi.filter((v) => v.tajno).flatMap((v) => v.v.split(/[^A-Za-z0-9]+/).filter((k) => k.length >= 4));
    skrivnosti += vnosi.filter((v) => v.tajno).length;
    const prej = b.split("\n");
    const potem = z(b, ime).split("\n");
    const ostalo = kosi.filter((k) => potem.join("\n").includes(k));
    if (ostalo.length || potem.length !== prej.length) uhaja.push(`seme ${SEME} tek ${i} ${ime}: ${ostalo.join(", ")} v ${JSON.stringify(potem.join("\n"))}`);
    // ime s 16 ali vec znaki in stevko za »key=« zakrije ze pravilo za kodo (zakrijPoImenu), ki velja v vsaki datoteki
    prej.forEach((v, j) => { if (/^\s*key='(?=[^']*\d)[^']{16,}'/.test(v)) return; if (!kosi.some((k) => v.includes(k)) && potem[j] !== v) odvec.push(`seme ${SEME} tek ${i} ${ime}: ${v} => ${potem[j]}`); });
  }
  assert.ok(skrivnosti > 30_000, String(skrivnosti));
  assert.deepEqual([uhaja.length, uhaja.slice(0, 8)], [0, []]);
  assert.deepEqual([odvec.length, odvec.slice(0, 8)], [0, []]);
});

test("mera: kratek nakljucen niz pod nevtralnim imenom uide redko; meje so tik nad izmerjenim (AGENTS.md, »Lina v Zedu«)", () => {
  const r = mulberry(11);
  const M = "abcdefghijklmnopqrstuvwxyz";
  const [V, S] = [M.toUpperCase(), "0123456789"];
  for (const [abeceda, dolzina, najvec] of [[M + V + S, 12, 5], [M + V + S, 16, 1], [M + S, 12, 2.5], [V + S, 12, 2.5], [M + V, 16, 8], [M + V, 24, 1.5], [M, 32, 4], ["0123456789abcdef", 16, 1.5]] as const) {
    let uide = 0;
    for (let i = 0; i < 3000; i++) {
      const v = Array.from({ length: dolzina }, () => abeceda[Math.floor(r() * abeceda.length)]!).join("");
      if (z(`vrednost: ${v}`, "a.yml").includes(v)) uide++;
    }
    assert.ok(uide / 30 <= najvec, `${abeceda.slice(0, 3)}… ${dolzina}: uide ${uide / 30} %, meja ${najvec} %`);
  }
});

test("cas: 100.000 znakov nakljucno sestavljenega sovraznega vhoda pod 150 ms v vsaki vrsti datoteke", () => {
  const r = mulberry(7);
  const izb = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const kosi = [..."\"'`:=,{}[]()#&*!|> \t\n\\$%-;/.?@<~^+_aZ9", "password: ", "geslo=", "x: ", " #", "- ", "${", "$(echo ", '"""', '"a": ', "://", "curl -u ", "mysql -p", "machine a password ", "--token ", "<a b=\"", "<![CDATA[", "|\n", "\n  ", "\r\n", "&a ", "\\\n", "name: ", "%20", "Server=a;"];
  const vhodi = ["a=", "^", "\\\n", "x=a ", " ", "password", "password ", "--password-stdin", "echo ", "password: |\n ", ".eyJaaaaaaaaaaa", "db_password=\"\"\"", "db_password=`", "DB_PASSWORD=\"$A\"$(", ...Array.from({ length: 25 }, () => Array.from({ length: 1 + Math.floor(r() * 7) }, () => izb(kosi)).join(""))];
  // najpocasnejsi izmed 5936 izmerjenih vhodov (zacetek | ponovitev)
  const najpocasnejsi = ['<a b="c">|password ', '<a b="c">|--password-stdin', "curl a|9", "x=a|echo ", "password: |\\\n"].map((v) => v.split("|") as [string, string]);
  for (const [i, [zacetek, m]] of [...najpocasnejsi, ...vhodi.map((v): [string, string] => ["x: a", v])].entries()) for (const ime of ["a.yml", "a.json", "a.env", "a.xml"].slice(i % 2, (i % 2) + 3)) {
    const b = `${zacetek}${m.repeat(Math.ceil(100_000 / m.length))}`.slice(0, 100_000);
    let cas = Infinity;
    // cas procesorja in najboljsi od osmih: drugo delo na racunalniku ni lastnost izraza
    for (let k = 0; k < 8 && cas > 150; k++) {
      const [t, c] = [performance.now(), process.cpuUsage()];
      zakriteVrstice(b, ime);
      const p = process.cpuUsage(c);
      cas = Math.min(cas, performance.now() - t, (p.user + p.system) / 1000);
    }
    assert.ok(cas < 150, `${ime} ${JSON.stringify(zacetek + m)}: ${Math.round(cas)} ms`);
  }
});

test("Dockerfile ENV s presledkom, .pgpass in nakljucna privzeta vrednost okolja se zakrijejo; navadne vrednosti ostanejo", () => {
  const n = ["Xq7Lm2Zr9T", "k4Wp8Bn5Cv"].join("");
  for (const [vhod, skrito] of [
    ["FROM x\nENV DB_PASSWORD hunter2\nRUN y", "hunter2"],
    ["db.local:5432:baza:ana:zima-2026", "zima-2026"],
    ["*:*:*:ana:zima-2026", "zima-2026"],
    [`const k = process.env.K || "${n}";`, n],
    [`k = os.environ.get("K", "${n}")`, n],
  ] as const) {
    const izid = zakrijUkaze(vhod);
    assert.ok(!izid.includes(skrito), izid);
    assert.equal(izid.split("\n").length, vhod.split("\n").length);
  }
  for (const v of ["ENV NODE_ENV production", "ENV DB_PASSWORD $GESLO", "ARG VERSION 1.2.3", "main.ts:1234:56:error: ni najdeno", "10:20:30 zagon", 'const p = process.env.PORT || "3000";', 'const u = process.env.URL ?? "https://primer.example/pot";'])
    assert.equal(zakrijUkaze(v), v);
});
