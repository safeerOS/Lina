// Ponavljanje in casovni pas zapisov koledarja (0.2.65, V1 korak 1). Cisti izracun: brez shrambe, brez ure sistema.
// Cas zapisa je stenski cas "YYYY-MM-DDTHH:mm" v pasu IANA; ponavljanje racuna po stenskem koledarju tega pasu,
// zato »vsak dan ob 8h« ostane ob 8h tudi cez premik ure.

export type Ponavljanje = { vrsta: "dan" | "teden" | "mesec" | "leto"; vsakih: number; dnevi?: number[]; dan?: number };

const OBLIKA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DAN = 86_400_000;
const p2 = (n: number) => String(n).padStart(2, "0");
const zapis = (ms: number) => { const d = new Date(ms); return `${String(d.getUTCFullYear()).padStart(4, "0")}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };

const NAJVEC = 253_402_300_799_999; // 31. 12. 9999; Intl leta pred nasim stetjem izpise brez dobe, zato tudi nic pred 1970
/** Stenski cas kot »navidezni UTC« (ms); neveljaven datum (31. 2.) ali leto zunaj 1970-9999 je null. */
function polja(cas: string): number | null {
	const m = OBLIKA.exec(cas);
	if (!m) return null;
	const [l, me, d, h, mi] = m.slice(1).map(Number);
	const ms = new Date(0).setUTCFullYear(l, me - 1, d) + h * 3_600_000 + mi * 60_000;
	return l >= 1970 && zapis(ms) === cas ? ms : null;
}

const OBLIKOVALCI = new Map<string, Intl.DateTimeFormat | null>();
function oblikovalec(pas: string): Intl.DateTimeFormat | null {
	if (!OBLIKOVALCI.has(pas)) {
		if (OBLIKOVALCI.size >= 64) OBLIKOVALCI.clear(); // imena so veljavna v vseh zapisih velikih crk
		let f: Intl.DateTimeFormat | null = null;
		try {
			f = new Intl.DateTimeFormat("en-CA", { timeZone: pas, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
		} catch { /* neznan pas */ }
		OBLIKOVALCI.set(pas, f);
	}
	return OBLIKOVALCI.get(pas)!;
}

/** Za preizkus meje predpomnilnika. */
export const shranjenihPasov = (): number => OBLIKOVALCI.size;

export const veljavenPas = (pas: unknown): pas is string => typeof pas === "string" && /^[A-Za-z_]{1,32}(\/[A-Za-z0-9_+-]{1,32}){0,2}$/.test(pas) && oblikovalec(pas) !== null;

/** Odmik pasu od UTC v trenutku [ms], v ms. */
function odmik(ms: number, f: Intl.DateTimeFormat): number {
	const d = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
	return new Date(0).setUTCFullYear(d.year, d.month - 1, d.day) + d.hour * 3_600_000 + d.minute * 60_000 - Math.floor(ms / 60_000) * 60_000;
}

/** Stenski cas v pasu za trenutek. */
export function stenski(ms: number, pas: string): string | null {
	const f = veljavenPas(pas) ? oblikovalec(pas) : null;
	return f && ms >= 0 && ms <= NAJVEC ? zapis(Math.floor(ms / 60_000) * 60_000 + odmik(ms, f)) : null;
}

/** Trenutek stenskega casa v pasu. Podvojena ura (jeseni) velja prvic; ura, ki je ni (spomladi), se premakne za dolzino skoka naprej. */
export function trenutek(cas: unknown, pas: unknown): number | null {
	const g = typeof cas === "string" ? polja(cas) : null;
	const f = veljavenPas(pas) ? oblikovalec(pas) : null;
	if (g === null || !f) return null;
	const prej = odmik(g - DAN, f), potem = odmik(g + DAN, f);
	for (const o of [Math.max(prej, potem), Math.min(prej, potem)])
		if (odmik(g - o, f) === o) return g - o;
	return g - prej;
}

export function veljavnoPonavljanje(x: unknown): Ponavljanje | null {
	const p = x as Ponavljanje | null;
	if (!p || typeof p !== "object" || !["dan", "teden", "mesec", "leto"].includes(p.vrsta)) return null;
	if (!Number.isInteger(p.vsakih) || p.vsakih < 1 || p.vsakih > 1000) return null;
	const izid: Ponavljanje = { vrsta: p.vrsta, vsakih: p.vsakih };
	if (p.vrsta === "teden" && p.dnevi !== undefined) {
		const d = p.dnevi;
		if (!Array.isArray(d) || !d.length || d.some((n) => !Number.isInteger(n) || n < 0 || n > 6) || new Set(d).size !== d.length) return null;
		izid.dnevi = [...d].sort((a, b) => a - b);
	}
	if (p.vrsta === "mesec" && p.dan !== undefined) {
		if (!Number.isInteger(p.dan) || p.dan < 1 || p.dan > 31) return null;
		izid.dan = p.dan;
	}
	return izid;
}

/** [dan] v mesecu, v krajsem mesecu zadnji dan (31. -> 30., 29. 2. -> 28. 2.); mesec sme biti zunaj 0-11. */
function vMesecu(leto: number, mesec: number, dan: number, uraMs: number): number {
	const zadnji = new Date(Date.UTC(2000, 0, 1)).setUTCFullYear(leto, mesec + 1, 0);
	return new Date(0).setUTCFullYear(leto, mesec, Math.min(dan, new Date(zadnji).getUTCDate())) + uraMs;
}

/**
 * Prva pojavitev zapisa (stenski cas), katere trenutek je po [po] in ni pred zacetkom [cas]. Null ob neveljavnem vhodu.
 * Dnevi tedna: 0 = nedelja; teden se zacne v ponedeljek.
 */
export function naslednja(cas: string, pas: string, ponavljanje: Ponavljanje, po: number): string | null {
	const p = veljavnoPonavljanje(ponavljanje);
	const z = polja(cas);
	if (!p || z === null || trenutek(cas, pas) === null || !Number.isFinite(po) || po > NAJVEC) return null;
	const poStenski = polja(stenski(Math.max(po, 0), pas)!)!;
	const uraMs = ((z % DAN) + DAN) % DAN, zDan = z - uraMs;
	const d0 = new Date(z), l0 = d0.getUTCFullYear(), m0 = d0.getUTCMonth();
	const dP = new Date(poStenski);
	let kandidat: (k: number) => number;
	let k = 0;
	if (p.vrsta === "dan" || (p.vrsta === "teden" && !p.dnevi)) {
		const korak = (p.vrsta === "dan" ? 1 : 7) * p.vsakih * DAN;
		kandidat = (i) => z + i * korak;
		k = Math.floor((poStenski - z) / korak) - 1;
	} else if (p.vrsta === "teden") {
		// k steje dneve od ponedeljka zacetnega tedna; veljajo samo izbrani dnevi v vsakem n-tem tednu
		const ponedeljek = zDan - ((d0.getUTCDay() + 6) % 7) * DAN;
		const velja = (i: number) => Math.floor(i / 7) % p.vsakih === 0 && p.dnevi!.includes(new Date(ponedeljek + i * DAN).getUTCDay());
		k = Math.max(0, Math.floor((poStenski - ponedeljek) / DAN) - 1);
		for (let i = k; i < k + 7 * p.vsakih + 9; i++) {
			const s = zapis(ponedeljek + i * DAN + uraMs);
			if (velja(i) && ponedeljek + i * DAN + uraMs >= z && trenutek(s, pas)! > po) return s;
		}
		return null;
	} else if (p.vrsta === "mesec") {
		kandidat = (i) => vMesecu(l0, m0 + i * p.vsakih, p.dan ?? d0.getUTCDate(), uraMs);
		k = Math.floor(((dP.getUTCFullYear() - l0) * 12 + dP.getUTCMonth() - m0) / p.vsakih) - 1;
	} else {
		kandidat = (i) => vMesecu(l0 + i * p.vsakih, m0, d0.getUTCDate(), uraMs);
		k = Math.floor((dP.getUTCFullYear() - l0) / p.vsakih) - 1;
	}
	for (let i = Math.max(0, k); i < Math.max(0, k) + 6; i++) {
		const ms = kandidat(i), s = zapis(ms);
		if (ms >= z && trenutek(s, pas)! > po) return s;
	}
	return null;
}
