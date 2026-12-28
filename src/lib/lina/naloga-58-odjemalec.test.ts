import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ustvariVerigoObiskov } from "./predlogi.ts";
import { ustvariOdjemalecSpomina } from "./spomin-odjemalec.ts";
import { pozabiSpomin, prazenSpomin, razberiSpomin, uporabiPopravek, type PopravekSpomina, type SpominVmesnika } from "./spomin-vmesnika.ts";

// NALOGA-58 (pregled 3): odjemalec spomina - predpomnilnik, vrstni red z »Pozabi«, zastareli odgovori in casovniki.
let ura = Date.now();
let tek = 0; // enakomerna ura: prestavitev ure in spanje racunalnika je ne premakneta
Date.now = () => (tek++, ++ura); // vsak vpis in klik ima svoj cas, tudi ko preizkus tece hitreje od milisekunde
performance.now = () => (ura++, ++tek);
const brezCasa = (s: SpominVmesnika) => ({ ...s, vpisan: 0, izbrisano: 0, stikalo: 0 });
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
    stanje: () => brezCasa(stanje),
    zadrzi: (v: boolean) => {
      zadrzi = v;
    },
    pade: (v: boolean) => {
      pade = v;
    },
    spusti: () => zadrzani.splice(0).forEach((f) => f()),
    fn: {
      preberi: () => odgovor(() => stanje),
      shrani: (p: PopravekSpomina, prezivi?: boolean) => {
        const { osnutek, stran, podokna, drsniki, filtri, zapomni } = p;
        // znova gre samo osnutek: vse drugo mora prispeti, tudi ce se stran med potjo zapre
        const kako = osnutek === undefined ? (prezivi === false ? "propade" : "shrani") : prezivi ? "konec" : "shrani";
        dnevnik.push(`${kako} ${JSON.stringify({ osnutek, stran, podokna, drsniki, filtri, zapomni })}`);
        return odgovor(() => (stanje = uporabiPopravek(razberiSpomin(stanje), p)));
      },
      pozabi: (klik: number) => {
        dnevnik.push("pozabi");
        return odgovor(() => (stanje = pozabiSpomin(razberiSpomin(stanje), klik)));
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
    caka: () => cakajoci.size,
    sprozi: () => {
      const vsi = [...cakajoci.values()];
      cakajoci.clear();
      vsi.forEach((f) => f());
    },
  };
}

const pocakaj = () => new Promise((r) => setImmediate(r));

function nakljucno(seme: number) {
  return (n: number) => (seme = (seme * 48271) % 2147483647) % n;
}

