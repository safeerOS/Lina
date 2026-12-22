/**
 * Postavitev besedila na strani za DOCX in ODT: ali se besedilo zacne na strani, ali je prostor zanj dovolj velik in ali ga lik prekrije.
 * Vse mere so v tockah. Natancnega preloma vrstic ni: visina je ocena (odstopa za okoli desetino). Tesen prostor dobi oznako, ko je zadnja
 * vrstica ocitno odrezana, za »druga stran je dokazana« pa bralnika steja desetino manj. Izid je vedno samo »dvom« (pravilo 10): besedilo se
 * prebere in oznaci.
 */
export type Stran = { sirina: number; visina: number; levo: number; desno: number; zgoraj: number; spodaj: number };
/** Zamiki odstavka; prva = prva vrstica glede na levi zamik; delez = razmik vrstic (1 = enojni); najmanj = najmanjsa visina
 * vrstice; strnjen = brez razmika med odstavki; tabi: lega -> 0 izbrisan, 1 besedilo se na njej zacne, 2 se konca ali je na sredini. */
export type Zamik = { levo?: number; desno?: number; prva?: number; pred?: number; po?: number; delez?: number; najmanj?: number; strnjen?: boolean; tabi?: Readonly<Record<string, number>> };
/** Prostor, v katerem tece besedilo (telo, celica, polje); y = ocenjena visina doslej, brez sirine = ni znana; po = razmik pod zadnjim
 * odstavkom; vsebina = dno zadnjega odstavka z besedilom, vrstica = visina njegove vrstice; koraki = ponovitev postavitve pri drugi sirini. */
export type Prostor = { sirina?: number; y: number; po?: number; vsebina?: number; vrstica?: number; koraki?: Array<(p: Prostor) => void> };
/** Notranji robovi celice. */
export type Robovi = { levo?: number; desno?: number; zgoraj?: number };
/** Kolicina besedila enega odstavka: sirina v eni vrstici, najvecja velikost pisave in visina vrstice, prelomi vrstic; tabi = sirina besedila
 * med tabulatorji (-1 = prelom vrstice), odTaba = sirina do zadnjega, stevilka = pred besedilom je stevilka s tabulatorjem; visoko = najvisja
 * slika ali lik v vrstici. */
export type Mera = { sirina: number; pt: number; vrstica?: number; prelomov: number; tabi?: number[]; odTaba?: number; stevilka?: boolean; visoko?: number };
/** Izhodisce lege lika: cela stran, besedilo med robovoma, desni ali spodnji rob, sidrni odstavek. */
export type Izhodisce = "stran" | "rob" | "daljniRob" | "odstavek";
export type Poravnava = "zacetek" | "sredina" | "konec";
/** sidro: ocenjen y sidrnega odstavka od zadnjega preloma strani; pokriva: neprosojen lik pred besedilom
 * (»like« = besedilo tece ob njem, prekrije samo druge like); z: vrstni red risanja; prva, zadnja: zacetka skrajnih celic plavajoce tabele. */
export type Lik = { prva?: number; zadnja?: number; x: number | Poravnava; xOd: Izhodisce; y: number | Poravnava; yOd: Izhodisce; sirina: number; visina: number; sidro: number; stran: number; besedilo: boolean; /** visina besedila v njem */ vsebina?: number; pokriva: boolean | "like"; z: number };
/** Pas besedila; v tabeli je njegov zacetek x0 + od * sirina prostora (tabela na sredini, ob desnem robu ali v delezu sirine). */
export type Pas = { stran: number; y0: number; y1: number; x0: number; x1: number; od?: number };
/** Sirine prostora (strani, stolpca, celice, polja), pri katerih je vse besedilo tabel v njem vidno. */
export type Meje = [najmanj: number, najvec: number];
/** Skrajne lege besedila odseka glede na levi rob besedila (tab, konec = zacetek in konec besedila za tabulatorjem) in vse, kar na njegovih
 * straneh lezi pod liki. */
export type Rob = { levo: number; zacetek: number; tab: number; konec: number; desno: number; liki: Lik[]; vrstice: Pas[]; /** stevilo izrecnih prelomov strani in y zadnjega */ prelomov: number; odPreloma: number; meje: Meje; /** najvisja slika ali lik v vrstici z besedilom */ visoko: number };

