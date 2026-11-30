import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ustvariOdjemalecSpomina } from "./spomin-odjemalec.ts";
import { prazenSpomin, uporabiPopravek, type PopravekSpomina, type SpominVmesnika } from "./spomin-vmesnika.ts";

// NALOGA-58 (pregled 3): odjemalec spomina - predpomnilnik, vrstni red z »Pozabi«, zastareli odgovori in casovniki.
function laznStreznik(zacetno: SpominVmesnika = prazenSpomin()) {
  let stanje = zacetno;
  const dnevnik: string[] = [];
  const zadrzani: Array<() => void> = [];
  let zadrzi = false;
  let pade = false;
  const odgovor = <T,>(v: () => T) =>
    new Promise<T>((res, rej) => {
      const koncaj = () => (pade ? rej(new Error("omrezje")) : res(v()));
      if (zadrzi) zadrzani.push(koncaj);
      else queueMicrotask(koncaj);
    });
  return {
    dnevnik,
    stanje: () => stanje,
    zadrzi: (v: boolean) => {
      zadrzi = v;
    },
    pade: (v: boolean) => {
      pade = v;
    },
    spusti: () => zadrzani.splice(0).forEach((f) => f()),
    fn: {
      preberi: () => odgovor(() => stanje),
      shrani: (p: PopravekSpomina) => {
        dnevnik.push(`shrani ${JSON.stringify(p)}`);
        return odgovor(() => (stanje = uporabiPopravek(stanje, p)));
      },
      pozabi: () => {
        dnevnik.push("pozabi");
        return odgovor(() => (stanje = prazenSpomin(stanje.zapomni)));
      },
    },
  };
}

function rocniCasovnik() {
  const cakajoci = new Map<number, () => void>();
  let id = 0;
  return {
    nastavi: (f: () => void) => {
      cakajoci.set(++id, f);
      return id;
    },
    pocisti: (x: unknown) => {
      cakajoci.delete(x as number);
    },
    sprozi: () => {
      const vsi = [...cakajoci.values()];
      cakajoci.clear();
      vsi.forEach((f) => f());
    },
  };
}

const pocakaj = () => new Promise((r) => setImmediate(r));

describe("NALOGA-58 odjemalec spomina", () => {
  it("zapis se takoj vidi v predpomnilniku (ponovno odprt zaslon dobi zadnji osnutek, ne starega)", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    o.zapomni({ osnutek: "pol stavka" });
    assert.equal((await o.nalozi()).osnutek, "pol stavka", "pred posiljanjem");
    s.zadrzi(true);
    c.sprozi(); // prvi zapis (»pol stavka«) na poti
    o.zapomni({ osnutek: "" }); // sporocilo poslano
    assert.equal((await o.nalozi()).osnutek, "", "poslano sporocilo se ne vrne kot osnutek");
    s.zadrzi(false);
    s.spusti(); // odgovor prvega zapisa (z »pol stavka«) pride zdaj
    await pocakaj();
    assert.equal((await o.nalozi()).osnutek, "", "zapozneli odgovor ne vrne starega osnutka");
    c.sprozi();
    await pocakaj();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"pol stavka"}', 'shrani {"osnutek":""}']);
    assert.equal(s.stanje().osnutek, "");
  });

  it("dve posiljanji na poti: streznik ju dobi po vrsti, »Pozabi« pocaka obe", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    s.zadrzi(true);
    o.zapomni({ osnutek: "A" });
    c.sprozi();
    o.zapomni({ osnutek: "AB" });
    c.sprozi();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"A"}'], "drugo pocaka prvo");
    const pozabi = o.pozabiVse();
    s.zadrzi(false);
    for (let i = 0; i < 6; i++) {
      s.spusti();
      await pocakaj();
    }
    await pozabi;
    assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"A"}', 'shrani {"osnutek":"AB"}', "pozabi"]);
    assert.equal(s.stanje().osnutek, "");
    assert.equal((await o.nalozi()).osnutek, "");
  });

  it("izklop med zapisom na poti: zapis gre pred izklopom, potem nic vec", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    o.zapomni({ stran: "koledar" });
    c.sprozi();
    await o.nastaviZapomni(false);
    o.zapomni({ stran: "imenik" });
    c.sprozi();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"stran":"koledar"}', 'shrani {"zapomni":false}']);
    assert.deepEqual(s.stanje(), prazenSpomin(false));
  });

  it("neuspel »Pozabi« javi napako; naslednji zapisi delujejo", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    s.pade(true);
    await assert.rejects(o.pozabiVse());
    s.pade(false);
    o.zapomni({ stran: "imenik" });
    c.sprozi();
    await pocakaj();
    assert.equal(s.stanje().stran, "imenik");
  });

  it("»Pozabi« pocaka zapis na poti; zastarel odgovor ne prepise pozabljenega stanja", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    o.zapomni({ stran: "pogovor", osnutek: "skrivno" });
    s.zadrzi(true);
    c.sprozi(); // posiljanje na poti, odgovor zadrzan
    const pozabi = o.pozabiVse();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"stran":"pogovor","osnutek":"skrivno"}'], "pozabi se ne poslje pred koncem zapisa");
    s.zadrzi(false);
    s.spusti();
    await pozabi;
    assert.deepEqual(s.dnevnik, ['shrani {"stran":"pogovor","osnutek":"skrivno"}', "pozabi"]);
    assert.deepEqual(s.stanje(), prazenSpomin(true));
    const p = await o.nalozi();
    assert.equal(p.osnutek, "");
    assert.equal(p.stran, null);
  });

  it("zapis iz zamika, ki se je zacel pred »Pozabi«, se zavrze (rod)", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    const rod = o.rodZdaj(); // npr. drsnik: zamik 300 ms se zacne
    await o.pozabiVse();
    o.zapomni({ drsniki: { nastavitve: 700 } }, rod); // zamik se izteče po »Pozabi«
    c.sprozi();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ["pozabi"]);
    assert.deepEqual((await o.nalozi()).drsniki, {});
    o.zapomni({ drsniki: { nastavitve: 50 } }); // nov zapis po »Pozabi« velja
    c.sprozi();
    await pocakaj();
    assert.deepEqual(s.stanje().drsniki, { nastavitve: 50 });
  });

  it("izklopljeno: nic se ne poslje; stikalo je znano sinhrono", async () => {
    const s = laznStreznik(prazenSpomin(false));
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    assert.equal(o.zapomniVklopljen(), true, "pred nalaganjem privzeto lastnika");
    await o.nalozi();
    assert.equal(o.zapomniVklopljen(), false);
    o.zapomni({ stran: "koledar" });
    c.sprozi();
    await pocakaj();
    assert.deepEqual(s.dnevnik, []);
    await o.nastaviZapomni(true);
    assert.equal(o.zapomniVklopljen(), true);
  });

  it("neuspelo branje ne obnovi nicesar in se ne predpomni (naslednji klic poskusi znova)", async () => {
    const s = laznStreznik({ ...prazenSpomin(), stran: "imenik" });
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
    s.pade(true);
    const prvo = await o.nalozi();
    assert.equal(prvo.stran, null);
    assert.equal(prvo.zapomni, false, "ob napaki ni obnove");
    s.pade(false);
    assert.equal((await o.nalozi()).stran, "imenik");
  });
});