/** Zahtevo streznik obdela in nato odgovori, v nakljucnem redu; pade lahko pred obdelavo (1) ali po njej (2: odgovor se izgubi). */
function nakljucnoOmrezje(nak: (n: number) => number) {
  const vTeku: Array<Array<() => void>> = [];
  let napake = true;
  return {
    brezNapak: () => void (napake = false),
    tece: () => vTeku.length > 0,
    zahteva: (obdelaj: () => unknown, nePride = () => {}) =>
      new Promise<unknown>((res, rej) => {
        const pade = napake ? nak(12) : 0;
        let izid: unknown;
        vTeku.push([() => void (pade === 1 ? nePride() : (izid = obdelaj())), () => (pade === 1 || pade === 2 ? rej(new Error("omrezje")) : res(izid))]);
      }),
    korak: () => {
      const z = vTeku[nak(vTeku.length || 1)];
      z?.shift()!();
      if (z?.length === 0) vTeku.splice(vTeku.indexOf(z), 1);
    },
  };
}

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
    await pocakaj();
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

  it("med tipkanjem caka en sam zapis: zamik se z vsakim vpisom zacne znova", () => {
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(laznStreznik().fn, { casovnik: cas });
    for (const osnutek of ["a", "ab", "abc"]) o.zapomni({ osnutek });
    assert.equal(cas.caka(), 1);
  });

  it("drugo posiljanje pocaka prvo in odnese zadnje stanje; kar ob »Pozabi« se caka, ne gre na pot", async () => {
    for (const pozabi of [false, true]) {
      const s = laznStreznik();
      const c = rocniCasovnik();
      const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
      await o.nalozi();
      s.zadrzi(true);
      for (const osnutek of ["A", "AB", "ABC"]) {
        o.zapomni({ osnutek });
        c.sprozi();
        await pocakaj();
      }
      assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"A"}'], "drugo pocaka prvo");
      const ukaz = pozabi ? o.pozabiVse() : undefined;
      s.zadrzi(false);
      s.spusti();
      await pocakaj();
      await ukaz;
      assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"A"}', pozabi ? "pozabi" : 'shrani {"osnutek":"ABC"}']);
      assert.equal(s.stanje().osnutek, pozabi ? "" : "ABC");
      assert.equal((await o.nalozi()).osnutek, pozabi ? "" : "ABC");
    }
  });

  it("izklop med zapisom na poti: zapis gre pred izklopom, potem nic vec", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    o.zapomni({ stran: "koledar" });
    c.sprozi();
    await pocakaj();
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
    o.zapomni({ osnutek: "skrivno" });
    s.zadrzi(true);
    c.sprozi(); // posiljanje na poti, odgovor zadrzan
    await pocakaj();
    o.zapomni({ stran: "pogovor" });
    const pozabi = o.pozabiVse();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"skrivno"}'], "pozabi se ne poslje pred koncem zapisa");
    s.zadrzi(false);
    s.spusti();
    await pozabi;
    assert.deepEqual(s.dnevnik, ['shrani {"osnutek":"skrivno"}', "pozabi"]);
    assert.deepEqual(s.stanje(), prazenSpomin(true));
    const p = await o.nalozi();
    assert.equal(p.osnutek, "");
    assert.equal(p.stran, null);
  });

  it("»Pozabi« ali izklop med branjem: velja izid ukaza, prebrano staro stanje se ne obnovi; ce ukaz ne uspe, se prebere znova", async () => {
    const staro = { ...prazenSpomin(), osnutek: "skrivno", drsniki: { nastavitve: 700 } };
    const branje = async (ukaz: "pozabiVse" | "izklop", najprej: "ukaz" | "branje", pade = false) => {
      const s = laznStreznik(staro);
      const branja: Array<() => void> = [];
      const o = ustvariOdjemalecSpomina({ ...s.fn, preberi: () => new Promise((r) => branja.push(() => r(staro))) }, { casovnik: rocniCasovnik() });
      const prebrano = o.nalozi();
      await pocakaj();
      s.pade(pade);
      s.zadrzi(najprej === "branje"); // ukaz se tece, ko pride odgovor branja
      const uspel = (ukaz === "izklop" ? o.nastaviZapomni(false) : o.pozabiVse()).then(() => true, () => false);
      if (najprej === "ukaz") await uspel;
      for (let i = 0; i < 2; i++) {
        branja[i]?.(); // dokler ukaz tece, novega branja ne sme biti: vrnilo bi staro
        await pocakaj();
      }
      s.spusti();
      assert.equal(await uspel, !pade);
      const naslednji = o.nalozi();
      await pocakaj();
      branja.forEach((odgovori) => odgovori());
      assert.equal(await naslednji, await prebrano, "naslednji klic vidi isto stanje");
      return brezCasa(await prebrano);
    };
    for (const najprej of ["ukaz", "branje"] as const) {
      assert.deepEqual(await branje("pozabiVse", najprej), prazenSpomin(), najprej);
      assert.deepEqual(await branje("izklop", najprej), prazenSpomin(false), "stikalo ostane izklopljeno");
      for (const ukaz of ["pozabiVse", "izklop"] as const) assert.deepEqual(await branje(ukaz, najprej, true), staro, "streznik ni pozabil: osnutek ostane");
    }
  });

  it("odgovor prinese tudi novejsi zapis drugega okna: potrjen lastni ga ne prepise", async () => {
    const s = laznStreznik();
    const c = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: c });
    await o.nalozi();
    o.zapomni({ osnutek: "tu" });
    c.sprozi();
    await pocakaj();
    await s.fn.shrani({ osnutek: "drugo okno" });
    o.zapomni({ stran: "imenik" });
    c.sprozi();
    await pocakaj();
    assert.deepEqual([(await o.nalozi()).osnutek, (await o.nalozi()).stran], ["drugo okno", "imenik"]);
  });

  it("polozaj strani, drsniki in filtri gredo na pot enkrat: kar je medtem pozabilo ali zapisalo drugo okno, se ne vrne", async () => {
    for (const izid of ["pride", "pade"]) {
      for (const drugo of ["pozabi", "zapise"]) {
        const s = laznStreznik();
        const cas = rocniCasovnik();
        const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
        await o.nalozi();
        s.zadrzi(true);
        o.zapomni({ stran: "klici", filtri: { "klici.filter": "nujno" }, drsniki: { klici: 5 }, osnutek: "tu" });
        cas.sprozi();
        await pocakaj();
        o.zapomni({ drsniki: { imenik: 7 }, podokna: { klici: "vsi" } }); // med potjo
        s.pade(izid === "pade");
        s.zadrzi(false);
        s.spusti();
        await pocakaj();
        s.pade(false);
        await new Promise((r) => setTimeout(r, 5)); // cas klika je zaokrozen na ms
        if (drugo === "pozabi") await s.fn.pozabi(Date.now());
        else await s.fn.shrani({ stran: "imenik", filtri: { "klici.filter": "vsi" }, drsniki: { klici: 1 }, osnutek: "drugo okno", vpisan: Date.now() });
        const zapisov = s.dnevnik.length;
        cas.sprozi();
        await pocakaj();
        o.izprazni(); // okno se skrije
        await pocakaj();
        const osnutek = izid === "pade" ? ['shrani {"osnutek":"tu"}'] : []; // osnutek ima cas vpisa in gre znova
        assert.deepEqual(s.dnevnik.slice(zapisov), ['shrani {"podokna":{"klici":"vsi"},"drsniki":{"imenik":7}}', ...osnutek], `${izid}, ${drugo}`);
        const { stran, filtri, drsniki, podokna, osnutek: besedilo } = s.stanje();
        const zapisano = { stran: "imenik", filtri: { "klici.filter": "vsi" }, drsniki: { klici: 1, imenik: 7 }, podokna: { klici: "vsi" }, besedilo: "drugo okno" };
        const prav = drugo === "zapise" ? zapisano : { stran: null, filtri: {}, drsniki: {}, podokna: {}, besedilo: "" }; // vse je bilo vpisano pred »Pozabi«
        assert.deepEqual({ stran, filtri, drsniki, podokna, besedilo }, prav, `${izid}, ${drugo}`);
      }
    }
  });

  it("vsak zapis polozaja gre na pot enkrat, tudi ce je med potjo spet enak ali prazen in poslani pade", async () => {
    for (const pade of [false, true]) {
      for (const [med, prav] of [[["imenik", "klici"], '"klici"'], [["klici"], '"klici"'], [[null], "null"]] as const) {
        const s = laznStreznik();
        const cas = rocniCasovnik();
        const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
        await o.nalozi();
        s.zadrzi(true);
        o.zapomni({ stran: "klici" });
        cas.sprozi();
        await pocakaj();
        for (const stran of med) o.zapomni({ stran });
        s.pade(pade);
        s.zadrzi(false);
        s.spusti();
        await pocakaj();
        s.pade(false);
        for (let k = 0; k < 2; k++) o.izprazni(), await pocakaj();
        assert.deepEqual(s.dnevnik, ['shrani {"stran":"klici"}', `shrani {"stran":${prav}}`]);
        assert.equal(s.stanje().stran, med.at(-1));
      }
    }
  });

  it("stran se zapre, odgovora na poslani polozaj pa se ni: polozaj ne gre znova, zato ne vrne, kar je medtem pozabilo drugo okno", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const odgovori: Array<() => void> = [];
    const shrani = (p: PopravekSpomina, prezivi?: boolean) => {
      const z = s.fn.shrani(p, prezivi); // streznik obdela takoj, odgovor caka
      return new Promise((r) => odgovori.push(() => r(z)));
    };
    const o = ustvariOdjemalecSpomina({ ...s.fn, shrani }, { casovnik: cas });
    await o.nalozi();
    o.zapomni({ stran: "klici", filtri: { "klici.filter": "nujno" }, osnutek: "tu" });
    cas.sprozi();
    await pocakaj();
    await s.fn.pozabi(Date.now()); // drugo okno
    o.zapomni({ drsniki: { imenik: 7 } });
    o.izprazni(true);
    await pocakaj();
    assert.deepEqual(s.dnevnik.slice(-2), ['shrani {"drsniki":{"imenik":7}}', 'konec {"osnutek":"tu"}']);
    const { stran, filtri, drsniki, osnutek } = s.stanje();
    assert.deepEqual({ stran, filtri, drsniki, osnutek }, { stran: null, filtri: {}, drsniki: { imenik: 7 }, osnutek: "" });
    const poVrnitvi = o.nalozi(); // gumb Nazaj
    odgovori.reverse().forEach((f) => f()); // odgovor na prejsnji zapis pride zadnji, v njem je se pozabljeno
    assert.deepEqual(brezCasa(await poVrnitvi), s.stanje());
  });

  it("po »Pozabi« uporabnik odpre isti zaslon in napise isto: odgovor na zapis izpred klika tega ne zavrze", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    await o.nalozi();
    s.zadrzi(true);
    o.zapomni({ stran: "klici", osnutek: "tu" });
    cas.sprozi();
    await pocakaj();
    const pozabljeno = o.pozabiVse();
    o.zapomni({ stran: "klici", osnutek: "tu" });
    s.zadrzi(false);
    s.spusti();
    await pozabljeno;
    assert.deepEqual([s.stanje().stran, s.stanje().osnutek], [null, ""]);
    cas.sprozi();
    await pocakaj();
    assert.deepEqual([s.stanje().stran, s.stanje().osnutek], ["klici", "tu"]);
  });

  it("med »Pozabi« ali izklopom bralec pocaka: starega ne dobi, zato ga ne more zapisati nazaj", async () => {
    for (const ukaz of ["pozabi", "izklop"]) {
      const s = laznStreznik({ ...prazenSpomin(), osnutek: "skrivno" });
      const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
      await o.nalozi();
      s.zadrzi(true);
      const izveden = ukaz === "pozabi" ? o.pozabiVse() : o.nastaviZapomni(false);
      const prebrano = o.nalozi(); // Pogovor, odprt takoj po kliku
      await pocakaj();
      s.zadrzi(false);
      s.spusti();
      await izveden;
      assert.equal((await prebrano).osnutek, "", ukaz);
    }
  });

  it("dve okni: kar je drugo okno pozabilo ali zamenjalo, se ne vrne, tudi ce odgovor prvega caka, se izgubi ali njegov zapis pade in gre znova", async () => {
    for (const izid of ["caka", "izgubljen", "pade"]) {
      for (const [drugo, prav] of [["pozabi", ""], ["izklopi in vklopi", ""], ["zapise", "novejse"]]) {
        const s = laznStreznik();
        const cas = rocniCasovnik();
        let odgovori = () => {};
        let padcev = izid === "pade" ? 1 : 0;
        const shrani = async (p: PopravekSpomina) => {
          if (p.osnutek && padcev-- > 0) throw new Error("omrezje");
          const z = await s.fn.shrani(p);
          if (p.osnutek && izid === "izgubljen") throw new Error("omrezje");
          if (p.osnutek && izid === "caka") await new Promise<void>((r) => (odgovori = r));
          return z;
        };
        const prvo = ustvariOdjemalecSpomina({ ...s.fn, shrani }, { casovnik: cas });
        const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
        await Promise.all([prvo.nalozi(), o.nalozi()]);
        prvo.zapomni({ osnutek: "skrivno" });
        cas.sprozi();
        await pocakaj();
        if (drugo === "pozabi") await o.pozabiVse();
        else if (drugo === "zapise") o.zapomni({ osnutek: prav });
        else for (const vklop of [false, true]) await o.nastaviZapomni(vklop);
        o.izprazni();
        await pocakaj();
        prvo.izprazni(); // prvo okno se skrije, nato samo drsi
        prvo.zapomni({ drsniki: { klic: 5 } });
        cas.sprozi();
        await pocakaj();
        odgovori();
        await pocakaj();
        await pocakaj();
        assert.equal(s.stanje().osnutek, prav, `${izid}, drugo okno ${drugo}`);
      }
    }
  });

  it("zapis osnutka pade: besedilo v oknu ostane, na streznik gre z naslednjim zapisom ali ob skritju okna; po »Pozabi« ne vec", async () => {
    for (const kako of ["drug zapis", "skritje", "pozabi"]) {
      const s = laznStreznik();
      const cas = rocniCasovnik();
      const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
      await o.nalozi();
      s.pade(true);
      o.zapomni({ osnutek: "napisano" });
      cas.sprozi();
      await pocakaj();
      o.zapomni({ stran: "imenik" }); // tudi ta pade
      cas.sprozi();
      await pocakaj();
      s.pade(false);
      assert.deepEqual([(await o.nalozi()).osnutek, s.stanje().osnutek], ["napisano", ""], kako);
      if (kako === "skritje") o.izprazni();
      else if (kako === "pozabi") await o.pozabiVse();
      else o.zapomni({ stran: "domov" }); // odprtje drugega zaslona
      cas.sprozi();
      await pocakaj();
      const prav = kako === "pozabi" ? "" : "napisano";
      assert.deepEqual([(await o.nalozi()).osnutek, s.stanje().osnutek], [prav, prav], kako);
    }
  });

  it("vpis in klik »Pozabi« v isti milisekundi: zapis, ki strani pade, streznik pa ga obdela sele po »Pozabi«, ne velja", async (t) => {
    const [d, p] = [ura, tek];
    let preteklo = 0; // uri stojita, dokler zahteva ne gre na pot (brskalnik, ki uro zaokrozi, se obnasa enako)
    t.mock.method(Date, "now", () => d + preteklo);
    t.mock.method(performance, "now", () => p + preteklo);
    let stanje = prazenSpomin();
    let zapoznel: PopravekSpomina = {};
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(
      {
        preberi: async () => stanje,
        shrani: async (z) => {
          zapoznel = z;
          throw new Error("omrezje");
        },
        pozabi: async (klik) => (stanje = pozabiSpomin(stanje, klik)),
      },
      { casovnik: cas },
    );
    await o.nalozi();
    o.zapomni({ osnutek: "skrivno" });
    cas.sprozi();
    await pocakaj();
    const pozabljeno = o.pozabiVse();
    preteklo = 5;
    await pozabljeno;
    assert.equal(zapoznel.osnutek, "skrivno");
    assert.equal(uporabiPopravek(stanje, zapoznel).osnutek, "");
  });

  it("kar okno kaze ob kliku na vklop, velja tudi, ce ura racunalnika med ukazom in polozajem preskoci del milisekunde", async (t) => {
    const [d, p] = [ura, tek];
    let preteklo = 0;
    t.mock.method(Date, "now", () => Math.floor(d + preteklo)); // Date.now je zaokrozen navzdol, performance.now ni
    t.mock.method(performance, "now", () => p + preteklo);
    const s = laznStreznik();
    const o = ustvariOdjemalecSpomina({ ...s.fn, shrani: (z, prezivi) => s.fn.shrani(z, prezivi).finally(() => (preteklo = 10.9)) }, { casovnik: rocniCasovnik() });
    await o.nalozi();
    await s.fn.shrani({ zapomni: false, vpisan: d }); // drugo okno
    preteklo = 5;
    o.zapomni({ stran: "klici" });
    preteklo = 10;
    await o.nastaviZapomni(true);
    await pocakaj();
    assert.equal(s.stanje().stran, "klici");
  });

  it("ura racunalnika se prestavi ali racunalnik spi, medtem ko vpis ali klik caka: na pot gre s casom po zdajsnji uri", async () => {
    for (const premik of [-3_600_000, 3_600_000]) {
      const casi: number[] = [];
      const s = laznStreznik();
      const cas = rocniCasovnik();
      const o = ustvariOdjemalecSpomina({ ...s.fn, shrani: (p) => (casi.push(p.vpisan!), s.fn.shrani(p)), pozabi: (klik) => (casi.push(klik), s.fn.pozabi(klik)) }, { casovnik: cas });
      await o.nalozi();
      s.pade(true);
      const prej = ura;
      o.zapomni({ osnutek: "skrivno" });
      const po = ura;
      cas.sprozi();
      await pocakaj();
      s.pade(false);
      ura += premik;
      s.zadrzi(true);
      cas.sprozi();
      o.izprazni(); // kar ni prislo, gre znova
      await pocakaj();
      const klik = ura;
      const pozabljeno = o.pozabiVse(); // caka na zapis
      ura += premik;
      s.zadrzi(false);
      s.spusti();
      await pozabljeno;
      const [prvi, znova, pozabi] = casi as [number, number, number];
      assert.ok(prvi >= prej && prvi <= po + 1);
      assert.equal(znova - prvi, premik);
      assert.ok(Math.abs(pozabi - klik - premik) <= 2, `${pozabi - klik}`);
    }
  });
  it("stran se zapre in vrne (gumb Nazaj): zapis, ki je cakal pred zaprtjem, novejsega ne prepise", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    await o.nalozi();
    s.zadrzi(true);
    for (const stran of ["klici", "imenik"]) o.zapomni({ stran }), cas.sprozi(), await pocakaj(); // prvi je na poti, drugi caka
    o.zapomni({ stran: "naloge" });
    o.izprazni(true);
    await pocakaj();
    s.zadrzi(false);
    s.spusti();
    await pocakaj();
    assert.equal(s.stanje().stran, "naloge");
    o.zapomni({ stran: "pogovor" });
    cas.sprozi();
    await pocakaj();
    assert.equal(s.stanje().stran, "pogovor");
  });
  it("ura racunalnika se vmes prestavi nazaj: novo besedilo velja, zapis izpred »Pozabi«, ki pride pozneje, pa ne", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    const vpisi = (osnutek: string) => (o.zapomni({ osnutek }), cas.sprozi(), pocakaj());
    await o.nalozi();
    await vpisi("pred premikom");
    ura -= 300_000;
    await vpisi("po premiku");
    assert.equal(s.stanje().osnutek, "po premiku");
    const vpisan = Date.now() - 1; // druga stran, njen zapis je se na poti
    await o.pozabiVse();
    await s.fn.shrani({ osnutek: "skrivno", vpisan });
    assert.equal(s.stanje().osnutek, "");
    // zadnje besedilo na strezniku je iz drugega okna, izpred premika
    await s.fn.shrani({ osnutek: "drugo okno", vpisan: Date.now() });
    const tretje = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
    await tretje.nalozi();
    ura -= 300_000;
    tretje.zapomni({ osnutek: "novo" });
    assert.equal((await tretje.nalozi()).osnutek, "novo", "okno vidi svoje besedilo, se preden gre na streznik");
  });

  it("stran se zapira: vse, cesar streznik se ni potrdil, gre takoj in ne caka na zapis, ki je obtical; zapozneli stari ga ne prepise", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const poti: Array<() => void> = [];
    const shrani = (p: PopravekSpomina, prezivi?: boolean) => new Promise((r) => poti.push(() => r(s.fn.shrani(p, prezivi))));
    const o = ustvariOdjemalecSpomina({ ...s.fn, shrani }, { casovnik: cas });
    await o.nalozi();
    for (const popravek of [{ osnutek: "a" }, { stran: "imenik" }]) {
      o.zapomni(popravek);
      cas.sprozi(); // prvi obtici, drugi caka za njim
      await pocakaj();
    }
    o.zapomni({ osnutek: "ab" });
    o.izprazni(true);
    await pocakaj();
    for (const i of [1, 2, 0]) {
      poti[i]!();
      await pocakaj();
    }
    assert.deepEqual(s.dnevnik, ['shrani {"stran":"imenik"}', 'konec {"osnutek":"ab"}', 'shrani {"osnutek":"a"}']);
    assert.deepEqual([s.stanje().osnutek, s.stanje().stran], ["ab", "imenik"]);
    poti.length = 0;
    for (let k = 0; k < 2; k++) o.izprazni(), await pocakaj(), poti.pop()?.(), await pocakaj(); // stran se je vrnila (gumb Nazaj)
    assert.deepEqual(s.dnevnik.slice(3), ['shrani {"osnutek":"ab"}'], "osnutek gre se enkrat, potrjen nic vec");
  });

  it("polozaj in osnutek gresta vsak v svoji zahtevi: za zaprtje predolg osnutek polozaja ne potegne s sabo; ob zaprtju gresta takoj oba", async () => {
    for (const konec of [false, true]) {
      const s = laznStreznik();
      const poti: Array<[string[], boolean | undefined]> = [];
      const o = ustvariOdjemalecSpomina({ ...s.fn, shrani: (p, prezivi) => (poti.push([Object.keys(p), prezivi]), s.fn.shrani(p, prezivi)) }, { casovnik: rocniCasovnik() });
      await o.nalozi();
      o.zapomni({ stran: "klici", osnutek: "dolgo" });
      o.izprazni(konec);
      if (konec) assert.equal(poti.length, 2, "po dogodku pagehide stran ne naredi nicesar vec");
      await pocakaj();
      assert.deepEqual(poti, [[["vpisan", "stran"], true], [["osnutek", "vpisan"], konec]]);
      assert.deepEqual([s.stanje().stran, s.stanje().osnutek], ["klici", "dolgo"]);
    }
  });

  it("stran se vrne (gumb Nazaj), se preden streznik odgovori na zapis ob zaprtju: bralec ga pocaka in vidi zadnje", async () => {
    const s = laznStreznik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
    await o.nalozi();
    s.zadrzi(true);
    o.zapomni({ stran: "klici" });
    o.izprazni(true);
    await pocakaj();
    s.zadrzi(false);
    const poVrnitvi = o.nalozi();
    await pocakaj();
    s.spusti();
    assert.equal((await poVrnitvi).stran, "klici");
  });

  it("vpis takoj po kliku na vklop velja: ne caka na odgovor, izid prejsnjega klika pa ga ne zavrze", async () => {
    for (const [prej, kliki, prviPade] of [[false, [true], false], [true, [false, true], false], [false, [true, true], true]] as const) {
      const s = laznStreznik(prazenSpomin(prej));
      const cas = rocniCasovnik();
      const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
      await o.nalozi();
      s.zadrzi(true);
      const izidi = kliki.map((vklop) => o.nastaviZapomni(vklop).catch(() => undefined));
      await pocakaj();
      s.pade(prviPade);
      if (kliki.length > 1) s.spusti(), await pocakaj(); // izid prvega klika, drugi gre zdaj na pot
      s.pade(false);
      o.zapomni({ osnutek: "po kliku" });
      s.zadrzi(false);
      s.spusti();
      await Promise.all(izidi);
      cas.sprozi();
      await pocakaj();
      assert.equal(s.stanje().osnutek, "po kliku", String(kliki));
    }
  });

  it("neuspel vklop: osnutka, ki ga streznik se nima, ne zavrze (gre z naslednjim zapisom), stikalo pa pokaze, kar je potrdil streznik", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    await o.nalozi();
    s.pade(true);
    o.zapomni({ osnutek: "napisano" });
    cas.sprozi();
    await pocakaj();
    await assert.rejects(o.nastaviZapomni(true));
    assert.equal(o.zapomniVklopljen(), true, "na strezniku je se vklopljeno");
    s.pade(false);
    o.izprazni();
    await pocakaj();
    assert.equal(s.stanje().osnutek, "napisano");
    for (const pocaka of [true, false]) {
      await o.nastaviZapomni(true);
      s.zadrzi(true);
      const izklop = o.nastaviZapomni(false);
      if (pocaka) s.spusti(), await pocakaj(), s.spusti(), await izklop;
      const vklop = o.nastaviZapomni(true).catch(() => "ni uspel");
      if (!pocaka) await pocakaj(), s.spusti(), await izklop;
      await pocakaj();
      s.pade(true);
      s.spusti();
      assert.equal(await vklop, "ni uspel");
      s.pade(false);
      s.zadrzi(false);
      assert.deepEqual([o.zapomniVklopljen(), s.stanje().zapomni], [false, false], pocaka ? "po izklopu" : "hiter izklop in vklop");
    }
  });

  it("polozaj, ki ob kliku na vklop se caka (na casovnik ali na prejsnji zapis), gre takoj za ukazom; bralec ga vidi, tudi ce ga prebrano se nima", async () => {
    for (const zaZapisom of [false, true]) for (const pade of [false, true]) {
      const s = laznStreznik();
      const cas = rocniCasovnik();
      const branja: Array<() => void> = [];
      const preberi = () => new Promise((r) => {
        const prebrano = s.stanje();
        branja.push(() => r(prebrano));
      });
      const o = ustvariOdjemalecSpomina({ ...s.fn, preberi }, { casovnik: cas });
      s.zadrzi(true);
      if (zaZapisom) o.zapomni({ stran: "prej" }), cas.sprozi(), await pocakaj();
      o.zapomni({ stran: "klici" });
      if (zaZapisom) cas.sprozi();
      const vklop = o.nastaviZapomni(true).catch(() => undefined);
      const prebral = o.nalozi();
      if (zaZapisom) s.spusti();
      await pocakaj();
      s.pade(pade);
      s.spusti(); // izid ukaza
      await vklop;
      s.pade(false);
      await pocakaj(); // polozaj je na poti, odgovora se ni
      const kdaj = `${zaZapisom ? "za zapisom" : "na casovnik"}, vklop ${pade ? "ni uspel" : "je uspel"}`;
      assert.deepEqual(s.dnevnik.slice(-2), ['shrani {"zapomni":true}', 'shrani {"stran":"klici"}'], kdaj);
      branja.forEach((odgovori) => odgovori());
      assert.equal((await prebral).stran, "klici", kdaj);
      s.zadrzi(false);
      s.spusti();
      cas.sprozi();
      await pocakaj();
      assert.equal(s.stanje().stran, "klici", kdaj);
      assert.equal(s.dnevnik.length, zaZapisom ? 3 : 2, "polozaj gre enkrat");
    }
  });

  it("»Pozabi« ali izklop caka za zapisom, ki je obtical, stran pa se zapre: ukaz gre takoj in enkrat, poznejsi vpis za njim", async () => {
    for (const ukaz of ["pozabi", 'shrani {"zapomni":false}']) {
      const s = laznStreznik({ ...prazenSpomin(), osnutek: "skrivno" });
      const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
      await o.nalozi();
      s.zadrzi(true);
      o.zapomni({ stran: "klici" });
      o.izprazni(); // obtici
      await pocakaj();
      const izveden = ukaz === "pozabi" ? o.pozabiVse() : o.nastaviZapomni(false);
      o.zapomni({ osnutek: "po kliku" });
      o.izprazni(true);
      const poslano = ['shrani {"stran":"klici"}', ukaz, 'konec {"osnutek":"po kliku"}'];
      assert.deepEqual(s.dnevnik, poslano, "po dogodku pagehide stran ne naredi nicesar vec");
      s.zadrzi(false);
      s.spusti(); // stran se vrne
      await izveden;
      await pocakaj();
      assert.deepEqual(s.dnevnik, poslano);
      assert.deepEqual([s.stanje().stran, s.stanje().osnutek], [null, ukaz === "pozabi" ? "po kliku" : ""]);
    }
  });

  it("stran se zapre in vrne (gumb Nazaj), medtem ko klik se caka: poznejsi klik na stikalo ga ne prehiti", async () => {
    const s = laznStreznik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
    await o.nalozi();
    s.zadrzi(true);
    o.zapomni({ stran: "klici" });
    o.izprazni(); // ta zapis obtici, vklop caka nanj
    await pocakaj();
    s.zadrzi(false);
    const vklop = o.nastaviZapomni(true);
    o.zapomni({ stran: "naloge" });
    o.izprazni(true);
    const izklop = o.nastaviZapomni(false);
    await pocakaj();
    s.spusti();
    await Promise.all([vklop, izklop]);
    assert.equal(s.stanje().zapomni, false);
  });

  it("pade pocasen zapis, isto besedilo pa je medtem ze poslano znova (x, xy, x): dostavljeno ni padlo in ne gre znova", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    let pade = () => {};
    let prvi = true;
    const shrani = (p: PopravekSpomina) => (prvi ? new Promise<SpominVmesnika>((_, rej) => ((prvi = false), (pade = () => rej(new Error("omrezje"))))) : s.fn.shrani(p));
    const o = ustvariOdjemalecSpomina({ ...s.fn, shrani }, { casovnik: cas });
    const drugo = ustvariOdjemalecSpomina(s.fn, { casovnik: rocniCasovnik() });
    await o.nalozi();
    for (const osnutek of ["x", "xy", "x"]) {
      o.zapomni({ osnutek });
      cas.sprozi();
      await pocakaj();
    }
    pade();
    await pocakaj();
    await pocakaj();
    assert.equal(s.stanje().osnutek, "x");
    await drugo.pozabiVse();
    o.zapomni({ stran: "domov" });
    cas.sprozi();
    await pocakaj();
    assert.deepEqual([s.dnevnik.at(-1), s.stanje().osnutek], ['shrani {"stran":"domov"}', ""]);
  });

  it("»Pozabi« dobi mesto v vrsti obiskov ze ob kliku, tudi ce je zapis se na poti; starega medtem ne dobi nihce", async () => {
    const red: string[] = [];
    const s = laznStreznik({ ...prazenSpomin(), osnutek: "skrivno" });
    const cas = rocniCasovnik();
    const spusti: Record<string, () => void> = {};
    const zadrzi = (kaj: string) => new Promise<void>((r) => (spusti[kaj] = r));
    const obiski = ustvariVerigoObiskov(async (stran) => {
      if (stran === "pred") await zadrzi("obisk");
      red.push(stran);
    });
    const shrani = (p: PopravekSpomina) => zadrzi("zapis").then(() => s.fn.shrani(p));
    const o = ustvariOdjemalecSpomina({ ...s.fn, shrani, pozabi: (klik) => (red.push("POZABI"), s.fn.pozabi(klik)) }, { casovnik: cas });
    await o.nalozi();
    obiski.obisk("pred");
    o.zapomni({ stran: "nastavitve" });
    cas.sprozi();
    await pocakaj();
    const pozabljeno = o.pozabiVse(obiski.vVerigi);
    obiski.obisk("po");
    const prebral = o.nalozi();
    for (const kaj of ["obisk", "zapis"]) {
      assert.ok(!red.includes("POZABI"));
      spusti[kaj]!();
      await pocakaj();
    }
    await pozabljeno;
    await obiski.vVerigi(async () => undefined);
    assert.deepEqual(red, ["pred", "POZABI", "po"]);
    assert.equal((await prebral).osnutek, "");
  });

  it("nakljucni vrstni redi in napake: bralec vidi zadnji svoj zapis, zadnji osnutek pride na streznik, po »Pozabi« in izklopu ne gre nic starejsega", async () => {
    const nak = nakljucno(7);
    const KLJUCI = ["osnutek", "stran"] as const;
    for (let krog = 0; krog < 900; krog++) {
      const napake: string[] = [];
      const trdi = (velja: boolean, kaj: string) => void (velja || napake.push(`krog ${krog}: ${kaj}`));
      let streznik: SpominVmesnika = { ...prazenSpomin(), osnutek: "star", stran: "stara" };
      let padlihBranj = 0;
      const { zahteva, korak, tece, brezNapak } = nakljucnoOmrezje(nak);
      // resnica brez odjemalca; dogodki so ostevilceni in vrednost zapisa nosi svojo stevilko
      let dogodek = 0;
      let stikalo: boolean | null = true; // kaj ve odjemalec: null po neuspelem ukazu, do naslednjega branja
      const vidi: Record<string, Array<string | null>> = { osnutek: ["star"], stran: ["stara"] }; // zadnji zapis; ob neznanem stikalu tudi prejsnji
      const gotovo: Record<string, boolean> = { osnutek: true, stran: true }; // sicer velja tudi stanje streznika (stikalo ni znano ali polozaj ni prisel)
      const zapisano: Record<string, number> = { osnutek: 0, stran: 0 };
      const poslano: Record<string, number> = { osnutek: 0, stran: 0 };
      const zbrano: Record<string, number> = { osnutek: 0, stran: 0 }; // zapisi, ki jih okno drzi: ob izklopljenem stikalu jih zavrze
      const izve = (v: boolean | null) => {
        stikalo = v;
        if (v === false) zbrano.osnutek = zbrano.stran = 0;
      };
      const ukazi: number[] = []; // klik, ki zavrze, kar je napisano pred njim (»Pozabi«, izklop); vklop (0) ne zavrze nicesar
      let zavrzeno = 0;
      let zadnjeStikalo = 0;
      let ukazov = 0;
      const ukazNaPoti = () => {
        const n = ukazi.shift()!;
        if (n) poslano.osnutek = poslano.stran = n;
      };
      const c = rocniCasovnik();
      const o = ustvariOdjemalecSpomina(
        {
          preberi: () => zahteva(() => streznik).catch((e) => (padlihBranj++, Promise.reject(e))),
          shrani: (p) => {
            if (p.zapomni !== undefined) ukazNaPoti();
            for (const k of KLJUCI) {
              if (!(k in p)) continue;
              const n = Number(p[k]!.slice(k.length));
              trdi(n > poslano[k]! || (k === "osnutek" && n === poslano[k]), `${p[k]} gre na pot znova ali za ukazom`);
              poslano[k] = n;
            }
            const nePride = () => void (gotovo.stran &&= p.stran !== vidi.stran!.at(-1));
            return zahteva(() => (streznik = uporabiPopravek(streznik, p)), nePride);
          },
          pozabi: (klik) => (ukazNaPoti(), zahteva(() => (streznik = pozabiSpomin(streznik, klik)))),
        },
        { casovnik: c },
      );
      const bralci: Array<Promise<void>> = [];
      const beri = () => {
        const prej = padlihBranj;
        const prebral = o.nalozi().then((s) => {
          if (!s.zapomni && padlihBranj > prej) return; // neuspelo branje nicesar ne obnovi
          trdi(ukazov === 0, "bralec ni pocakal ukaza");
          trdi(s.zapomni === streznik.zapomni, "napacno stikalo");
          for (const k of KLJUCI) trdi(vidi[k]!.includes(s[k]) || (!gotovo[k] && s[k] === streznik[k]), `bralec vidi ${s[k]}, prav je ${vidi[k]}`);
          izve(streznik.zapomni);
        });
        bralci.push(prebral);
      };
      const pisi = (k: (typeof KLJUCI)[number]) => {
        const n = ++dogodek;
        if (o.zapomniVklopljen()) zbrano[k] = n;
        o.zapomni({ [k]: `${k}${n}` });
        if (stikalo === false) return;
        [vidi[k], zapisano[k], gotovo[k]] = [[...(stikalo ? [] : vidi[k]!), `${k}${n}`], n, stikalo === true];
      };
      const ukaz = (vklop: boolean | null) => {
        const n = ++dogodek;
        ukazi.push(vklop ? 0 : n);
        if (vklop !== null) zadnjeStikalo = n;
        if (!vklop) zavrzeno = n;
        else if (!stikalo) stikalo = null; // vpis po kliku na vklop velja, ce ukaz uspe
        ukazov++;
        const po = (uspel: boolean) => {
          if (uspel && vklop === false && n === zadnjeStikalo) zbrano.osnutek = zbrano.stran = 0; // potrjen izklop okno pozna takoj
          if (!uspel && n === zadnjeStikalo) stikalo = null; // okno pokaze prejsnje stanje, streznik pa je klik morda dobil
          if (--ukazov) return; // stikalo in resnico po ukazih doloci zadnji; dotlej bralec caka
          izve(uspel ? streznik.zapomni : null);
          for (const k of KLJUCI) {
            if (zapisano[k]! < zavrzeno || !streznik.zapomni) [vidi[k], gotovo[k]] = [[streznik[k]], true];
            else if (zapisano[k]! < n) gotovo[k] = false; // pred vklopom: osnutek je starejsi od klika, polozaj gre za ukazom
            else if (k === "osnutek" && uspel && zbrano[k] === zapisano[k]) [vidi[k], gotovo[k]] = [[vidi[k]!.at(-1)!], true];
          }
        };
        void (vklop === null ? o.pozabiVse() : o.nastaviZapomni(vklop)).then(() => po(true), () => po(false));
      };
      const umiri = async () => {
        do {
          c.sprozi();
          korak();
          await pocakaj();
        } while (tece());
      };
      beri();
      for (let k = 0; k < 28; k++) {
        const r = nak(23);
        if (r < 5) pisi(KLJUCI[nak(2)]!);
        else if (r < 8) c.sprozi();
        else if (r === 8) ukaz(krog % 2 ? null : [null, false, true][nak(3)]!);
        else if (r === 9) {
          const konec = nak(2) === 1; // okno se skrije ali zapre
          o.izprazni(konec);
          if (konec) gotovo.stran = false; // mimo vrste: prejsnji zapis na poti ali ukaz pred njim ga lahko prehiti
          if (konec && stikalo) for (const k of KLJUCI) trdi(poslano[k]! >= zbrano[k]!, `${k}${zbrano[k]} je ostal na strani, ki se zapira`);
        }
        else if (r < 12) beri();
        else korak();
        await pocakaj();
      }
      await umiri();
      brezNapak();
      o.izprazni(); // osnutek, ki ni prisel, odnese ze skritje okna
      beri();
      await umiri();
      await Promise.all(bralci);
      for (const k of KLJUCI) trdi(!gotovo[k] || streznik[k] === vidi[k]!.at(-1), `${vidi[k]} ni na strezniku`);
      trdi(o.zapomniVklopljen() === streznik.zapomni, "stikalo v oknu ni tako kot na strezniku");
      assert.deepEqual(napake, []);
    }
  });

  it("dve okni, nakljucni vrstni redi in napake: zamenjano ali pozabljeno besedilo se ne vrne, zadnji vpis pride na streznik", async () => {
    const nak = nakljucno(5);
    for (let krog = 0; krog < 900; krog++) {
      const { zahteva, korak, tece, brezNapak } = nakljucnoOmrezje(nak);
      let streznik: SpominVmesnika = { ...prazenSpomin(), osnutek: "0" };
      let dogodek = 0; // vpisi in kliki po casu; osnutek nosi svojo stevilko
      let vpisan = 0;
      let meja = 0; // najnovejse, kar je streznik ze sprejel ali pozabil
      const strani = new Set<string>(); // vsaka gre na pot enkrat, tudi ob zaprtju
      const obVklopu = new Map<string, number>(); // kar okno kaze ob kliku na vklop, si zapomni kot vpisano ob kliku
      let izbris = 0; // zadnji klik, ki je na strezniku izbrisal vse
      const okna = [0, 1].map(() => {
        const cas = rocniCasovnik();
        const kliki: number[] = [];
        let zadnjiKlik = 0;
        const poVrsti = (klik: number) => assert.ok(klik > zadnjiKlik && (zadnjiKlik = klik), `krog ${krog}: poznejsi klik je prehitel prejsnjega`);
        const shrani = (p: PopravekSpomina) => {
          if (p.zapomni !== undefined) poVrsti(p.vpisan!);
          if (p.stran) assert.ok(!strani.has(p.stran) && strani.add(p.stran), `krog ${krog}: ${p.stran} gre na pot znova`);
          const klik = p.zapomni === undefined ? 0 : kliki.shift()!;
          return zahteva(() => {
            const { osnutek: prej, zapomni, stran } = streznik;
            streznik = uporabiPopravek(streznik, p);
            if (p.zapomni === false || (p.zapomni && !zapomni)) izbris = Math.max(izbris, klik);
            const nova = streznik.stran === stran ? null : streznik.stran;
            assert.ok(!nova || (obVklopu.get(nova) ?? Number(nova.slice(1))) >= izbris, `krog ${krog}: vrnila se je ${nova}, izbris ${izbris}`);
            if (!p.zapomni || !zapomni) meja = Math.max(meja, klik); // vklop ze vklopljenega osnutkov ne zavrne
            if (streznik.osnutek === prej || p.zapomni === false) return streznik;
            assert.ok(Number(streznik.osnutek) >= meja, `krog ${krog}: vrnil se je ${streznik.osnutek}, zadnje je ${meja}`);
            meja = Number(streznik.osnutek);
            return streznik;
          });
        };
        const pozabi = (klik: number) => {
          poVrsti(klik);
          const n = kliki.shift()!;
          return zahteva(() => ((meja = Math.max(meja, n)), (izbris = Math.max(izbris, n)), (streznik = pozabiSpomin(streznik, klik))));
        };
        return { cas, kliki, stran: "", o: ustvariOdjemalecSpomina({ preberi: () => zahteva(() => streznik), shrani, pozabi }, { casovnik: cas }) };
      });
      okna.forEach(({ o }) => void o.nalozi());
      for (let k = 0; k < 40; k++) {
        const okno = okna[nak(2)]!;
        const { o, cas, kliki } = okno;
        const r = nak(20);
        if (r < 3) o.zapomni({ osnutek: `${(vpisan = ++dogodek)}` });
        else if (r < 6) cas.sprozi();
        else if (r === 6 && krog % 2) {
          const ukaz = nak(3);
          kliki.push(++dogodek);
          if (ukaz === 2) obVklopu.set(okno.stran, dogodek);
          void [o.pozabiVse, () => o.nastaviZapomni(false), () => o.nastaviZapomni(true)][ukaz]!().catch(() => undefined);
        }
        else if (r === 7) {
          const konec = nak(2) === 1; // okno se skrije ali zapre
          o.izprazni(konec);
          if (konec) assert.equal(kliki.length, 0, `krog ${krog}: klik je ostal na strani, ki se zapira`);
        }
        else if (r < 11) void o.nalozi();
        else if (r === 11) o.zapomni({ stran: (okno.stran = `s${++dogodek}`) });
        else korak();
        await pocakaj();
      }
      const umiri = async () => {
        do {
          okna.forEach(({ o }) => o.izprazni());
          korak();
          await pocakaj();
        } while (tece());
      };
      await umiri(); // zahteve, ki jim je neuspeh ze dolocen
      brezNapak();
      await umiri();
      if (!(krog % 2)) assert.equal(streznik.osnutek, `${vpisan}`, `krog ${krog}: zadnji vpis ni na strezniku`);
    }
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

  it("iskanje, vpisano pred »Pozabi« v drugem oknu, se s poznejsim zapisom ne vrne; kar okno kaze ob vklopu ali vpise pozneje, ostane", async () => {
    const s = laznStreznik();
    const [cas, drugi] = [rocniCasovnik(), rocniCasovnik()];
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    const drugo = ustvariOdjemalecSpomina(s.fn, { casovnik: drugi });
    await Promise.all([o.nalozi(), drugo.nalozi()]);
    drugo.zapomni({ filtri: { "klici.filter": "skrivno" } });
    await o.pozabiVse();
    drugo.zapomni({ stran: "klici" }); // gre z istim zapisom kot iskanje, zato z njim tudi izostane
    drugi.sprozi();
    await pocakaj();
    assert.deepEqual([s.stanje().filtri, (await drugo.nalozi()).filtri], [{}, {}]);
    drugo.zapomni({ stran: "imenik" });
    drugi.sprozi();
    await pocakaj();
    assert.equal(s.stanje().stran, "imenik");
    await o.nastaviZapomni(false);
    drugo.zapomni({ stran: "klici" }); // drugo okno za izklop se ne ve
    const vklop = drugo.nastaviZapomni(true);
    drugo.zapomni({ drsniki: { klici: 5 } });
    await vklop;
    await pocakaj();
    drugi.sprozi();
    await pocakaj();
    assert.deepEqual([s.stanje().stran, s.stanje().drsniki], ["klici", { klici: 5 }]);
  });

  it("stran se zapre med klikoma na vklop in »Pozabi«: odgovor na »Pozabi«, ki vklopa se ne pozna, ne ustavi zapisovanja", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const naPoti: Array<() => void> = [];
    const pocasen = <T,>(f: () => Promise<T>) => new Promise<T>((r, x) => naPoti.push(() => void f().then(r, x)));
    const o = ustvariOdjemalecSpomina({ preberi: s.fn.preberi, shrani: (p, z) => (p.zapomni ? pocasen(() => s.fn.shrani(p, z)) : s.fn.shrani(p, z)), pozabi: s.fn.pozabi }, { casovnik: cas });
    await o.nastaviZapomni(false);
    const vklop = o.nastaviZapomni(true);
    const pozabi = o.pozabiVse();
    o.izprazni(true);
    o.zapomni({ osnutek: "po vrnitvi" });
    await pocakaj(); // odgovor na »Pozabi« je tu, vklop je se na poti
    assert.equal(o.zapomniVklopljen(), true);
    naPoti.shift()!();
    await Promise.all([vklop, pozabi]);
    s.pade(true);
    const spet = o.nastaviZapomni(true);
    await pocakaj();
    naPoti.shift()!();
    await assert.rejects(spet);
    assert.equal(o.zapomniVklopljen(), true, "po neuspelem kliku velja, kar je potrdil vklop, ne »Pozabi«");
    s.pade(false);
    o.zapomni({ stran: "klici" });
    cas.sprozi();
    await pocakaj();
    assert.deepEqual([s.stanje().zapomni, s.stanje().osnutek, s.stanje().stran], [true, "po vrnitvi", "klici"]);
    const hitro = [o.nastaviZapomni(true), o.nastaviZapomni(false)]; // zadnji klik pove stikalo, tudi ce gresta na pot skupaj
    o.izprazni(true);
    naPoti.shift()!();
    await Promise.all(hitro);
    assert.deepEqual([o.zapomniVklopljen(), s.stanje().zapomni], [false, false]);
  });

  it("kar je vpisano med klikom na izklop in potrditvijo, ne caka na poznejsi vklop", async () => {
    const s = laznStreznik();
    const cas = rocniCasovnik();
    const o = ustvariOdjemalecSpomina(s.fn, { casovnik: cas });
    await o.nalozi();
    const izklop = o.nastaviZapomni(false);
    o.zapomni({ stran: "klici", osnutek: "vpisano ob izklopu" });
    await izklop;
    await o.nastaviZapomni(true);
    cas.sprozi();
    await pocakaj();
    assert.deepEqual(s.dnevnik, ['shrani {"zapomni":false}', 'shrani {"zapomni":true}']);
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