/** SAMOSTOJNA funkcija kot jedroXml. */
export function jedroPostavitve() {
  const A4: Stran = { sirina: 595, visina: 842, levo: 72, desno: 72, zgoraj: 72, spodaj: 72 };
  const noveMeje = (): Meje => [0, Infinity];
  /** Zahteva x + od * sirina prostora >= 0; brez resitve prostor ni nikoli dovolj sirok. */
  function zahtevaj(m: Meje, x: number, od: number): void {
    if (Math.abs(od) < 1e-9) x < 0 && (m[0] = Infinity);
    else if (od > 0) m[0] = Math.max(m[0], -x / od);
    else m[1] = Math.min(m[1], -x / od);
  }
  const zunajMej = (m: Meje, sirina: number): boolean => sirina < m[0] - 0.01 || sirina > m[1] + 0.01;
  /** Ali se katera celica zacne levo ali desno od prostora te sirine z robovoma. */
  const cezRob = (rob: Rob, sirina: number, levo: number, desno: number): boolean =>
    zunajMej(rob.meje, sirina) || rob.vrstice.some((v) => v.od !== undefined && (v.x0 + v.od * sirina < -levo || v.x0 + v.od * sirina > sirina + desno));
  const novRob = (): Rob => ({ levo: 0, zacetek: 0, tab: 0, konec: 0, desno: 0, liki: [], vrstice: [], prelomov: 0, odPreloma: 0, meje: noveMeje(), visoko: 0 });
  /** Sirina znakov ozke knjizne pisave v delezu velikosti (Times, Calibri); druge pisave so sirse. */
  const SIRINE = Array.from({ length: 128 }, (_, k) => (/[iljtfrI.,:;'|!()[\] ]/.test(String.fromCharCode(k)) ? 0.26 : /[mwMW@%]/.test(String.fromCharCode(k)) ? 0.72 : /[A-Z]/.test(String.fromCharCode(k)) ? 0.58 : 0.46));
  function sirinaBesedila(s: string): number {
    let v = 0;
    for (let i = 0; i < s.length; i++) v += SIRINE[s.charCodeAt(i)] ?? 0.46;
    return v;
  }
  /** Pisave z enako sirokimi znaki (0,6 velikosti). */
  const STALNA = /courier|mono|consol|typewriter/;
  /** Sirina znakov glede na Times in visina vrstice v delezu velikosti po druzini pisave. */
  const PISAVE: ReadonlyArray<readonly [RegExp, number, number]> = [
    [STALNA, 1.3, 1.15],
    [/verdana|dejavu sans|lucida/, 1.28, 1.2],
    [/narrow|condensed/, 0.92, 1.15],
    [/arial|helvetica|sans|segoe|tahoma|roboto|trebuchet|franklin|gothic|aptos|lato/, 1.12, 1.17],
    [/calibri|carlito/, 1.02, 1.22],
  ];
  /** Doda besedilo (s tabulatorji in prelomi vrstic) odstavku; sirina v odstotkih, razmik med znaki v tockah. */
  function dodajBesedilo(m: Mera, s: string, { pt = 10, sirina = 100, razmik = 0, pisava = "" }: { pt?: number; sirina?: number; razmik?: number; pisava?: string }): void {
    const [, siroka, visoka] = PISAVE.find(([p]) => p.test(pisava)) ?? ["", 1, 1.15];
    for (const d of s.split(/([\t\n])/)) {
      if (d === "\t" || d === "\n") {
        (m.tabi ??= []).push(d === "\t" ? m.sirina - (m.odTaba ?? 0) : -1);
        m.odTaba = m.sirina;
      } else if (d.trim()) {
        m.sirina += ((STALNA.test(pisava) ? 0.6 * d.length : sirinaBesedila(d) * siroka) * pt * sirina) / 100 + d.length * razmik;
        m.pt = Math.max(m.pt, pt);
        m.vrstica = Math.max(m.vrstica ?? 0, pt * visoka);
      }
    }
  }
  /** Stevilo vrstic: vrstica se prelomi med besedami (ostane pol besede praznega), ozek prostor pa besede deli po znakih. */
  const vrstic = (sirina: number, siroko: number, pt: number): number => {
    if (sirina <= siroko) return 1;
    const znak = 0.5 * pt;
    return Math.ceil(sirina / Math.max(znak, siroko > 8 * pt ? siroko - 1.3 * pt : 0.85 * Math.floor(siroko / znak) * znak));
  };
  /** Doda odstavek in vrne njegov vrh in dno (brez razmika pod njim); vrstica = natancna visina vrstice, prazna = pisava odstavka brez besedila. */
  function dodajOdstavek(p: Prostor, m: Mera, q: Zamik, vrstica?: number, prazna = 10): [vrh: number, dno: number] {
    const pt = m.pt || prazna;
    const siroko = Math.max(0.5 * pt, (p.sirina ?? 480) - Math.max(0, q.levo ?? 0) - Math.max(0, q.desno ?? 0));
    const enojna = vrstica || Math.max((m.vrstica || 1.15 * pt) * (q.delez ?? 1), q.najmanj ?? 0);
    const [pred, po] = q.strnjen ? [0, 0] : [q.pred ?? 0, q.po ?? 0];
    const vrh = p.y + Math.max(0, pred - (p.po ?? 0));
    const dno = vrh + (vrstic(m.sirina, siroko, pt) + m.prelomov) * enojna + (vrstica ? 0 : Math.max(0, (m.visoko ?? 0) - enojna));
    (p.y = dno + po), (p.po = po);
    if (m.pt) (p.vsebina = dno), (p.vrstica = enojna);
    p.koraki?.push((drugi) => dodajOdstavek(drugi, m, q, vrstica, prazna));
    return [vrh, dno];
  }
  /** Vrstica tabele ali druga vsebina znane visine. */
  function dodajVisino(p: Prostor, visina: number): void {
    (p.y += visina), (p.po = 0);
    p.koraki?.push((drugi) => dodajVisino(drugi, visina));
  }
  /** Ista vsebina v prostoru druge sirine. */
  const naSirino = (p: Prostor, sirina: number | undefined): Prostor => {
    const drugi: Prostor = { y: 0, sirina };
    for (const korak of p.koraki ?? []) korak(drugi);
    return drugi;
  };
  /** Najbolj levi in najbolj desni zacetek vrstice odstavka glede na levi rob prostora. */
  function zacetki(q: Zamik): [levo: number, desno: number] {
    const levo = q.levo ?? 0;
    const prva = levo + (q.prva ?? 0);
    return [Math.min(levo, prva), Math.max(levo, prva)];
  }
  /**
   * Najbolj desna nastavljena lega, na kateri se besedilo za tabulatorjem zacne oziroma konca. Lega besedila pred tabulatorjem je ocena, zato
   * steje najslabsi izid pri ozji in sirsi pisavi. Pri visecem zamiku je prva lega levi zamik, za stevilko seznama so vse lege leve.
   */
  function tabulatorji(q: Zamik, m: Mera, prostor = 480): [zacetek: number, konec: number] {
    const lege = Object.entries(q.tabi ?? {}).flatMap(([t, vrsta]) => (vrsta ? [[Number(t), vrsta] as const] : [])).sort((a, b) => a[0] - b[0]);
    const izid: [number, number] = [0, 0];
    if (!lege.length) return izid;
    const [levo, polje] = [q.levo ?? 0, Math.max(36, prostor - (q.levo ?? 0))];
    const tabi = [...(m.stevilka ? [12] : []), ...(m.tabi ?? [])];
    for (const merilo of [0.8, 1, 1.25]) {
      let [x, delez] = [levo + (q.prva ?? 0), 1];
      tabi.forEach((w, i) => {
        if (w < 0) return void ([x, delez] = [levo, 1]);
        x += w * merilo * delez;
        if (x > levo + polje) x = levo + ((x - levo) % polje);
        const lega = lege.find(([t]) => t > x + 1);
        delez = 1;
        if (x < levo - 1 && (!lega || lega[0] > levo)) x = levo;
        else if (!lega) x += 36;
        else {
          x = lega[0];
          if (lega[1] === 1 || (m.stevilka && !i)) izid[0] = Math.max(izid[0], x);
          else (izid[1] = Math.max(izid[1], x)), (delez = 0);
        }
      });
    }
    return izid;
  }
  /** Odstavek v celici ali polju: besedilo cez rob prostora je odrezano. 12 pt je navaden negativni zamik v celici. */
  const cezRobProstora = (p: Pick<Prostor, "sirina">, q: Zamik, m: Mera): boolean => {
    const [[levo, desno], [tab, konec]] = [zacetki(q), tabulatorji(q, m, p.sirina)];
    return levo < -12 || (q.desno ?? 0) < -12 || (p.sirina !== undefined && desno > Math.max(p.sirina - 3, 12)) || Math.max(tab, konec - 9) > Math.max((p.sirina ?? 480) - 3, 12);
  };
  /** Odstavek neposredno na strani; x = zacetek prostora (tabela, stolpec) od levega roba besedila. */
  function naStran(rob: Rob, q: Zamik, m?: Mera, x = 0): void {
    const [[levo, desno], [tab, konec]] = [zacetki(q), m ? tabulatorji(q, m) : [0, 0]];
    rob.levo = Math.min(rob.levo, x + levo);
    rob.zacetek = Math.max(rob.zacetek, x + desno);
    if (tab) rob.tab = Math.max(rob.tab, x + tab);
    if (konec) rob.konec = Math.max(rob.konec, x + konec);
    rob.desno = Math.max(rob.desno, -(q.desno ?? 0));
    rob.visoko = Math.max(rob.visoko, m?.visoko ?? 0);
  }
  /** Besedila je za prostor te visine prevec (zadnja vrstica je vsaj deloma odrezana): vidi se samo del. */
  const pretesno = (p: Pick<Prostor, "vsebina" | "vrstica">, visina: number) => visina < 5 || (p.vsebina ?? 0) > visina + 0.25 * (p.vrstica ?? 12);
  /** Vrstica tabele s stalno visino: tesna, visja od strani ali z vec besedila, kot ga gre na stran (na naslednjo se ne nadaljuje). */
  const tesnaVrstica = (p: Pick<Prostor, "vsebina" | "vrstica">, visina: number) => pretesno(p, visina) || visina > 1000 || (p.vsebina ?? 0) > 690;
  /** Razmik, natancna visina vrstice ali znak konca odstavka, ob katerem besedilo morda ni vec na strani; pod polovico visine so vrstice druga cez drugo. */
  const nenavaden = (q: Zamik, vrstica = 0, pt = 0) => (q.delez ?? 1) < 0.5 || (q.delez ?? 1) > 20 || Math.max(q.pred ?? 0, q.po ?? 0, q.najmanj ?? 0, vrstica) > 400 || pt > 96;
  /** Navpicno besedilo: visina prostora je dolzina vrstice, sirina pa visina besedila. V nizkem prostoru so besede razlomljene na zloge. */
  const navpicnoTesno = (p: Prostor, visina: number): boolean => {
    const q = naSirino(p, visina);
    return pretesno(q, p.sirina ?? 480) || (visina < 40 && (q.vsebina ?? 0) > 1.5 * (q.vrstica ?? 12));
  };

  /** V stolpcu, ozjem od ene besede, so besede razlomljene in odrezane. */
  const OZEK = 60;
  /** Najozji stolpec odseka; stolpci = [sirina z razmikoma, razmika]. Presiroke LibreOffice skrci na sirino polja, razmiki ostanejo. */
  const najozjiStolpec = (polje: number, stolpci: ReadonlyArray<readonly [number, number]>): number => {
    const merilo = Math.min(1, polje / stolpci.reduce((a, [w]) => a + w, 0));
    return Math.min(...stolpci.map(([w, razmika]) => w * merilo - razmika));
  };

  const obseg = (l: number | Poravnava, od: number, doKod: number, velikost: number) => (typeof l === "number" ? od + l : l === "zacetek" ? od : l === "konec" ? doKod - velikost : (od + doKod - velikost) / 2);
  const presek = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
  /**
   * Ali je kaj besedila odseka zunaj strani ali pod likom. Lega sidrnega odstavka na strani je ocenjena od zadnjega izrecnega preloma strani;
   * na poznejsih straneh ni znana, zato velja le velik odmik. glava: lik v glavi ali nogi besedila telesa ne prekrije.
   */
  function presodiStran(rob: Rob, s: Stran, glava = false): boolean {
    const [polje, vrsta] = [s.sirina - s.levo - s.desno, s.visina - Math.abs(s.zgoraj) - Math.abs(s.spodaj)];
    if (polje < 36 || vrsta < 36 || rob.levo < -s.levo - 1 || Math.max(rob.zacetek, rob.konec) > s.sirina - s.levo - 6 || rob.desno > s.desno + 1) return true;
    // besedilo stoji ob dnu slike v isti vrstici: slika, visja od strani, ga potisne pod njo
    if (rob.visoko > vrsta) return true;
    // za tabulatorjem za desnim robom se vrstica ne prelomi: besedilo tece s strani
    if (rob.tab > polje + 6) return true;
    if (cezRob(rob, polje, s.levo + 1, s.desno - 6)) return true;
    if (rob.liki.length * (rob.vrstice.length + rob.liki.length) > 2e6) return true;
    const okvirji = rob.liki.map((l) => {
      const [x0, xD] = l.xOd === "stran" ? [0, s.sirina] : l.xOd === "daljniRob" ? [s.sirina - s.desno, s.sirina] : [s.levo, s.sirina - s.desno];
      const sidro = Math.abs(s.zgoraj) + l.sidro;
      const [y0, yD] = l.yOd === "stran" ? [0, s.visina] : l.yOd === "daljniRob" ? [s.visina - Math.abs(s.spodaj), s.visina] : l.yOd === "rob" ? [Math.abs(s.zgoraj), s.visina - Math.abs(s.spodaj)] : [sidro, sidro + l.visina];
      return { l, x: obseg(l.x, x0, xD, l.sirina), y: obseg(l.y, y0, yD, l.visina) };
    });
    for (const { l, x, y } of okvirji) {
      if (!l.besedilo) continue;
      if (x + l.sirina < 6 || x > s.sirina - 6 || (l.vsebina ?? 0) > s.visina) return true;
      if (x + (l.prva ?? Infinity) < -6 || x + (l.zadnja ?? 0) > s.sirina - 6) return true;
      if (l.yOd !== "odstavek") {
        if (y + l.visina < 6 || y > s.visina - 6) return true;
        // sidrni odstavek je na strani, zato lik z odmikom do spodnjega roba ne more biti pod njo
      } else if (typeof l.y === "number" && (l.sidro < vrsta ? y + l.visina < 6 || (l.y > Math.abs(s.spodaj) - 6 && y + l.sidro / 4 > s.visina - 6) : l.y > 150 || l.y + l.visina < -150)) return true;
    }
    return okvirji.some(({ l, x, y }) => {
      if (!l.pokriva) return false;
      const cez = (x0: number, x1: number, y0: number, y1: number) => presek(x, x + l.sirina, x0, x1) > 12 && presek(y, y + l.visina, y0, y1) > 4;
      const drugi = okvirji.some((d) => d.l.besedilo && d.l !== l && d.l.z < l.z && d.l.stran === l.stran && presek(x, x + l.sirina, d.x, d.x + d.l.sirina) > d.l.sirina * 0.4 && presek(y, y + l.visina, d.y, d.y + d.l.visina) > d.l.visina * 0.4);
      if (drugi || glava || l.pokriva === "like") return drugi;
      // na poznejsi strani brez izrecnega preloma ni znano, katere vrstice so ob liku z lego glede na stran
      if (l.yOd !== "odstavek" && l.sidro >= vrsta) return cez(s.levo, s.levo + polje, Math.abs(s.zgoraj), Math.abs(s.zgoraj) + vrsta);
      return rob.vrstice.some((v) => {
        const [v0, v1] = [Math.abs(s.zgoraj) + v.y0, Math.abs(s.zgoraj) + v.y1];
        // ocena vrstic je tem slabsa, cim dlje so od sidra ali od zacetka strani
        const negotovo = 0.2 * Math.abs(l.yOd === "odstavek" ? v.y0 - l.sidro : v.y0);
        const od = s.levo + (v.od ?? 0) * polje;
        return v.stran === l.stran && cez(od + v.x0, od + v.x1, v0 - negotovo, v1 + negotovo);
      });
    });
  }
  return { A4, novRob, dodajBesedilo, dodajOdstavek, dodajVisino, naSirino, zacetki, cezRobProstora, naStran, pretesno, tesnaVrstica, nenavaden, navpicnoTesno, OZEK, najozjiStolpec, noveMeje, zahtevaj, zunajMej, cezRob, presodiStran };
}
export type JedroPostavitve = ReturnType<typeof jedroPostavitve>;
