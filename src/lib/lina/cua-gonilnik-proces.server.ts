/**
 * Vezava gonilnika oken (Cua Driver) na EN program, ki ga je zagnala Lina (lastnik 24. 12. 2026).
 * Cilj je ChildProcess, ne stevilka: pid nikoli ne pride od modela in ob izhodu programa se gonilnik zapre sam.
 * Modul NI povezan z modelom ali vrati dejanj: manjkata vprasanje enkrat na nalogo in omejitev dejanj znotraj computer.
 * shortcut: samo programi, ki jih zazene Lina; ze odprta okna zahtevajo primerjavo casa zagona procesa in so locen korak.
 */
import { ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { argumentiGonilnika, okoljeGonilnika, zahtevaZaGonilnik } from "./cua-gonilnik.ts";
import { McpOdjemalec } from "./mcp-odjemalec.server.ts";

export type Gonilnik = { klic(argumenti: Record<string, unknown>): Promise<unknown>; zapri(): Promise<void> };

export async function odpriGonilnik(o: { program: string; cilj: ChildProcess; rokMs?: number }): Promise<Gonilnik> {
	if (!path.isAbsolute(o.program)) throw new Error("Pot do gonilnika mora biti absolutna.");
	const pid = o.cilj.pid;
	if (pid === undefined || o.cilj.exitCode !== null || o.cilj.signalCode !== null) throw new Error("Program, katerega okna naj gonilnik upravlja, ne tece.");
	// Lina sama in njen stars nista cilj: model bi sicer upravljal Linino potrditveno okno
	const argumenti = pid === process.pid || pid === process.ppid ? null : argumentiGonilnika(pid);
	if (!argumenti) throw new Error("Ta proces ni dovoljen cilj gonilnika.");
	// Lazni predmet z isto stevilko bi gonilnik vezal na tuj ziv proces; stevilka sama ni rocaj.
	if (!(o.cilj instanceof ChildProcess)) throw new Error("Cilj mora biti proces, ki ga je zagnala Lina.");
	try {
		process.kill(pid, 0);
	} catch {
		throw new Error("Program, katerega okna naj gonilnik upravlja, ne tece.");
	}

	// svez zaseben dom (0700): gonilnik tam isce nastavitve in razsiritve, zato ne sme biti uporabnikov
	const tece = () => o.cilj.exitCode === null && o.cilj.signalCode === null;
	const dom = await mkdtemp(path.join(os.tmpdir(), "lina-gonilnik-"));
	let odjemalec: McpOdjemalec | null = null;
	let zaprto: Promise<void> | null = null;
	// nikoli se ne zavrne: klice ga tudi dogodek »exit« cilja, kjer napake nihce ne ujame
	// shortcut: dom, ki ga gonilnik zaklene (mapa brez pravice pisanja), ostane v zacasni mapi; pocisti, ce se to pri pravem gonilniku pokaze
	const obKoncuCilja = () => void zapri();
	const zapri = (): Promise<void> =>
		(zaprto ??= (o.cilj.off("exit", obKoncuCilja), odjemalec?.zapri() ?? Promise.resolve())
			.catch(() => {})
			.then(() => rm(dom, { recursive: true, force: true }))
			.catch(() => {}));
	try {
		odjemalec = new McpOdjemalec({ id: "cua-gonilnik", prevoz: "stdio", ukaz: o.program, argumenti, okolje: okoljeGonilnika(process.env, dom), dovoljenaOrodja: ["computer"], rokMs: o.rokMs ?? 15_000, najvecBajtov: 4 * 1024 * 1024, lastnaSkupina: true });
		o.cilj.once("exit", obKoncuCilja);
		// cilj se je lahko koncal med pripravo doma, pred narocilom na »exit«: gonilnik bi tedaj upravljal tuj proces z isto stevilko
		if (!tece()) throw new Error("Program, katerega okna naj gonilnik upravlja, ne tece.");
		await odjemalec.inicializiraj();
		const orodja = await odjemalec.seznamOrodij();
		if (orodja.zavrnjenaImena.length > 0 || orodja.dovoljena.length !== 1) throw new Error("Gonilnik ne ponuja samo orodja computer.");
	} catch (e) {
		await zapri();
		throw e;
	}
	const gonilnik = odjemalec;
	return {
		async klic(a) {
			if (zaprto || !tece()) throw new Error("Gonilnik je zaprt.");
			const z = zahtevaZaGonilnik(JSON.stringify({ jsonrpc: "2.0", id: Number.MAX_SAFE_INTEGER, method: "tools/call", params: { name: "computer", arguments: a } }));
			if ("napaka" in z) throw new Error(z.napaka);
			return gonilnik.pokliciOrodje("computer", (JSON.parse(z.vrstica) as { params: { arguments: Record<string, unknown> } }).params.arguments);
		},
		zapri,
	};
}
