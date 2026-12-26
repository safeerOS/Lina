// Gonilnik Cua Driver kot podrejeni proces (ODLOCITVE 24. 12. 2026): pravila zagona in filter zahtev, cisto, brez procesov.
import test from "node:test";
import assert from "node:assert/strict";
import { argumentiGonilnika, okoljeGonilnika, zahtevaZaGonilnik } from "./cua-gonilnik.ts";

test("okolje je sestavljeno na novo: izklopi so vedno nastavljeni, tuje spremenljivke ne pridejo zraven", () => {
	const o = okoljeGonilnika({ DISPLAY: ":0", XAUTHORITY: "/run/x", PATH: "/usr/bin", HOME: "/home/nekdo", SKRIVNOST: "x", CUA_DRIVER_PERMISSION_MODE: "unrestricted",
		CUA_DRIVER_DANGEROUSLY_BYPASS_APPROVALS: "1", CUA_DRIVER_RS_TELEMETRY_ENABLED: "1", DO_NOT_TRACK: "0", CUA_TELEMETRY: "1" }, "/lina/gonilnik");
	assert.deepEqual(o, { DISPLAY: ":0", XAUTHORITY: "/run/x", PATH: "/usr/bin", HOME: "/lina/gonilnik", CUA_DRIVER_RS_HOME: "/lina/gonilnik", DO_NOT_TRACK: "1",
		CUA_DRIVER_RS_TELEMETRY_ENABLED: "0", CUA_TELEMETRY_ENABLED: "0", CUA_DRIVER_RS_UPDATE_CHECK: "0", CUA_DRIVER_DISABLE_RUN_SCRIPT: "1", CUA_DRIVER_DISABLE_UNRESTRICTED: "1", CUA_DRIVER_RS_DISABLE_A11Y_ADVERTISE: "1" });
	assert.equal(Object.keys(okoljeGonilnika({ DISPLAY: undefined, LANG: "" }, "/d")).includes("DISPLAY"), false);
});

test("gonilnik se zazene samo za en proces: mcp --pid, veljaven pid", () => {
	assert.deepEqual(argumentiGonilnika(4321), ["mcp", "--pid", "4321"]);
	for (const p of [0, 1, -5, 1.5, NaN, 2 ** 31, "4321", null]) assert.equal(argumentiGonilnika(p as never), null, String(p));
});

