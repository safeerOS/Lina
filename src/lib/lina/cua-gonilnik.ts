/**
 * Cua Driver kot podrejeni proces Line (lastnik 24. 12. 2026): cista pravila, brez procesov in diska.
 * Programe zazene Lina; gonilnik upravlja samo okna enega potrjenega procesa (»mcp --pid«), model dobi samo orodje computer.
 * Izmerjeno na izdaji 0.85.0: navadni »mcp« sprejme tudi neizpisana stara orodja (run_script, launch_app ...), »--pid« jih zavrne;
 * filter spodaj je druga plast in velja tudi, ce se to v naslednji izdaji spremeni.
 */

/** Edino, kar gonilnik podeduje: dostop do zaslona. Vse drugo (tudi CUA_*) ostane zunaj. */
const PODEDOVANO = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "XDG_CURRENT_DESKTOP", "PATH", "LANG"] as const;

/** Okolje okolja ima prednost pred shranjeno nastavitvijo gonilnika, zato izklopi veljajo ne glede na datoteke v domu. */
const IZKLOPI = {
	DO_NOT_TRACK: "1",
	CUA_DRIVER_RS_TELEMETRY_ENABLED: "0",
	CUA_TELEMETRY_ENABLED: "0",
	CUA_DRIVER_RS_UPDATE_CHECK: "0",
	CUA_DRIVER_DISABLE_RUN_SCRIPT: "1",
	CUA_DRIVER_DISABLE_UNRESTRICTED: "1",
	// brez tega gonilnik ob zagonu vklopi dostopnost cele seje (na nekaterih namizjih zazene bralnik zaslona); cena: drevesa Chromium/Electron so lahko prazna
	CUA_DRIVER_RS_DISABLE_A11Y_ADVERTISE: "1",
} as const;

export function okoljeGonilnika(osnova: Record<string, string | undefined>, dom: string): Record<string, string> {
	const o: Record<string, string> = {};
	for (const k of PODEDOVANO) if (osnova[k]) o[k] = osnova[k];
	return { ...o, HOME: dom, CUA_DRIVER_RS_HOME: dom, ...IZKLOPI };
}

/** pid 1 in vse, kar ni pozitivno 31-bitno celo stevilo, ni okno uporabnikovega programa. */
export function argumentiGonilnika(pid: number): string[] | null {
	return Number.isInteger(pid) && pid > 1 && pid < 2 ** 31 ? ["mcp", "--pid", String(pid)] : null;
}

/** Gonilnik bere vrstico do 65536 B z znakom za novo vrstico vred (live/transport.rs) in ob daljsi konca sejo. */
export const NAJVEC_ZAHTEVE_B = 65_535;
const jeId = (x: unknown): x is string | number => typeof x === "string" || (typeof x === "number" && Number.isSafeInteger(x));
const jePredmet = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const NEVELJAVNA = { napaka: "Neveljavna zahteva." };

/**
 * Ena vrstica JSON-RPC odjemalca -> vrstica za gonilnik ali razlog zavrnitve. Zaprt svet: dovoljeno je nasteto, ne prepovedano.
 * Gonilnik dobi na novo zapisano zahtevo z znanimi polji, nikoli izvirne vrstice (podvojeni kljuci, tuja polja).
 */
export function zahtevaZaGonilnik(vrstica: string): { vrstica: string } | { napaka: string } {
	if (Buffer.byteLength(vrstica) > NAJVEC_ZAHTEVE_B) return { napaka: "Zahteva je prevelika." };
	let izhod: unknown;
	try {
		// stevilo, ki ga JSON.parse zaokrozi (id nad 2^53), se spremeni: primerjava z izvirnim zapisom ga zavrne.
		// Zapomni si predmet, v katerem je tak id: zavrnjen je samo id zahteve, ne polje id nekje v argumentih.
		const spremenjenId = new Set<unknown>();
		const z: unknown = JSON.parse(vrstica, function (this: unknown, k, v, c?: { source?: string }) {
			if (k === "id" && typeof v === "number" && c?.source !== undefined && c.source !== String(v)) spremenjenId.add(this);
			return v;
		});
		if (!jePredmet(z)) return NEVELJAVNA;
		const { id, method, params } = z;
		if (method === "notifications/initialized") izhod = id === undefined ? { jsonrpc: "2.0", method } : null;
		else if (!jeId(id) || spremenjenId.has(z)) izhod = null; // brez id gonilnik klic tiho prezre
		else if (method === "tools/list" || method === "ping") izhod = { jsonrpc: "2.0", id, method };
		else if (method === "initialize") izhod = { jsonrpc: "2.0", id, method, params: jePredmet(params) ? params : {} };
		else if (method !== "tools/call") return { napaka: "Ta zahteva do gonilnika ni dovoljena." };
		else if (!jePredmet(params) || params.name !== "computer") return { napaka: "To orodje gonilnika ni dovoljeno." };
		else if (params.arguments !== undefined && !jePredmet(params.arguments)) izhod = null;
		else izhod = { jsonrpc: "2.0", id, method, params: { name: "computer", arguments: params.arguments ?? {} } };
		if (izhod === null) return NEVELJAVNA;
		const v = JSON.stringify(izhod);
		return Buffer.byteLength(v) > NAJVEC_ZAHTEVE_B ? { napaka: "Zahteva je prevelika." } : { vrstica: v };
	} catch {
		return NEVELJAVNA; // pokvarjen JSON ali pregloboko gnezdenje (RangeError)
	}
}
