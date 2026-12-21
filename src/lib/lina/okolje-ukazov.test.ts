import { after, it } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { okoljeUkazov } from "./okolje-ukazov.server.ts";

// zagon z unref (upravitelj datotek) zanke dogodkov ne drzi odprte; v Lini jo streznik, tu casovnik (sicer node preizkuse prekine)
const drzi = setInterval(() => undefined, 1000);
after(() => clearInterval(drzi));

const KLJUCI = ["OPENAI_API_KEY", "GEMINI_API_KEY", "TWILIO_AUTH_TOKEN", "GH_TOKEN", "LINA_ZETON"];

it("okolje ukazov nima kljucev, ohrani pa pot, dom, ssh, kljucnico, posrednik in Android", async () => {
  const dobro = { PATH: "/bin", HOME: "/h", SSH_AUTH_SOCK: "/s", ANDROID_HOME: "/a", DISPLAY: ":1", DBUS_SESSION_BUS_ADDRESS: "unix:x", HTTPS_PROXY: "p", no_proxy: "n", SSL_CERT_FILE: "/c", NODE_EXTRA_CA_CERTS: "/e" };
  const vir = { ...dobro, GH_CONFIG_DIR: "/gh", ...Object.fromEntries(KLJUCI.map((k) => [k, "skrivnost"])) };
  const o = await okoljeUkazov(vir);
  assert.equal(JSON.stringify(o).includes("skrivnost"), false);
  for (const [k, v] of Object.entries(dobro)) assert.equal(o[k], v, k);
  assert.equal(o.GH_CONFIG_DIR, undefined);
  const gh = await okoljeUkazov(vir, true);
  assert.equal(gh.GH_CONFIG_DIR, "/gh");
  assert.equal(JSON.stringify(gh).includes("skrivnost"), false);
});

it("nobena od teh datotek otroku ne poda celega okolja Line", async () => {
  for (const f of ["cevovod-izdaje", "delovna-kopija", "gradnja-paketov", "zaslon-naprave", "zapiski"]) {
    const s = await readFile(new URL(`./${f}.server.ts`, import.meta.url), "utf8");
    assert.match(s, /okoljeUkazov\(/, f);
    assert.doesNotMatch(s, /env: (?!NodeJS)[^,\n]*process\.env\b(?!\.|, ukaz)|\.\.\.process\.env/, f);
  }
});

it("upravitelj datotek (xdg-open) kljuca ne dobi", { skip: process.platform === "win32" && "lupinska skripta" }, async () => {
  const t = await mkdtemp(path.join(os.tmpdir(), "ou-"));
  const prej = process.env.GEMINI_API_KEY;
  try {
    await writeFile(path.join(t, "xdg"), `#!/bin/sh\nenv > "${t}/okolje.txt"\n`);
    await chmod(path.join(t, "xdg"), 0o755);
    process.env.GEMINI_API_KEY = "skrivnost-lina";
    const { privzetiZagon } = await import("./zapiski.server.ts");
    assert.equal(await privzetiZagon(path.join(t, "xdg"), []), true);
    const o = await readFile(path.join(t, "okolje.txt"), "utf8");
    assert.match(o, /PATH=/);
    assert.equal(o.includes("skrivnost-lina"), false);
  } finally {
    if (prej === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prej;
    await rm(t, { recursive: true, force: true });
  }
});

it("git, ki ga zazene delovna kopija, kljuca iz okolja Line ne dobi", { skip: process.platform === "win32" && "lazni git je lupinska skripta" }, async () => {
  const t = await mkdtemp(path.join(os.tmpdir(), "ou-"));
  const prej = { PATH: process.env.PATH, OPENAI_API_KEY: process.env.OPENAI_API_KEY };
  try {
    await writeFile(path.join(t, "git"), `#!/bin/sh\nenv >> "${t}/okolje.txt"\nexit 1\n`);
    await chmod(path.join(t, "git"), 0o755);
    process.env.PATH = `${t}:${prej.PATH}`;
    process.env.OPENAI_API_KEY = "skrivnost-lina";
    const { jeGitRepozitorij } = await import("./delovna-kopija.server.ts");
    await jeGitRepozitorij(t);
    const o = await readFile(path.join(t, "okolje.txt"), "utf8");
    assert.match(o, /PATH=/);
    assert.equal(o.includes("skrivnost-lina"), false);
  } finally {
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(t, { recursive: true, force: true });
  }
});

it("program za upravljanje zaslona brez podanega okolja kljuca ne dobi", { skip: process.platform === "win32" && "env je lupinski ukaz" }, async () => {
  const prej = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = "skrivnost-lina";
    const { privzetiIzvajalec } = await import("./upravljanje-zaslona.server.ts");
    const o = String((await privzetiIzvajalec("env", [])).stdout);
    assert.match(o, /PATH=/);
    assert.equal(o.includes("skrivnost-lina"), false);
  } finally {
    if (prej === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prej;
  }
});
