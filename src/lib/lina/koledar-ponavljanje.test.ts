// Ponavljanje in casovni pas zapisov koledarja (NACRT v65, V1 korak 1): cisti izracun, brez shrambe.
import test from "node:test";
import assert from "node:assert/strict";
import { naslednja, shranjenihPasov, stenski, trenutek, veljavenPas, veljavnoPonavljanje, type Ponavljanje } from "./koledar-ponavljanje.ts";

const LJ = "Europe/Ljubljana";
const utc = (s: string) => Date.parse(s + ":00Z");

test("stenski cas v pasu -> trenutek in nazaj, pozimi in poleti", () => {
	assert.equal(trenutek("2027-01-15T08:00", LJ), utc("2027-01-15T07:00"));
	assert.equal(trenutek("2027-07-15T08:00", LJ), utc("2027-07-15T06:00"));
	assert.equal(stenski(utc("2027-07-15T06:00"), LJ), "2027-07-15T08:00");
	assert.equal(trenutek("2027-01-15T08:00", "America/New_York"), utc("2027-01-15T13:00"));
	assert.equal(stenski(utc("2027-01-14T23:30"), LJ), "2027-01-15T00:30");
});

test("ura, ki je ob premiku na poletni cas ni, zvoni uro pozneje; podvojena ura velja prvic", () => {
	// 28. 3. 2027 ob 02:00 skoci na 03:00: 02:30 ne obstaja
	assert.equal(trenutek("2027-03-28T02:30", LJ), utc("2027-03-28T01:30"));
	assert.equal(stenski(trenutek("2027-03-28T02:30", LJ)!, LJ), "2027-03-28T03:30");
	// 31. 10. 2027 je 02:30 dvakrat: velja prva (poletna)
	assert.equal(trenutek("2027-10-31T02:30", LJ), utc("2027-10-31T00:30"));
});

test("neveljaven cas, pas ali ponavljanje je null", () => {
	assert.equal(trenutek("2027-02-31T08:00", LJ), null);
	assert.equal(trenutek("jutri", LJ), null);
	assert.equal(trenutek("2027-01-15T08:00", "Evropa/Ljubno"), null);
	assert.equal(veljavenPas("Evropa/Ljubno"), false);
	assert.equal(veljavenPas(LJ), true);
	for (const p of [null, "dan", {}, { vrsta: "ura", vsakih: 1 }, { vrsta: "dan", vsakih: 0 }, { vrsta: "dan", vsakih: 1.5 }, { vrsta: "dan", vsakih: 1001 },
		{ vrsta: "teden", vsakih: 1, dnevi: [] }, { vrsta: "teden", vsakih: 1, dnevi: [7] }, { vrsta: "teden", vsakih: 1, dnevi: [1, 1] }, { vrsta: "mesec", vsakih: 1, dan: 32 }, { vrsta: "mesec", vsakih: 1, dan: 0 }])
		assert.equal(veljavnoPonavljanje(p), null, JSON.stringify(p));
	assert.deepEqual(veljavnoPonavljanje({ vrsta: "teden", vsakih: 2, dnevi: [3, 1], tuje: "x" }), { vrsta: "teden", vsakih: 2, dnevi: [1, 3] });
	assert.deepEqual(veljavnoPonavljanje({ vrsta: "mesec", vsakih: 1, dan: 31 }), { vrsta: "mesec", vsakih: 1, dan: 31 });
	assert.equal(naslednja("2027-01-15T08:00", LJ, { vrsta: "ura", vsakih: 1 } as never, 0), null);
});

