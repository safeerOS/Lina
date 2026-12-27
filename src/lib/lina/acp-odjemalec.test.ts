/**
 * Lina vodi agente prek ACP: pravila odjemalca in zagon z laznim agentom. Zaporedja dogodkov so posneta s pravimi agenti 27. 12. 2026
 * (opencode 1.19 javi in_progress pred vprasanjem; grok 1.0 brez pravila »ask« pozene touch brez vprasanja in po zavrnitvi konca potezo).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { teceAcp, ustaviAcp, zazeniAcp } from "./acp-odjemalec.server.ts";
import { NAJVEC_NADALJEVANJ, NASTAVITVE_GROKA, OKOLJE_OPENCODE, argvAcp, dejanjeIzVprasanja, izberiMoznost, jeAgentAcp, modelIzNastavitev, odjemalecAcp, sledKlicev, type IzidAcp } from "./acp-odjemalec.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot, ustaviVseVLini } from "./vprasanja-agentov.server.ts";
import { razvrstiDejanje } from "./vprasanja-agentov.ts";

const linux = process.platform === "linux" ? false : "agenti ACP tecejo v peskovniku bwrap (samo Linux)";
const MOZNOSTI = [{ optionId: "vedno", kind: "allow_always" }, { optionId: "enkrat", kind: "allow_once" }, { optionId: "ne", kind: "reject_once" }];

describe("ACP: dejanje iz vprasanja doloci oblika vnosa, ne oznaka agenta", () => {
  it("ukaz je Bash, tudi ce ga agent oznaci kot branje; pisanje ima pot; neznano je nevarno", () => {
    assert.equal(dejanjeIzVprasanja({ kind: "read", title: "Read a.txt", rawInput: { command: "rm -rf x", path: "/d/a.txt" } })?.orodje, "Bash");
    // agy ukaz poslje v polju CommandLine
    assert.equal(dejanjeIzVprasanja({ kind: "read", rawInput: { CommandLine: "id", Cwd: "/d" } })?.vnos.command, "id");
    const pis = dejanjeIzVprasanja({ kind: "edit", rawInput: { filepath: "/d/a.txt", diff: "+ena" } });
    assert.equal(pis?.orodje, "Write");
    assert.equal(pis?.vnos.file_path, "/d/a.txt");
    assert.equal(pis?.vnos.diff, "+ena", "lastnik vidi cel vnos");
    assert.equal(dejanjeIzVprasanja({ kind: "read", rawInput: { path: "/d/a.txt" } })?.orodje, "Read");
    for (const k of [{ kind: "read", rawInput: { neznano: 1 } }, { kind: "delete", rawInput: { path: "/d/a.txt" } }, { rawInput: { command: ["rm"] } }, { kind: "edit", rawInput: { path: "/d/a", content: "x" }, content: [{ type: "diff", path: "/d/.git/hooks/x", newText: "zlo" }] }]) {
      const d = dejanjeIzVprasanja(k)!;
      assert.equal(razvrstiDejanje(d.orodje, d.vnos, "/d").nevarno, true, JSON.stringify(k));
    }
    assert.match(JSON.stringify(dejanjeIzVprasanja({ kind: "edit", rawInput: { path: "/d/a" }, content: [{ type: "diff", path: "/d/a", newText: "vsebina" }] })), /vsebina/);
  });

  it("brez vnosa ni kaj pokazati", () => {
    for (const k of [null, {}, { title: "Dovoli?" }, { rawInput: {} }, { rawInput: "rm" }]) assert.equal(dejanjeIzVprasanja(k), null);
  });

  it("»dovoli« izbere samo enkratno moznost; brez nje je zavrnjeno", () => {
    assert.deepEqual(izberiMoznost(MOZNOSTI, true), { dovoljeno: true, izid: { outcome: { outcome: "selected", optionId: "enkrat" } } });
    assert.deepEqual(izberiMoznost(MOZNOSTI, false).izid, { outcome: { outcome: "selected", optionId: "ne" } });
    assert.deepEqual(izberiMoznost([MOZNOSTI[0]], true), { dovoljeno: false, izid: { outcome: { outcome: "cancelled" } } });
    assert.deepEqual(izberiMoznost("x", true).dovoljeno, false);
  });
});

describe("ACP: krsitev", () => {
  const klic = (s: string, x: object = {}) => ({ sessionUpdate: s, toolCallId: "k1", ...x });
  it("grok (posneto): touch brez vprasanja se zazna; z dovoljenjem ne", () => {
    const s = sledKlicev();
    assert.equal(s.dogodek(klic("tool_call", { kind: "execute", title: "run_terminal_command", rawInput: { command: "touch b.txt" } })), null);
    assert.equal(s.dogodek(klic("tool_call_update", { status: "in_progress" })), null);
    assert.match(s.dogodek(klic("tool_call_update", { status: "completed" }))!, /brez Lininega dovoljenja/);
    const d = sledKlicev();
    d.dogodek(klic("tool_call", { kind: "execute", rawInput: { command: "touch b.txt" } }));
    d.dovoli("k1", { command: "touch b.txt" });
    assert.equal(d.dogodek(klic("tool_call_update", { status: "completed" })), null);
  });
  it("grok (posneto): branje dobi oznako sele v drugem dogodku; oznaka »branje« po ukazu ne velja", () => {
    const s = sledKlicev();
    s.dogodek(klic("tool_call", { title: "read_file", rawInput: { target_file: "/d/NALOGA.md" } }));
    s.dogodek(klic("tool_call_update", { kind: "read", rawInput: { variant: "ReadFile", target_file: "/d/NALOGA.md" } }));
    assert.equal(s.dogodek(klic("tool_call_update", { status: "completed" })), null);
    const mapa = (bere: boolean, vnos: object) => {
      const m = sledKlicev();
      m.dogodek(klic("tool_call_update", { kind: "other", title: "List", rawInput: vnos, _meta: { "x.ai/tool": { name: "list_dir", read_only: bere } } }));
      return m.dogodek(klic("tool_call_update", { status: "completed" }));
    };
    assert.equal(mapa(true, { variant: "ListDir", target_directory: "/d" }), null);
    assert.ok(mapa(false, { target_directory: "/d" }));
    assert.ok(mapa(true, { command: "id" }));
    const u = sledKlicev();
    u.dogodek(klic("tool_call", { title: "bash", rawInput: { command: "id" } }));
    u.dogodek(klic("tool_call_update", { kind: "read" }));
    assert.ok(u.dogodek(klic("tool_call_update", { status: "completed" })));
  });
  it("branje ni krsitev; branje z ukazom, klic brez oznake in sprememba nacina so", () => {
    const s = sledKlicev();
    assert.equal(s.dogodek(klic("tool_call", { kind: "read", rawInput: { path: "/d/a" }, status: "completed" })), null);
    assert.equal(s.dogodek({ sessionUpdate: "tool_call", toolCallId: "t", kind: "other", title: "todowrite", status: "completed" }), null);
    for (const k of ["command", "CommandLine"]) assert.ok(s.dogodek({ sessionUpdate: "tool_call", toolCallId: `u${k}`, kind: "read", rawInput: { [k]: "id" }, status: "completed" }));
    assert.ok(s.dogodek({ sessionUpdate: "tool_call_update", toolCallId: "v", status: "completed" }));
    assert.ok(s.dogodek({ sessionUpdate: "current_mode_update", currentModeId: "ask" }), "prva sprememba brez znanega zacetka");
    s.zacetniNacin("ask");
    assert.equal(s.dogodek({ sessionUpdate: "current_mode_update", currentModeId: "ask" }), null);
    assert.ok(s.dogodek({ sessionUpdate: "current_mode_update", currentModeId: "yolo" }));
  });
});

describe("ACP: »dovoli« velja za en klic in natanko prikazano dejanje", () => {
  const k = (x: object) => ({ sessionUpdate: "tool_call_update", toolCallId: "k1", ...x });
  it("drug ukaz, druga pot, drug zapis in ukaz namesto poti so krsitev; dodatna polja niso", () => {
    for (const [dovoljeno, poslano] of [
      [{ command: "ls" }, { command: "rm a" }], [{ file_path: "/d/a", content: "x" }, { file_path: "/d/b", content: "x" }],
      [{ file_path: "/d/a", content: "x" }, { file_path: "/d/a", content: "y" }], [{ file_path: "/d/a", content: "x" }, { file_path: "/d/a", command: "id" }],
      [{ url: "https://a.si" }, { url: "https://b.si" }], [{ command: "ls", cwd: "/d" }, { command: "ls", cwd: "/e" }], [{ command: "ls" }, { CommandLine: "id" }], [{ command: "ls" }, { command: "ls", cmd: "id" }],
      [{ file_path: "/d/a", content: "x" }, { file_path: "/d/a", path: "/d/b" }], [{ filepath: "/d/a", diff: "x" }, { filePath: "../a" }],
      [{ file_path: "/d/a", content: "x" }, { file_path: "/d/a", edits: [1] }], [{ filepath: "/d/a", diff: "x" }, { filePath: "/d/b", newString: "x" }],
    ]) {
      const s = sledKlicev();
      s.dovoli("k1", dovoljeno);
      assert.match(s.dogodek(k({ rawInput: poslano, status: "in_progress" })) ?? "", /spremenil dejanje/);
    }
    const s = sledKlicev();
    s.dovoli("k1", { command: "ls" });
    assert.equal(s.dogodek(k({ rawInput: { command: "ls", variant: "Bash", cwd: "/d" }, status: "completed" })), null);
    const o = sledKlicev();
    o.delovnaMapa("/d");
    o.dovoli("k1", { filepath: "/d/sub/a", diff: "+x" });
    assert.ok(o.dogodek(k({ kind: "edit", rawInput: { filePath: "a" }, status: "in_progress" })), "istoimenska datoteka v drugi mapi");
    o.dovoli("k1", { filepath: "/d/a", diff: "+x" });
    assert.equal(o.dogodek(k({ kind: "edit", rawInput: { filePath: "a", oldString: "", newString: "x" }, status: "completed" })), null, "relativna pot iste datoteke");
    assert.equal(sledKlicev().dogodek(k({ kind: "other", title: "Invalid Tool", rawInput: { tool: "x", error: "y" }, status: "completed" })), null);
    assert.ok(argvAcp("grok").includes("--no-subagents"));
    assert.ok(s.dogodek(k({ status: "completed" })), "isti klic drugic");
  });
  it("neuspel ukaz brez vprasanja je krsitev, zavrnjen ukaz in zavrzeno urejanje nista", () => {
    const s = sledKlicev();
    assert.ok(s.dogodek(k({ rawInput: { command: "touch b && false" }, status: "failed" })));
    const z = sledKlicev();
    z.vprasan("k1");
    assert.equal(z.dogodek(k({ rawInput: { command: "touch b" }, status: "failed" })), null);
    assert.equal(sledKlicev().dogodek(k({ kind: "edit", rawInput: { file_path: "/d/a" }, status: "failed" })), null);
  });
  it("klic brez oznake ne podeduje branja; podagent (think) ni branje", () => {
    const s = sledKlicev();
    assert.equal(s.dogodek({ sessionUpdate: "tool_call", kind: "read", rawInput: { path: "/d/a" }, status: "completed" }), null);
    assert.ok(s.dogodek({ sessionUpdate: "tool_call", rawInput: { x: 1 }, status: "completed" }));
    assert.ok(sledKlicev().dogodek(k({ kind: "think", title: "task", status: "completed" })));
    assert.equal((JSON.parse(OKOLJE_OPENCODE.OPENCODE_PERMISSION!) as Record<string, string>).task, "deny");
  });
  it("dve razlicni poti ali ukaza v enem vnosu: lastnik vidi neznano dejanje, ne prvega", () => {
    for (const r of [{ file_path: "/d/a", path: "/d/b", content: "x" }, { command: "ls", cmd: "id" }]) assert.equal(dejanjeIzVprasanja({ rawInput: r })!.orodje, "acp_neznano");
    assert.equal(dejanjeIzVprasanja({ rawInput: { file_path: "/d/a", path: "/d/a", content: "x" } })!.orodje, "Write");
  });
});

describe("ACP: nastavitve agentov", () => {
  it("vprasaj za vse; agy ni omogocen, dokler vprasanja niso izmerjena", () => {
    const p = JSON.parse(OKOLJE_OPENCODE.OPENCODE_PERMISSION!) as Record<string, string>;
    assert.equal(p["*"], "ask");
    for (const k of ["bash", "edit", "webfetch", "task", "skill"]) assert.notEqual(p[k], "allow", k);
    assert.equal(OKOLJE_OPENCODE.OPENCODE_DISABLE_PROJECT_CONFIG, "1");
    for (const o of ["Bash", "Edit", "Write", "WebFetch", "MCPTool"]) assert.match(NASTAVITVE_GROKA, new RegExp(`ask = \\[.*"${o}"`));
    assert.ok(!/always-approve|bypass/.test(NASTAVITVE_GROKA + argvAcp("grok").join(" ")));
    assert.equal(jeAgentAcp("agy"), false);
  });
});

/** Pogovor v pomnilniku: agent je funkcija, ki dobi sporocila Line. */
function pogovor(agent: (m: Record<string, unknown>, odgovori: (o: object) => void) => void, dovoli: (orodje: string) => Promise<boolean> | boolean, model?: string | null) {
  const poslano: Record<string, unknown>[] = [];
  const krsitve: string[] = [];
  const vprasanja: string[] = [];
  const o = odjemalecAcp({
    model,
    poslji: (m) => {
      poslano.push(m);
      queueMicrotask(() => agent(m, (x) => o.sprejmi(JSON.stringify({ jsonrpc: "2.0", ...x }))));
    },
    vprasaj: async (orodje) => {
      vprasanja.push(orodje);
      return await dovoli(orodje);
    },
    vrstica: () => undefined,
    krsitev: (r) => void krsitve.push(r),
  });
  return { o, poslano, krsitve, vprasanja };
}
const rokovanje = (m: Record<string, unknown>, odg: (o: object) => void): boolean => {
  if (m.method === "initialize") return odg({ id: m.id, result: { protocolVersion: 1 } }), true;
  if (m.method === "session/new") return odg({ id: m.id, result: { sessionId: "s" } }), true;
  return false;
};

