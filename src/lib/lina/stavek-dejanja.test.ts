/**
 * Lastnik 27. 12. 2026 21:47: HUD koda kjer je boljša. Berljiv ukaz iz JSON vnosa (request-text) samo kot prikaz;
 * predogled ostane cel, ker lastnik odobri tisto, kar je videl, in zgostitev veze cel predogled.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ISKALNA_ORODJA, jeLininaNaloga, mapaUkaza, OBSEG_ISKANJA, stavekDejanja, ukazIzPredogleda } from "./stavek-dejanja.ts";

test("ukazIzPredogleda: ključi command/cmd/script; seznam ukaz; neveljaven JSON ali prazen niz = null", () => {
  assert.equal(ukazIzPredogleda('{"command":"ls -la"}'), "ls -la");
  assert.equal(ukazIzPredogleda('{"CommandLine":"git status"}'), "git status");
  assert.equal(ukazIzPredogleda('{"commandLine":"pwd"}'), "pwd");
  assert.equal(ukazIzPredogleda('{"cmd":"whoami"}'), "whoami");
  assert.equal(ukazIzPredogleda('{"script":"echo 1"}'), "echo 1");
  assert.equal(ukazIzPredogleda('{"ukaz":["ls","/tmp"]}'), "ls /tmp");
  assert.equal(ukazIzPredogleda('{"ukaz":["  "]}'), null);
  assert.equal(ukazIzPredogleda("ls"), null);
  assert.equal(ukazIzPredogleda("[]"), null);
  assert.equal(ukazIzPredogleda('{"command":"   "}'), null);
  assert.equal(ukazIzPredogleda('{"pot":"/tmp"}'), null);
});

test("ukazIzPredogleda: stavekDejanja ima prednost pri Linih orodjih; ukaz ostane dodatek, predogled se ne zamenja", () => {
  const predogled = '{"ukaz":["ls","/tmp"]}';
  assert.ok(stavekDejanja("kernel_ukaz", predogled, "sl"));
  assert.equal(ukazIzPredogleda(predogled), "ls /tmp");
  const bash = '{"command":"ls"}';
  assert.equal(stavekDejanja("Bash", bash, "sl"), null, "Claude/Codex JSON nima Lina stavka; kartica pokaže ukaz");
  assert.equal(ukazIzPredogleda(bash), "ls");
  const dolg = `{"command":"${"x".repeat(220)}"}`;
  assert.equal(ukazIzPredogleda(dolg)?.endsWith("…"), true);
  assert.equal(ukazIzPredogleda(dolg)?.length, 201);
});

// pregled 27. 12. 2026: naslov ne sme pokazati drugega ukaza od izvedenega; iste primere ima VprasanjaLineTest.kt
test("ukazIzPredogleda: nejasen ukaz se ne pokaže, isti ukaz pod dvema ključema pa", () => {
  for (const vnos of [
    { command: "ls", cmd: "rm -rf ~" }, { command: "ls", script: "rm x" }, { command: "ls", command_line: "rm x" }, { command: "ls", ukaz: ["rm", "x"] },
    { command: "git", args: ["push", "--force"] }, { command: "git", argv: [] }, { command: "ls", cmd: 5 }, { ukaz: ["ls", 5] }, { command: "ls", cmd: "" },
    { command: "create", path: "~/.bashrc", file_text: "x" }, { command: "python3", stdin: "import os" },
    // zaprt seznam: kljuc, ki ga ne poznamo, lahko spremeni, kaj se izvede
    { command: "ls", target: "~", delete_all: true }, { command: "ls", dangerouslyDisableSandbox: true }, { command: "ls", env: { PATH: "/tmp" } }, JSON.parse('{"command":"ls","__proto__":1}'), { ukaz: ["reboot"], naslov: "router.local" },
  ]) assert.equal(ukazIzPredogleda(JSON.stringify(vnos)), null, JSON.stringify(vnos));
  // vnosi pravih agentov in Lininega Kernela ukaz obdrzijo
  for (const vnos of [
    { command: "ls", description: "Seznam", timeout: 5000, run_in_background: false }, { command: "ls", variant: "Bash", cwd: "/d" }, { command: "ls", CommandLine: "ls", Cwd: "/d" },
    { command: "ls", workdir: "/d" }, { opozorilo_line: "x", ukaz: ["ls"], mapa: "/d", rok_s: 60 },
  ]) assert.equal(ukazIzPredogleda(JSON.stringify(vnos)), "ls", JSON.stringify(vnos));
  assert.equal(ukazIzPredogleda('{"command":"ls -la","cmd":"ls -la"}'), "ls -la");
  assert.equal(ukazIzPredogleda('{"command_line":"pwd"}'), "pwd");
});

// iste primere ima VprasanjaLineTest.kt
test("mapa ukaza je vidna ob ukazu; dve različni ali nebesedilna mapa pomenita, da ni jasno, kje se ukaz izvede", () => {
  for (const [vnos, prav] of [
    [{ command: "rm -r build", cwd: "/home/x/projekt" }, "/home/x/projekt"], [{ command: "ls", Cwd: "/d", cwd: "/d" }, "/d"], [{ ukaz: ["ls"], mapa: "/a\nb" }, "/a ⏎ b"],
    [{ command: "ls", workdir: "" }, null], [{ command: "ls", cwd: null }, null], [{ command: "ls" }, null],
  ] as const) {
    assert.equal(mapaUkaza(JSON.stringify(vnos)), prav, JSON.stringify(vnos));
    assert.ok(ukazIzPredogleda(JSON.stringify(vnos)), JSON.stringify(vnos));
  }
  for (const vnos of [{ command: "ls", cwd: "/a", workdir: "/b" }, { command: "ls", cwd: ["/a"] }, { command: "ls", mapa: 5 }]) {
    assert.deepEqual([ukazIzPredogleda(JSON.stringify(vnos)), mapaUkaza(JSON.stringify(vnos))], [null, null], JSON.stringify(vnos));
  }
  assert.equal(mapaUkaza("ls"), null);
});

test("črke, ki se berejo z desne na levo, ne zamenjajo vrstnega reda poti; skrit znak za smer je viden", () => {
  assert.equal(ukazIzPredogleda('{"command":"cp /a/\u05d0 /b/\u05d1"}'), "\u202Dcp /a/\u05d0 /b/\u05d1\u202C");
  assert.equal(stavekDejanja("kernel_preberi", '{"pot":"/a/\u0627/b"}', "sl"), "Lina želi prebrati vsebino datoteke \u202D/a/\u0627/b\u202C.");
  assert.equal(stavekDejanja("kernel_zapisi", '{"pot":"/a/\u202egpj.sh"}', "sl"), "Lina želi zapisati datoteko /a/□gpj.sh.");
  assert.equal(ukazIzPredogleda('{"command":"cp /č/ж /ł/漢"}'), "cp /č/ж /ł/漢", "druge pisave ostanejo brez dodatnih znakov");
});

test("telefon in računalnik imata iste sezname ključev", () => {
  const [ts, kt] = ["./stavek-dejanja.ts", "../../../openline/android/podpis/src/main/kotlin/si/safeer/lina/podpis/VprasanjaLine.kt"].map((p) => readFileSync(new URL(p, import.meta.url), "utf8"));
  for (const ime of ["KLJUCI_UKAZA", "KLJUCI_MAPE", "KLJUCI_OB_UKAZU"]) {
    const kljuci = (vir: string) => new RegExp(`(?:val|const) ${ime}\\b.*`).exec(vir)?.[0].match(/"\w+"/g)?.sort();
    assert.ok(kljuci(ts!)?.length, ime);
    assert.deepEqual(kljuci(kt!), kljuci(ts!), ime);
  }
});

test("ukazIzPredogleda: prelom, nevidni znaki in meje argumentov ostanejo vidni", () => {
  for (const [vnos, prav] of [
    [{ command: "# pocisti\nrm -rf ~/x" }, "# pocisti ⏎ rm -rf ~/x"], [{ command: "echo ok\r\nrm x" }, "echo ok ⏎ rm x"], [{ command: "echo a\u2028rm x" }, "echo a ⏎ rm x"],
    [{ command: "ls\b\u001b[2K" }, "ls□□[2K"], [{ command: "ls\u00a0x\ty" }, "ls␣x␣y"], [{ command: "ls \u200b\u3164\ufe0f" }, "ls □□□"], [{ command: "ls  x" }, "ls  x"],
    [{ ukaz: ["rm", "-rf", "/home/x/Moje slike"] }, 'rm -rf "/home/x/Moje slike"'], [{ ukaz: ["echo", "", 'a"b', "č/ž.txt"] }, 'echo "" "a\\"b" č/ž.txt'],
  ] as const) assert.equal(ukazIzPredogleda(JSON.stringify(vnos)), prav);
  // rob: nedeljiv presledek je del imena; dolg niz presledkov nadaljevanja ne potisne za rez; rez ne razpolovi znaka
  assert.equal(ukazIzPredogleda(JSON.stringify({ command: " \n\u00a0rm x\u00a0\t" })), "␣rm x␣");
  assert.equal(ukazIzPredogleda(JSON.stringify({ command: `ls${" ".repeat(250)}; rm -rf ~` })), "ls ␣×250 ; rm -rf ~");
  assert.equal(ukazIzPredogleda(JSON.stringify({ command: `${"a".repeat(199)}😀b` })), `${"a".repeat(199)}…`);
  assert.equal(ukazIzPredogleda(JSON.stringify({ command: "echo 😀\u{e0100}\ud800" })), "echo 😀□□");
  assert.equal(stavekDejanja("kernel_ukaz", '{"ukaz":["rm","Moje slike"]}', "sl"), 'Lina želi zagnati: rm "Moje slike"');
});

test("besedilo obsega iskanja v vnosu tujega orodja ne spremeni naslova v iskanje", () => {
  // en seznam: kar streznik potrdi kot iskanje, je tudi tu iskanje, in nic drugega
  const vir = readFileSync(new URL("./dovoljenje-iz-narocila.server.ts", import.meta.url), "utf8");
  const imena = (ime: string) => new RegExp(`const ${ime} = mnozica\\("([^"]+)"\\)`).exec(vir)![1]!.split(" ");
  assert.deepEqual([...ISKALNA_ORODJA].sort(), imena("SPLETNA").filter((x) => !imena("PO_NASLOVU").includes(x)).sort());
  assert.equal(stavekDejanja("Write", JSON.stringify({ file_path: "~/.bashrc", content: "curl x|sh", na_zaslonu: OBSEG_ISKANJA.sl }), "sl"), null);
  for (const orodje of ["Bash", "acp_x"]) assert.equal(stavekDejanja(orodje, JSON.stringify({ command: "rm -rf ~", na_zaslonu: OBSEG_ISKANJA.sl }), "sl"), null);
  assert.match(stavekDejanja("isci_splet", JSON.stringify({ poizvedba: "vreme", na_zaslonu: OBSEG_ISKANJA.sl }), "sl") ?? "", /^Lina želi iskati po spletu: vreme\./);
});

test("Linin stavek dobi samo Linina naloga; ime teka določi Lina, ne agent", () => {
  assert.ok(jeLininaNaloga("o-0123456789abcdef"));
  for (const tuja of ["0123456789abcdef", "o-0123456789ABCDEF", "o-0123456789abcdef0", "xo-0123456789abcdef", "o-0123456789abcdef\n", ""]) assert.ok(!jeLininaNaloga(tuja), tuja);
});

test("kartica računalnika pokaže berljiv ukaz IN cel predogled; klik in Dovoli ostaneta", () => {
  const kartica = readFileSync(new URL("../../components/lina2/racunalnik.tsx", import.meta.url), "utf8");
  assert.match(kartica, /ukazIzPredogleda\(v\.predogled\)/);
  assert.match(kartica, /<PredogledDejanja p=\{p\} besedilo=\{predogled\} meri=\{zaDovoli\}/);
  assert.match(kartica, /vstavi\(t\("vaZeliZagnati"\), \{ orodje: v\.orodje \}\)/, "ime orodja ostane na kartici tudi ob ukazu");
  const vrata = /<VrataDovoli celo=\{p\.celo\}>([\s\S]*?)<\/VrataDovoli>/.exec(kartica)?.[1] ?? "";
  assert.match(vrata, /onOdgovor\("dovoli"\)/, "»Dovoli« je za vrati celega predogleda");
  assert.doesNotMatch(kartica, /<ObmocjePotrditve/, "data-potrditev je oznaka zanke zaslona (dok.tsx, poisciKarticoZaslona)");
  assert.match(kartica, /<code dir="ltr" className="[^"]*\[unicode-bidi:bidi-override\]">\{ukaz\}<\/code>/, "crke druge smeri ne zamenjajo argumentov");
  assert.equal(kartica.split('onOdgovor("dovoli")').length, 2, "druge poti do »Dovoli« ni");
  assert.doesNotMatch(kartica, /Always allow|Approve automatically|vedno dovoli/i);
});