test("vsak dan ob 8h ostane ob 8h po stenski uri tudi cez premik ure", () => {
	const p = { vrsta: "dan", vsakih: 1 } as const;
	assert.equal(naslednja("2027-03-26T08:00", LJ, p, trenutek("2027-03-27T08:00", LJ)!), "2027-03-28T08:00");
	assert.equal(trenutek("2027-03-28T08:00", LJ)! - trenutek("2027-03-27T08:00", LJ)!, 23 * 3600_000);
	// trenutek tocno ob pojavitvi: velja naslednja; tik pred njo: ta
	assert.equal(naslednja("2027-03-26T08:00", LJ, p, trenutek("2027-03-27T08:00", LJ)! - 1), "2027-03-27T08:00");
	// pred zacetkom je prva pojavitev zacetek sam
	assert.equal(naslednja("2027-03-26T08:00", LJ, p, 0), "2027-03-26T08:00");
	assert.equal(naslednja("2027-03-26T08:00", LJ, { vrsta: "dan", vsakih: 3 }, trenutek("2027-03-27T00:00", LJ)!), "2027-03-29T08:00");
});

test("polnoc: dan pojavitve je dan v pasu zapisa, ne v UTC", () => {
	const p = { vrsta: "dan", vsakih: 1 } as const;
	assert.equal(naslednja("2027-06-01T00:00", LJ, p, utc("2027-06-01T22:30")), "2027-06-03T00:00");
	assert.equal(naslednja("2027-06-01T00:00", LJ, p, utc("2027-06-01T21:59")), "2027-06-02T00:00");
});

test("tedensko: brez dni isti dan v tednu, z dnevi samo v vsakem n-tem tednu", () => {
	// 4. 1. 2027 je ponedeljek
	assert.equal(naslednja("2027-01-04T09:00", LJ, { vrsta: "teden", vsakih: 1 }, trenutek("2027-01-04T09:00", LJ)!), "2027-01-11T09:00");
	const p: Ponavljanje = { vrsta: "teden", vsakih: 2, dnevi: [1, 3] }; // ponedeljek in sreda vsak drugi teden
	assert.equal(naslednja("2027-01-04T09:00", LJ, p, trenutek("2027-01-04T09:00", LJ)!), "2027-01-06T09:00");
	assert.equal(naslednja("2027-01-04T09:00", LJ, p, trenutek("2027-01-06T09:00", LJ)!), "2027-01-18T09:00");
	// zacetek v sredo: ponedeljek istega tedna je ze mimo in ne steje
	assert.equal(naslednja("2027-01-06T09:00", LJ, p, 0), "2027-01-06T09:00");
	// nedelja (0) spada v teden, ki se zacne v ponedeljek
	assert.equal(naslednja("2027-01-04T09:00", LJ, { vrsta: "teden", vsakih: 2, dnevi: [0] }, 0), "2027-01-10T09:00");
	assert.equal(naslednja("2027-01-04T09:00", LJ, { vrsta: "teden", vsakih: 2, dnevi: [0] }, trenutek("2027-01-10T09:00", LJ)!), "2027-01-24T09:00");
});

test("mesecno 31.: v krajsem mesecu zadnji dan, potem spet 31.", () => {
	const p = { vrsta: "mesec", vsakih: 1 } as const;
	const po = (s: string) => trenutek(s, LJ)!;
	assert.equal(naslednja("2027-01-31T10:00", LJ, p, po("2027-01-31T10:00")), "2027-02-28T10:00");
	assert.equal(naslednja("2027-01-31T10:00", LJ, p, po("2027-02-28T10:00")), "2027-03-31T10:00");
	assert.equal(naslednja("2027-01-31T10:00", LJ, p, po("2027-03-31T10:00")), "2027-04-30T10:00");
	assert.equal(naslednja("2028-01-31T10:00", LJ, p, po("2028-01-31T10:00")), "2028-02-29T10:00");
	// izrecni dan v mesecu, vsake tri mesece, cez novo leto
	assert.equal(naslednja("2027-11-05T10:00", LJ, { vrsta: "mesec", vsakih: 3, dan: 15 }, 0), "2027-11-15T10:00");
	assert.equal(naslednja("2027-11-05T10:00", LJ, { vrsta: "mesec", vsakih: 3, dan: 15 }, po("2027-11-15T10:00")), "2028-02-15T10:00");
	// dan pred zacetkom v prvem mesecu ne steje
	assert.equal(naslednja("2027-11-20T10:00", LJ, { vrsta: "mesec", vsakih: 1, dan: 15 }, 0), "2027-12-15T10:00");
});