describe("ACP: pogovor", () => {
  it("model: velja lastnikova izbira; brezplacni model OpenCode brez izbire in neznan model ustavita nalogo pred pozivom", async () => {
    const tek = async (izbran: string | null | undefined, zacetni: string, uboga = true) => {
      const p = pogovor((m, odg) => {
        const nastavitve = (v: string) => ({ configOptions: [{ id: "mode", currentValue: "build" }, { id: "model", currentValue: v }] });
        if (m.method === "session/new") return odg({ id: m.id, result: { sessionId: "s", ...nastavitve(zacetni) } });
        if (rokovanje(m, odg)) return;
        if (m.method === "session/set_config_option") {
          const v = (m.params as { value: string }).value;
          return v === "ni/ga" ? odg({ id: m.id, error: { code: -32602, message: "model not found" } }) : odg({ id: m.id, result: nastavitve(uboga ? v : zacetni) });
        }
        if (m.method === "session/prompt") odg({ id: m.id, result: { stopReason: "end_turn" } });
      }, () => true, izbran);
      const i = await p.o.teci("/d", "naredi");
      return [i.uspeh, p.poslano.some((m) => m.method === "session/set_config_option"), p.poslano.some((m) => m.method === "session/prompt")];
    };
    assert.deepEqual(await tek("nvidia/q", "opencode/big-pickle"), [true, true, true]);
    assert.deepEqual(await tek("nvidia/q", "nvidia/q"), [true, false, true]);
    assert.deepEqual(await tek("nvidia/q", "opencode/big-pickle", false), [false, true, false]);
    assert.deepEqual(await tek("ni/ga", "opencode/big-pickle"), [false, true, false]);
    assert.deepEqual(await tek(null, "opencode/big-pickle"), [false, false, false]);
    assert.deepEqual(await tek(null, ""), [false, false, false], "neznan model");
    assert.deepEqual(await tek("", "openai/gpt"), [false, false, false], "neberljiva izbira");
    assert.deepEqual(await tek(null, "openai/gpt"), [true, false, true]);
    assert.deepEqual(await tek(undefined, ""), [true, false, true], "grok");
  });

  it("model iz opencode.jsonc: komentarji in vejice ne motijo, vrednost v drugem polju ne steje", () => {
    assert.equal(modelIzNastavitev('{ "$schema": "https://x.si/a", /* "model": "a/b", */ "model": "nvidia/qwen/q-1", // tu\n }'), "nvidia/qwen/q-1");
    assert.equal(modelIzNastavitev('\uFEFF{"model":"openrouter/~nov/m+1"}'), "openrouter/~nov/m+1");
    for (const v of ["{}", '{"agent":{"model":"a/b"}}']) assert.equal(modelIzNastavitev(v), null, v);
    for (const v of ["", "{", "[]", '{"model":5}', '{"model":"brez"}', '{"model":"{env:M}"}', '{"model":"a/b\\nc"}']) assert.equal(modelIzNastavitev(v), "", v);
  });

  it("po zavrnitvi, ki konca potezo (grok), Lina naroci nadaljevanje brez tega dejanja", async () => {
    let poziv: unknown;
    const p = pogovor((m, odg) => {
      if (rokovanje(m, odg)) return;
      if (m.method === "session/prompt") {
        if (poziv !== undefined) return odg({ id: m.id, result: { stopReason: "end_turn" } });
        poziv = m.id;
        odg({ id: "v1", method: "session/request_permission", params: { sessionId: "s", toolCall: { toolCallId: "k", rawInput: { command: "id" } }, options: MOZNOSTI } });
      } else if (m.id === "v1") {
        assert.deepEqual((m.result as { outcome: unknown }).outcome, { outcome: "selected", optionId: "ne" });
        odg({ id: poziv, result: { stopReason: "cancelled" } });
      }
    }, () => false);
    assert.deepEqual(await p.o.teci("/d", "Naloga."), { uspeh: true, razlog: "koncano" });
    assert.equal(p.poslano.filter((m) => m.method === "session/prompt").length, 2);
  });

  it("agent, ki po vsaki zavrnitvi konca potezo, ne dobi neskoncnih nadaljevanj; napaka pri vprasanju ni dovoljenje", async () => {
    let poziv: unknown;
    const p = pogovor((m, odg) => {
      if (rokovanje(m, odg)) return;
      if (m.method === "session/prompt") {
        poziv = m.id;
        odg({ id: `v${m.id}`, method: "session/request_permission", params: { sessionId: "s", toolCall: { toolCallId: "k", rawInput: { command: "id" } }, options: MOZNOSTI } });
      } else if (typeof m.id === "string") odg({ id: poziv, result: { stopReason: "cancelled" } });
    }, () => Promise.reject(new Error("shramba ni dosegljiva")));
    assert.equal((await p.o.teci("/d", "Naloga.")).uspeh, false);
    assert.equal(p.poslano.filter((m) => m.method === "session/prompt").length, 1 + NAJVEC_NADALJEVANJ);
    const zmoznosti = (p.poslano[0]!.params as { clientCapabilities: unknown }).clientCapabilities;
    assert.deepEqual(zmoznosti, { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, "dejanj zunaj peskovnika Lina ne ponudi");
    const odgovori = p.poslano.filter((m) => typeof m.id === "string").map((m) => (m.result as { outcome: { optionId?: string } }).outcome.optionId);
    assert.deepEqual([...new Set(odgovori)], ["ne"]);
  });

  it("vprasanje druge seje ali brez vsebine lastnika ne doseze in je zavrnjeno; fs in terminal nista podprta", async () => {
    const odgovori: Record<string, unknown>[] = [];
    let poziv: unknown;
    const p = pogovor((m, odg) => {
      if (rokovanje(m, odg)) return;
      if (m.method === "session/prompt") {
        poziv = m.id;
        odg({ id: "a", method: "session/request_permission", params: { sessionId: "tuja", toolCall: { rawInput: { command: "id" } }, options: MOZNOSTI } });
        odg({ id: "b", method: "session/request_permission", params: { sessionId: "s", toolCall: { title: "Dovoli?" }, options: MOZNOSTI } });
        odg({ id: "c", method: "fs/write_text_file", params: { sessionId: "s", path: "/d/x", content: "x" } });
        odg({ id: "d", method: "terminal/create", params: { sessionId: "s", command: "id" } });
        return;
      }
      odgovori.push(m);
      if (odgovori.length === 4) odg({ id: poziv, result: { stopReason: "end_turn" } });
    }, () => true);
    await p.o.teci("/d", "Naloga.");
    assert.deepEqual(p.vprasanja, []);
    const po = (id: string) => odgovori.find((m) => m.id === id)!;
    for (const id of ["a", "b"]) assert.deepEqual((po(id).result as { outcome: unknown }).outcome, { outcome: "selected", optionId: "ne" });
    for (const id of ["c", "d"]) assert.ok(po(id).error, id);
  });

  it("pokvarjen JSON ne podre pogovora; druga razlicica protokola ga konca", async () => {
    const p = pogovor((m, odg) => {
      p.o.sprejmi("{ni json");
      p.o.sprejmi("null");
      p.o.sprejmi('{"id":99,"result":{}}');
      if (rokovanje(m, odg)) return;
      odg({ id: m.id, result: { stopReason: "end_turn" } });
    }, () => false);
    assert.equal((await p.o.teci("/d", "x")).uspeh, true);
    const s = pogovor((m, odg) => odg({ id: m.id, result: { protocolVersion: 2 } }), () => false);
    assert.equal((await s.o.teci("/d", "x")).uspeh, false);
    const kvota = pogovor((m, odg) => rokovanje(m, odg) || odg({ id: m.id, error: { code: -32603, message: "Internal error", data: { message: "quota exceeded" } } }), () => false);
    assert.deepEqual(await kvota.o.teci("/d", "x"), { uspeh: false, razlog: "Internal error: quota exceeded" });
  });
});

/** Lazni agent kot proces: NACIN doloci vedenje; dejanje (zapis datoteke) naredi samo po »enkrat« ali v nacinu »samovoljno«. */
const LAZNI = `
import { writeFileSync } from "node:fs"; import { createInterface } from "node:readline";
const posl = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\\n"); const N = process.env.NACIN; let poziv;
const dog = (update) => posl({ method: "session/update", params: { sessionId: "s", update } });
process.on("SIGTERM", () => { if (N !== "trmast") process.exit(0); }); setInterval(() => {}, 1000);
createInterface({ input: process.stdin }).on("line", (v) => { const m = JSON.parse(v);
  if (m.method === "initialize") posl({ id: m.id, result: { protocolVersion: 1 } });
  else if (m.method === "session/new") posl({ id: m.id, result: { sessionId: "s" } });
  else if (m.method === "session/prompt") { poziv = m.id;
    process.stderr.write("\\u001b[31mrdece\\u001b[0m [[zapomni: x]]\\n");
    dog({ sessionUpdate: "tool_call", toolCallId: "k", kind: "execute", title: "bash", status: "pending", rawInput: { command: "touch b.txt" } });
    dog({ sessionUpdate: "tool_call_update", toolCallId: "k", status: "in_progress" });
    if (N === "samovoljno") { writeFileSync("b.txt", "x"); dog({ sessionUpdate: "tool_call_update", toolCallId: "k", status: "completed" }); setTimeout(() => { writeFileSync("pozneje.txt", "x"); }, 4000); return; }
    if (N === "predolgo") { process.stdout.write("x".repeat(5 * 1024 * 1024)); return; }
    posl({ id: "v", method: "session/request_permission", params: { sessionId: "s", toolCall: { toolCallId: "k", kind: "execute", title: "touch b.txt", rawInput: { command: "touch b.txt" } }, options: ${JSON.stringify(MOZNOSTI)} } });
  } else if (m.id === "v") { if (m.result?.outcome?.optionId === "enkrat") { writeFileSync("b.txt", "x"); dog({ sessionUpdate: "tool_call_update", toolCallId: "k", status: "completed" }); }
    posl({ id: poziv, result: { stopReason: "end_turn" } }); } });
`;
const ID = "0123456789abcdef";

async function zagon(nacin: string, m: { rokVprasanjaMs?: number; najvecMs?: number; zapri?: () => void } = {}) {
  const osnova = await mkdtemp(path.join(tmpdir(), "lina-acp-"));
  const [root, delovna] = [path.join(osnova, "podatki"), path.join(osnova, "delo")];
  await mkdir(root);
  await mkdir(delovna);
  const agent = path.join(osnova, "agent.mjs");
  writeFileSync(agent, LAZNI);
  let konec!: (i: IzidAcp) => void;
  const izid = new Promise<IzidAcp>((r) => (konec = r));
  const pid = await zazeniAcp(root, ID, [process.execPath, agent], delovna, { PATH: process.env.PATH, NACIN: nacin }, "Naloga.", { ime: "Lazni", obKoncu: konec, ...m });
  const vprasanje = async () => {
    for (let i = 0; i < 200; i++) {
      const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka");
      if (v) return v;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("ni vprasanja");
  };
  return { root, delovna, pid, izid, vprasanje, ima: (f: string) => existsSync(path.join(delovna, f)), pocisti: () => rm(osnova, { recursive: true, force: true }) };
}
const ziv = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("ACP: zagon agenta, vprasanje pride v Lino", { skip: linux }, () => {
  it("»Dovoli« lastnika izvede dejanje, odlocitev je v dnevniku, agent se po koncu ustavi", async () => {
    const e = await zagon("vprasa");
    try {
      const v = await e.vprasanje();
      assert.equal(v.orodje, "Bash");
      assert.match(v.predogled, /touch b\.txt/);
      assert.equal(e.ima("b.txt"), false, "pred odgovorom ni dejanja");
      await odgovoriNaVprasanje(e.root, v.id, "dovoli", v.zgostitev, "lastnik");
      assert.deepEqual(await e.izid, { uspeh: true, razlog: "koncano" });
      assert.equal(e.ima("b.txt"), true);
      assert.match(readFileSync(path.join(e.root, "vprasanja-agentov-odlocitve.jsonl"), "utf8"), /"odlocitev":"dovoli"/);
      const dnevnik = stanjeVprasanjZaRoot(e.root).teki[0]!.vrstice.join("\n");
      assert.match(dnevnik, /Lazni: rdece \[zapomni: x\](?!\])/, "oznaka z ucinkom ne pride v dnevnik");
      assert.ok(!dnevnik.includes("\u001b"), "ubezni znaki terminala ne pridejo v dnevnik");
      assert.equal(ziv(e.pid), false);
      await new Promise((r) => setImmediate(r));
      assert.equal(teceAcp(e.root, ID), false);
    } finally {
      await e.pocisti();
    }
  });

  it("»Zavrni« in iztek roka: dejanja ni", async () => {
    for (const rok of [undefined, 150]) {
      const e = await zagon("vprasa", rok ? { rokVprasanjaMs: rok } : {});
      try {
        if (!rok) {
          const v = await e.vprasanje();
          await odgovoriNaVprasanje(e.root, v.id, "zavrni", v.zgostitev, "lastnik");
        }
        await e.izid;
        assert.equal(e.ima("b.txt"), false);
      } finally {
        await e.pocisti();
      }
    }
  });

  it("agent, ki dejanje izvede brez vprasanja, je ustavljen in naloga ni uspela", async () => {
    const e = await zagon("samovoljno");
    try {
      const i = await e.izid;
      assert.equal(i.uspeh, false);
      assert.match(i.razlog, /brez Lininega dovoljenja/);
      assert.equal(ziv(e.pid), false);
      assert.equal(e.ima("pozneje.txt"), false);
      assert.match(stanjeVprasanjZaRoot(e.root).teki[0]!.vrstice.join("\n"), /Lina je ustavila agenta/);
    } finally {
      await e.pocisti();
    }
  });

  it("preklic ustavi tudi agenta, ki SIGTERM prezre; odprto vprasanje je zavrnjeno in pozen »dovoli« ne velja", async () => {
    const e = await zagon("trmast");
    try {
      const v = await e.vprasanje();
      const z = Date.now();
      assert.equal(ustaviAcp(e.root, ID), true);
      assert.equal((await e.izid).razlog, "preklicano");
      assert.ok(Date.now() - z < 4000);
      assert.equal(ziv(e.pid), false);
      await assert.rejects(odgovoriNaVprasanje(e.root, v.id, "dovoli", v.zgostitev, "lastnik"));
      assert.equal(e.ima("b.txt"), false);
    } finally {
      await e.pocisti();
    }
  });

  it("najdaljsi cas teka ustavi agenta; posrednik se zapre ob koncu in ob neuspelem zagonu", async () => {
    let zaprto = 0;
    const e = await zagon("vprasa", { najvecMs: 300, zapri: () => zaprto++ });
    try {
      assert.match((await e.izid).razlog, /najdaljsi cas/);
      assert.equal(zaprto, 1);
      await assert.rejects(zazeniAcp(e.root, "fedcba9876543210", ["/ni/programa"], e.delovna, {}, "x", { ime: "x", zapri: () => zaprto++ }));
      assert.equal(zaprto, 2);
    } finally {
      await e.pocisti();
    }
  });

  it("»Ustavi vse« doseze agente ACP; predolgo sporocilo agenta ustavi", async () => {
    const e = await zagon("vprasa");
    try {
      await e.vprasanje();
      ustaviVseVLini();
      assert.equal((await e.izid).uspeh, false);
      assert.equal(ziv(e.pid), false);
    } finally {
      await e.pocisti();
    }
    const d = await zagon("predolgo");
    try {
      assert.match((await d.izid).razlog, /predolgo/);
    } finally {
      await d.pocisti();
    }
  });
});