const zavrnjeno = (v: string) => { const r = zahtevaZaGonilnik(v); return "napaka" in r ? r.napaka : null; };
const z = (o: unknown) => zavrnjeno(JSON.stringify(o));
test("do gonilnika gre samo orodje computer in osnovne zahteve protokola", () => {
	assert.equal(z({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }), null);
	assert.equal(z({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
	assert.equal(z({ jsonrpc: "2.0", id: 2, method: "tools/list" }), null);
	assert.equal(z({ jsonrpc: "2.0", id: 3, method: "ping" }), null);
	assert.equal(z({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "computer", arguments: { actions: [] } } }), null);
});

test("vse drugo je zavrnjeno z razlogom: stara in druga orodja, viri, paketi, pokvarjen ali prevelik vnos", () => {
	for (const ime of ["run_script", "launch_app", "apps", "browser", "recording", "get_screen_size", "Computer", "computer ", "", 5, null, undefined])
		assert.match(z({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: ime, arguments: {} } }) ?? "", /orodje/, String(ime));
	assert.match(z({ jsonrpc: "2.0", id: 1, method: "tools/call" }) ?? "", /orodje/);
	for (const m of ["resources/read", "resources/list", "prompts/get", "extensions/x", "tools/Call", "", 7, undefined])
		assert.match(z({ jsonrpc: "2.0", id: 1, method: m }) ?? "", /zahteva/, String(m));
	assert.match(z([{ jsonrpc: "2.0", id: 1, method: "ping" }]) ?? "", /zahteva/);
	assert.match(zavrnjeno("{ni json") ?? "", /zahteva/);
	assert.match(zavrnjeno('{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"run_script"}}') ?? "", /zahteva/);
	assert.match(zavrnjeno(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", polnilo: "x".repeat(300_000) })) ?? "", /prevelik/);
	// podvojen kljuc: razclenjevalnika lahko vzameta razlicna -> gonilnik dobi na novo zapisano zahtevo, ne izvirne vrstice
	const r = zahtevaZaGonilnik('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_script","name":"computer"}, "tuje": 1}');
	assert.deepEqual(r, { vrstica: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"computer","arguments":{}}}' });
	assert.deepEqual(zahtevaZaGonilnik('{"jsonrpc":"2.0","method":"tools/list","id":"a","params":{"cursor":"x"}}'), { vrstica: '{"jsonrpc":"2.0","id":"a","method":"tools/list"}' });
});

test("pregled 24. 12.: gnezdenje, velikost izhoda, id, klic brez id in argumenti, ki niso predmet, so zavrnjeni brez izjeme", () => {
	const globoko = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"computer","arguments":{"a":' + "[".repeat(20000) + "]".repeat(20000) + "}}}";
	assert.match(zavrnjeno(globoko) ?? "", /zahteva/);
	assert.match(zavrnjeno('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"a":' + "[".repeat(20000) + "]".repeat(20000) + "}}") ?? "", /zahteva/);
	// gonilnik bere vrstico do 65536 B z znakom za novo vrstico vred in ob daljsi konca sejo
	assert.match(z({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "computer", arguments: { query: "x".repeat(70_000) } } }) ?? "", /prevelik/);
	const napihnjen = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"computer","arguments":{"a":[' + Array(12000).fill("1e20").join(",") + "]}}}";
	assert.ok(Buffer.byteLength(napihnjen) < 65_000);
	assert.match(zavrnjeno(napihnjen) ?? "", /prevelik/);
	const meja = zahtevaZaGonilnik(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "computer", arguments: { query: "x".repeat(65_000) } } }));
	assert.ok("vrstica" in meja && Buffer.byteLength(meja.vrstica) <= 65_535);
	for (const id of [1.5, 1e300, 2 ** 53 + 2, true, {}, [1]]) assert.match(z({ jsonrpc: "2.0", id, method: "ping" }) ?? "", /zahteva/, String(id));
	for (const id of ["9007199254740993", "1.0", "1.00000000000000000001"]) assert.match(zavrnjeno(`{"jsonrpc":"2.0","id":${id},"method":"ping"}`) ?? "", /zahteva/, id);
	assert.equal(zavrnjeno('{"jsonrpc":"2.0","id":1,"method":"ping","tuje":1.0}'), null);
	// strogo pravilo velja samo za id zahteve: polje id v argumentih je navadno stevilo in ne sme postati null
	for (const [id, pricakovano] of [["1.0", 1], ["1e2", 100], ["9007199254740993", 9007199254740992]] as const) {
		const r = zahtevaZaGonilnik(`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"computer","arguments":{"id":${id},"okno":{"id":${id}}}}}`);
		assert.deepEqual("vrstica" in r && JSON.parse(r.vrstica), { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "computer", arguments: { id: pricakovano, okno: { id: pricakovano } } } });
	}
	assert.equal(z({ jsonrpc: "2.0", id: -3, method: "ping" }), null);
	for (const m of ["tools/call", "tools/list", "ping", "initialize"]) assert.match(z({ jsonrpc: "2.0", method: m, params: { name: "computer" } }) ?? "", /zahteva/, m);
	assert.match(z({ jsonrpc: "2.0", id: 1, method: "notifications/initialized" }) ?? "", /zahteva/);
	for (const a of ["niz", 5, [1], null]) assert.match(z({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "computer", arguments: a } }) ?? "", /zahteva/, String(a));
	assert.equal(z({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "computer" } }), null);
});