test("letno 29. 2.: v navadnem letu 28. 2., v prestopnem spet 29. 2.", () => {
	const p = { vrsta: "leto", vsakih: 1 } as const;
	assert.equal(naslednja("2028-02-29T07:00", LJ, p, trenutek("2028-02-29T07:00", LJ)!), "2029-02-28T07:00");
	assert.equal(naslednja("2028-02-29T07:00", LJ, p, trenutek("2031-02-28T07:00", LJ)!), "2032-02-29T07:00");
});

test("star zacetek ne pomeni dolge zanke", () => {
	const t0 = performance.now();
	assert.equal(naslednja("1990-01-01T08:00", LJ, { vrsta: "dan", vsakih: 1 }, trenutek("2027-06-01T09:00", LJ)!), "2027-06-02T08:00");
	assert.equal(naslednja("1990-01-01T08:00", LJ, { vrsta: "teden", vsakih: 2, dnevi: [1] }, trenutek("2027-06-01T09:00", LJ)!), "2027-06-14T08:00"); // 7. 6. je 1953. teden od zacetka (lih)
	assert.equal(naslednja("1990-01-31T08:00", LJ, { vrsta: "mesec", vsakih: 1 }, trenutek("2027-06-01T09:00", LJ)!), "2027-06-30T08:00");
	assert.ok(performance.now() - t0 < 200);
});

test("vhod zunaj let 1970-9999 je null, nikoli izjema ali niz napacne oblike", () => {
	const p = { vrsta: "dan", vsakih: 1 } as const;
	for (const po of [8640000000000001, 1e16, Number.MAX_VALUE, 2.6e14])
		assert.equal(naslednja("2027-01-01T08:00", LJ, p, po), null, String(po));
	for (const ms of [1e16, -1e16, 8.64e15, 2.6e14, -8.64e15, -1, NaN])
		assert.equal(stenski(ms, LJ), null, String(ms));
	assert.equal(trenutek("0000-06-15T08:00", "UTC"), null);
	assert.equal(trenutek("1969-12-31T23:00", "UTC"), null);
	assert.equal(naslednja("1960-05-05T08:00", LJ, { vrsta: "leto", vsakih: 1 }, 0), null);
	assert.equal(naslednja("9999-12-31T08:00", LJ, p, trenutek("9999-12-31T08:00", LJ)!), null);
	assert.equal(naslednja("2027-01-01T08:00", LJ, p, -1e16), "2027-01-01T08:00");
});

test("pas je ime IANA, ne odmik; razlicni zapisi imena ne polnijo predpomnilnika", () => {
	for (const pas of ["+01:00", "+23:59", "", "Europe/Ljubljana ", "x".repeat(65)])
		assert.equal(veljavenPas(pas), false, pas);
	assert.equal(veljavenPas("UTC"), true);
	assert.equal(veljavenPas("America/Argentina/Buenos_Aires"), true);
	assert.equal(veljavenPas("Etc/GMT+5"), true);
	// poraba pomnilnika je odvisna od razlicice Node (izmerjeno 24. 12. 2026: 20 ali 84 MB), zato steje stevilo shranjenih oblikovalcev
	for (let i = 0; i < 500; i++) veljavenPas("Europe/Ljubljana".replace(/[a-z]/g, (c, j) => ((i >> (j % 12)) & 1 ? c.toUpperCase() : c)));
	assert.ok(shranjenihPasov() <= 64, String(shranjenihPasov()));
	assert.equal(trenutek("2027-01-15T08:00", LJ), utc("2027-01-15T07:00"));
});
