// Izdelano: scripts/android-bralnik.mts. Ne spreminjaj rocno.
Object.hasOwn = Object.hasOwn || ((o, k) => Object.prototype.hasOwnProperty.call(o, k));
globalThis.onmessage = (() => {
    "use strict";
    const izBase64 = (s) => {
        const d = atob(s);
        const b = new Uint8Array(d.length);
        for (let i = 0; i < d.length; i++)
            b[i] = d.charCodeAt(i);
        return b;
    };
    const vBase64 = (b) => {
        let s = "";
        for (let i = 0; i < b.length; i += 8192)
            s += String.fromCharCode(...b.subarray(i, i + 8192));
        return btoa(s);
    };
    const napihni = (b, o) => {
        const s = most.napihni(vBase64(b), o.maxOutputLength);
        if (s === "!")
            throw Object.assign(new Error("meja"), { code: "ERR_BUFFER_TOO_LARGE" });
        if (typeof s !== "string")
            throw new Error("poskodovan tok");
        return izBase64(s);
    };
    const naloziPdf = () => Promise.reject(new Error("brez PDF"));
    var __name = (f) => f;
    const xml = (function jedroXml() {
        const Napaka = function (razlog) {
            return Object.assign(new Error(razlog), { razlog });
        };
        const DOVOLJ = { dovolj: true };
        const preveriRok = (rok) => {
            if (Date.now() > rok)
                throw new Napaka("cas");
        };
        const ENTITETE = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
        function odkodirajXml(s) {
            if (!s.includes("&"))
                return s;
            return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/gi, (_, e) => {
                var _a;
                if (e[0] !== "#")
                    return (_a = ENTITETE[e.toLowerCase()]) !== null && _a !== void 0 ? _a : "";
                const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
            });
        }
        const presledek = (c) => c === 32 || (c >= 9 && c <= 13);
        function atribut(notr, ime) {
            if (!notr.includes(ime))
                return undefined;
            let i = 0;
            while (i < notr.length) {
                if (!presledek(notr.charCodeAt(i))) {
                    i++;
                    continue;
                }
                while (presledek(notr.charCodeAt(i)))
                    i++;
                const a = i;
                for (let c = notr.charCodeAt(i); i < notr.length && !presledek(c) && c !== 61 && c !== 47 && c !== 62 && c !== 34 && c !== 39; c = notr.charCodeAt(i))
                    i++;
                const b = i;
                while (presledek(notr.charCodeAt(i)))
                    i++;
                if (notr.charCodeAt(i) !== 61)
                    continue;
                i++;
                while (presledek(notr.charCodeAt(i)))
                    i++;
                const narekovaj = notr[i];
                if (narekovaj !== '"' && narekovaj !== "'")
                    continue;
                const konec = notr.indexOf(narekovaj, i + 1);
                if (konec < 0)
                    return undefined;
                if (b - a === ime.length && notr.startsWith(ime, a))
                    return odkodirajXml(notr.slice(i + 1, konec));
                i = konec + 1;
            }
            return undefined;
        }
        const vklopljeno = (notr, ime = "w:val") => { var _a; return !/^(0|false|off)$/i.test((_a = atribut(notr, ime)) !== null && _a !== void 0 ? _a : "true"); };
        const PROSTORI = Object.fromEntries(([
            ["http://schemas.openxmlformats.org/", "w wordprocessingml/2006/main|_ spreadsheetml/2006/main|mc markup-compatibility/2006|r officeDocument/2006/relationships|a drawingml/2006/main|m officeDocument/2006/math|wp drawingml/2006/wordprocessingDrawing|pic drawingml/2006/picture|c drawingml/2006/chart|dgm drawingml/2006/diagram|xdr drawingml/2006/spreadsheetDrawing|rel package/2006/relationships|ds officeDocument/2006/customXml|cp package/2006/metadata/core-properties|ep officeDocument/2006/extended-properties|cup officeDocument/2006/custom-properties|vt officeDocument/2006/docPropsVTypes|sl schemaLibrary/2006/main"],
            ["http://purl.oclc.org/ooxml/", "w wordprocessingml/main|_ spreadsheetml/main|r officeDocument/relationships|a drawingml/main|m officeDocument/math|wp drawingml/wordprocessingDrawing|pic drawingml/picture|c drawingml/chart|dgm drawingml/diagram|xdr drawingml/spreadsheetDrawing|ds officeDocument/customXml|ep officeDocument/extendedProperties|vt officeDocument/docPropsVTypes"],
            ["http://schemas.microsoft.com/office/", "w14 word/2010/wordml|w15 word/2012/wordml|w16 word/2018/wordml|w16cex word/2018/wordml/cex|w16cid word/2016/wordml/cid|w16se word/2015/wordml/symex|w16sdtdh word/2020/wordml/sdtdatahash|w16sdtfl word/2024/wordml/sdtformatlock|w16du word/2023/wordml/word16du|wne word/2006/wordml|wps word/2010/wordprocessingShape|wpg word/2010/wordprocessingGroup|wpc word/2010/wordprocessingCanvas|wpi word/2010/wordprocessingInk|wp14 word/2010/wordprocessingDrawing|a14 drawing/2010/main|a16 drawing/2014/main|asvg drawing/2016/SVG/main|adec drawing/2017/decorative|aink drawing/2016/ink|am3d drawing/2017/model3d|cx drawing/2014/chartex|oel 2019/extlst|x14 spreadsheetml/2009/9/main|x15 spreadsheetml/2010/11/main|xm excel/2006/main"],
            ["urn:schemas-microsoft-com:", "v vml|o office:office|w10 office:word|x office:excel"],
            ["urn:oasis:names:tc:opendocument:xmlns:", "office office:1.0|text text:1.0|style style:1.0|fo xsl-fo-compatible:1.0|table table:1.0|draw drawing:1.0|svg svg-compatible:1.0|number datastyle:1.0|presentation presentation:1.0|dr3d dr3d:1.0|chart chart:1.0|form form:1.0|script script:1.0|config config:1.0|meta meta:1.0|manifest manifest:1.0|db database:1.0"],
            ["urn:org:documentfoundation:names:experimental:", "loext office:xmlns:loext:1.0|calcext calc:xmlns:calcext:1.0"],
            ["urn:openoffice:names:experimental:", "field ooo-ms-interop:xmlns:field:1.0|formx ooxml-odf-interop:xmlns:form:1.0"],
            ["http://www.w3.org/", "fo 1999/XSL/Format|svg 2000/svg|xlink 1999/xlink|math 1998/Math/MathML|xhtml 1999/xhtml|grddl 2003/g/data-view#|css3t TR/css3-text/|xsi 2001/XMLSchema-instance|xsd 2001/XMLSchema|xforms 2002/xforms|dom 2001/xml-events"],
            ["http://openoffice.org/", "ooo 2004/office|ooow 2004/writer|oooc 2004/calc|rpt 2005/report|tableooo 2009/table|drawooo 2010/draw|officeooo 2009/office"],
            ["http://purl.org/dc/", "dc elements/1.1/|dcterms terms/|dcmitype dcmitype/"],
        ]).flatMap(([zacetek, ostali]) => ostali.split("|").map((y) => [zacetek + y.slice(y.indexOf(" ") + 1), y.slice(0, y.indexOf(" ")).replace("_", "")])));
        const KANONICNE = new Set(Object.values(PROSTORI));
        const NASE_PREDPONE = new Set(["w", "office", "text", "mc", "r", "style", "fo", "table", "draw", "a", "wps", "v", "m"]);
        const MC_PODPRTO = new Set(["wps", "wpg", "wpc", "w14", "wpi", "wp14", "w15", "a14", "x14", "x15"]);
        const MC_ENOTNO = new Set(["wps", "wpg", "wpc", "w14", "x14", "x15"]);
        function besediloDela(b) {
            var _a;
            const utf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0x3c && b[1] === 0) ? "utf-16le" : (b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0 && b[1] === 0x3c) ? "utf-16be" : undefined;
            let s;
            try {
                s = new TextDecoder(utf16 !== null && utf16 !== void 0 ? utf16 : "utf-8", { fatal: true }).decode(b);
            }
            catch (_b) {
                throw new Napaka("kodiranje");
            }
            const zapisano = (_a = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']*)["']/.exec(s.slice(0, 300))) === null || _a === void 0 ? void 0 : _a[1];
            if (s.includes("\u0000") || (zapisano !== undefined && !(utf16 ? /^utf-?16(?:le|be)?$/i : /^utf-?8$/i).test(zapisano)))
                throw new Napaka("kodiranje");
            return s;
        }
        function atributi(notr) {
            const izid = [];
            let i = 0;
            while (i < notr.length && !presledek(notr.charCodeAt(i)))
                i++;
            while (i < notr.length) {
                while (presledek(notr.charCodeAt(i)))
                    i++;
                const a = i;
                for (let c = notr.charCodeAt(i); i < notr.length && !presledek(c) && c !== 61 && c !== 34 && c !== 39; c = notr.charCodeAt(i))
                    i++;
                const ime = notr.slice(a, i);
                while (presledek(notr.charCodeAt(i)))
                    i++;
                if (notr.charCodeAt(i) !== 61) {
                    if (i === a)
                        i++;
                    continue;
                }
                i++;
                while (presledek(notr.charCodeAt(i)))
                    i++;
                const konec = notr.indexOf(notr[i], i + 1);
                if ((notr[i] !== '"' && notr[i] !== "'") || konec < 0)
                    return izid;
                izid.push([ime, notr.slice(i + 1, konec)]);
                i = konec + 1;
            }
            return izid;
        }
        function novoOkolje(prej, notr, preskoceno) {
            let novo;
            for (const [ime, v] of atributi(notr)) {
                if (ime !== "xmlns" && !ime.startsWith("xmlns:"))
                    continue;
                const [p, uri] = [ime.slice(6), odkodirajXml(v)];
                if (prej.uri.get(p) === uri)
                    continue;
                const kanon = Object.hasOwn(PROSTORI, uri) ? PROSTORI[uri] : undefined;
                if (kanon === undefined && NASE_PREDPONE.has(p) && !preskoceno)
                    throw new Napaka("poskodovan");
                novo !== null && novo !== void 0 ? novo : (novo = { uri: new Map(prej.uri), imena: new Map(prej.imena), prevedena: new Map() });
                novo.uri.set(p, uri);
                const nova = kanon !== null && kanon !== void 0 ? kanon : (p && KANONICNE.has(p) ? `tuj-${p}` : p);
                if (nova === p)
                    novo.imena.delete(p);
                else
                    novo.imena.set(p, nova);
            }
            return novo !== null && novo !== void 0 ? novo : prej;
        }
        function kanonicno({ uri, imena, prevedena }, ime, element = false) {
            const ze = prevedena.get(ime);
            if (ze !== undefined)
                return ze;
            const i = ime.indexOf(":");
            if (element && i >= 0 && !uri.has(ime.slice(0, i)))
                throw new Napaka("poskodovan");
            const p = imena.get(i < 0 ? "" : ime.slice(0, i));
            const k = p === undefined ? ime : `${p ? `${p}:` : ""}${ime.slice(i + 1)}`;
            if (prevedena.size < 5000)
                prevedena.set(ime, k);
            return k;
        }
        const zNasimiPredponami = (ok, ime, notr, prazna) => `${ime}${atributi(notr).map(([a, v]) => ` ${a.includes(":") && !a.startsWith("xmlns:") ? kanonicno(ok, a) : a}="${v.replace(/"/g, "&quot;")}"`).join("")}${prazna ? "/" : ""}`;
        function prehodiXml(xml, rok, oznaka, besedilo, neizbrano, razlika) {
            var _a, _b;
            const neveljaven = () => {
                throw new Napaka("poskodovan");
            };
            let okolje = { uri: new Map(), imena: new Map(), prevedena: new Map() };
            const zunanja = [];
            const odprti = [];
            const vsi = [];
            const sklad = [];
            const alternative = [];
            let preskok = 0;
            let i = 0;
            let n = 0;
            let prostor = xml.indexOf("xmlns");
            const odlomek = prostor < 0;
            let koren = false;
            const beseda = (s) => {
                var _a;
                const stars = vsi[vsi.length - 1];
                if (stars === undefined) {
                    if (s.trim())
                        neveljaven();
                    return;
                }
                if (alternative.length && (stars === "w:t" || stars === "a:t" || stars === "m:t"))
                    for (const a of preskok ? [alternative[alternative.length - 1]] : alternative)
                        a.besedila[preskok ? 1 : 0] += s;
                if (!preskok)
                    besedilo(s, (_a = sklad[sklad.length - 1]) !== null && _a !== void 0 ? _a : "");
            };
            while (i < xml.length) {
                const lt = xml.indexOf("<", i);
                if (lt < 0) {
                    beseda(xml.slice(i));
                    break;
                }
                if (lt > i)
                    beseda(xml.slice(i, lt));
                if (++n % 2048 === 0)
                    preveriRok(rok);
                const prvi = xml.charCodeAt(lt + 1);
                if (prvi === 33 || prvi === 63) {
                    const [zacetek, konec] = prvi === 63 ? ["<?", "?>"] : xml.startsWith("<!--", lt) ? ["<!--", "-->"] : xml.startsWith("<![CDATA[", lt) ? ["<![CDATA[", "]]>"] : ["", ""];
                    const k = zacetek ? xml.indexOf(konec, lt + zacetek.length) : -1;
                    if (k < 0)
                        neveljaven();
                    if (konec === "]]>")
                        beseda(xml.slice(lt + 9, k).replace(/&/g, "&amp;"));
                    i = k + konec.length;
                    continue;
                }
                let gt = -1;
                for (let j = lt + 1; j >= 0 && j < xml.length; j++) {
                    const c = xml.charCodeAt(j);
                    if (c === 62) {
                        gt = j;
                        break;
                    }
                    if (c === 34 || c === 39)
                        if ((j = xml.indexOf(c === 34 ? '"' : "'", j + 1)) < 0)
                            break;
                }
                if (gt < 0)
                    neveljaven();
                i = gt + 1;
                if (prvi === 47) {
                    const ime = vsi.pop();
                    if (ime === undefined || odprti.pop() !== xml.slice(lt + 2, gt).trimEnd())
                        neveljaven();
                    if (preskok)
                        preskok = odprti.length < preskok ? 0 : preskok;
                    else if (ime === "mc:AlternateContent") {
                        const a = alternative.pop();
                        if (!a.izbrana && a.preskocena)
                            neizbrano === null || neizbrano === void 0 ? void 0 : neizbrano();
                        else if (a.negotova && a.besedila[0].replace(/\s+/g, "") !== a.besedila[1].replace(/\s+/g, ""))
                            razlika === null || razlika === void 0 ? void 0 : razlika();
                    }
                    else if (ime !== "mc:Choice" && ime !== "mc:Fallback") {
                        sklad.pop();
                        oznaka({ ime: ime, zapira: true, prazna: false, notr: `/${ime}` }, sklad);
                    }
                    if (((_a = zunanja[zunanja.length - 1]) === null || _a === void 0 ? void 0 : _a.globina) === odprti.length + 1)
                        okolje = zunanja.pop().okolje;
                    continue;
                }
                let k = lt + 1;
                for (let c = prvi; k < gt && !presledek(c) && c !== 47; c = xml.charCodeAt(k))
                    k++;
                const surovo = xml.slice(lt + 1, k);
                if (!surovo)
                    neveljaven();
                const prazna = xml.charCodeAt(gt - 1) === 47;
                let notr = xml.slice(lt + 1, gt);
                const zunanje = okolje;
                if (prostor >= 0 && prostor < lt)
                    prostor = xml.indexOf("xmlns", lt);
                if (prostor >= 0 && prostor < gt)
                    okolje = novoOkolje(okolje, notr, preskok > 0);
                const ime = odlomek ? surovo : kanonicno(okolje, surovo, true);
                if (!odprti.length && (koren || !(koren = true)))
                    neveljaven();
                if (okolje.imena.size && !preskok && (okolje.imena.size > 1 || !okolje.imena.has("")))
                    notr = zNasimiPredponami(okolje, ime, notr, prazna);
                if (!prazna) {
                    odprti.push(surovo);
                    if (okolje !== zunanje)
                        zunanja.push({ globina: odprti.length, okolje: zunanje });
                }
                const stars = vsi[vsi.length - 1];
                if (!prazna)
                    vsi.push(ime);
                const a = alternative[alternative.length - 1];
                if (preskok) {
                    if (ime === "w16se:symEx" && a)
                        a.negotova = false;
                }
                else if (ime === "mc:AlternateContent") {
                    if (!prazna)
                        alternative.push({ izbrana: false, preskocena: false, nadomestna: false, negotova: false, besedila: ["", ""] });
                }
                else if ((ime === "mc:Choice" || ime === "mc:Fallback") && stars === "mc:AlternateContent" && a) {
                    const zahteve = ((_b = atribut(notr, "Requires")) !== null && _b !== void 0 ? _b : "").split(/\s+/).filter(Boolean).map((p) => { const u = okolje.uri.get(p); return [p, u !== undefined && Object.hasOwn(PROSTORI, u) ? PROSTORI[u] : ""]; });
                    if (ime === "mc:Choice" && !zahteve.every(([p, k]) => p === k && MC_ENOTNO.has(k)))
                        a.negotova = true;
                    if (!a.izbrana && (ime === "mc:Fallback" || zahteve.every(([, k]) => MC_PODPRTO.has(k))))
                        a.izbrana = true;
                    else if (!prazna)
                        (a.preskocena = true), (preskok = odprti.length);
                }
                else {
                    oznaka({ ime, zapira: false, prazna, notr }, sklad);
                    if (!prazna)
                        sklad.push(ime);
                }
                if (prazna)
                    okolje = zunanje;
            }
            preveriRok(rok);
            if (odprti.length || !n)
                neveljaven();
        }
        function korenXml(xml, rok) {
            let ime = "";
            try {
                prehodiXml(xml, rok, (o) => {
                    ime = o.ime;
                    throw DOVOLJ;
                }, () => undefined);
            }
            catch (e) {
                if (e !== DOVOLJ)
                    throw e;
            }
            return ime;
        }
        function zbiralnik(znakov) {
            const deli = [];
            let dolzina = 0;
            return {
                dodaj(s) {
                    const ostane = znakov + 1 - dolzina;
                    if (s.length >= ostane) {
                        deli.push(s.slice(0, ostane));
                        dolzina += ostane;
                        if (dolzina > znakov)
                            throw DOVOLJ;
                        return;
                    }
                    deli.push(s);
                    dolzina += s.length;
                },
                zakljuci(delo) {
                    try {
                        delo();
                    }
                    catch (e) {
                        if (e !== DOVOLJ)
                            throw e;
                    }
                    return deli.join("");
                },
            };
        }
        return { Napaka, DOVOLJ, preveriRok, odkodirajXml, atribut, atributi, vklopljeno, besediloDela, prehodiXml, korenXml, zbiralnik };
    })();
    const vid = (function jedroVidnosti(x) {
        const { atribut, prehodiXml } = x;
        const PRAG_KONTRASTA = 1.2;
        const POUDARKI = new Map(Object.entries({
            white: "ffffff", black: "000000", yellow: "ffff00", green: "00ff00", cyan: "00ffff", magenta: "ff00ff", blue: "0000ff", red: "ff0000",
            darkblue: "000080", darkcyan: "008080", darkgreen: "008000", darkmagenta: "800080", darkred: "800000", darkyellow: "808000", darkgray: "808080", lightgray: "c0c0c0",
        }));
        const hex = (v) => {
            const s = (v !== null && v !== void 0 ? v : "").trim().replace(/^#/, "").toLowerCase();
            return /^[0-9a-f]{6}$/.test(s) ? s : undefined;
        };
        const kanali = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
        const vHex = (k) => k.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("");
        const mesaj = (a, b, p) => {
            const kb = kanali(b);
            return vHex(kanali(a).map((c, i) => c * p + kb[i] * (1 - p)));
        };
        const svetlosti = new Map();
        function svetlost(h) {
            let s = svetlosti.get(h);
            if (s === undefined) {
                const k = kanali(h).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
                s = 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
                if (svetlosti.size < 5000)
                    svetlosti.set(h, s);
            }
            return s;
        }
        const temna = (h) => {
            const [r, g, b] = kanali(h);
            return (r * 76 + g * 151 + b * 29) / 256 <= 156;
        };
        function osvetli(h, mod, odmik) {
            const [r, g, b] = kanali(h).map((c) => c / 255);
            const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
            const [l0, d] = [(max + min) / 2, max - min];
            const l = Math.min(1, Math.max(0, l0 * mod + odmik));
            if (!d)
                return vHex([l * 255, l * 255, l * 255]);
            const s = d / (1 - Math.abs(2 * l0 - 1));
            const ton = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
            const c = (1 - Math.abs(2 * l - 1)) * s;
            const [y, m] = [c * (1 - Math.abs((ton % 2) - 1)), l - c / 2];
            const k = [[c, y, 0], [y, c, 0], [0, c, y], [0, y, c], [y, 0, c], [c, 0, y]][Math.floor(ton) % 6];
            return vHex(k.map((v) => (v + m) * 255));
        }
        function proti(barva, ozadje, kritje) {
            if (ozadje === "?" || barva === "?")
                return "dvom";
            if (barva === "auto")
                return "vidno";
            const [a, b] = [svetlost(kritje >= 1 ? barva : mesaj(barva, ozadje, kritje)), svetlost(ozadje)];
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) <= PRAG_KONTRASTA ? "skrito" : "vidno";
        }
        const razlage = (b) => (b.length > 6 ? b.split("/") : [b]);
        const zdruzi = (a, b) => (a === undefined || a === b ? b : "dvom");
        function presodi(veriga, ozadja, velikost = "pt") {
            var _a, _b;
            let { skrit, visina, sirina, poudarek, senca, barva, kritje, dvom, okras, vrstica, razmik } = (_a = veriga[0]) !== null && _a !== void 0 ? _a : {};
            let pt = (_b = veriga[0]) === null || _b === void 0 ? void 0 : _b[velikost];
            for (let i = 1; i < veriga.length; i++) {
                const v = veriga[i];
                if (v === undefined)
                    continue;
                skrit !== null && skrit !== void 0 ? skrit : (skrit = v.skrit);
                pt !== null && pt !== void 0 ? pt : (pt = v[velikost]);
                visina !== null && visina !== void 0 ? visina : (visina = v.visina);
                sirina !== null && sirina !== void 0 ? sirina : (sirina = v.sirina);
                poudarek !== null && poudarek !== void 0 ? poudarek : (poudarek = v.poudarek);
                senca !== null && senca !== void 0 ? senca : (senca = v.senca);
                barva !== null && barva !== void 0 ? barva : (barva = v.barva);
                kritje !== null && kritje !== void 0 ? kritje : (kritje = v.kritje);
                dvom !== null && dvom !== void 0 ? dvom : (dvom = v.dvom);
                okras !== null && okras !== void 0 ? okras : (okras = v.okras);
                vrstica !== null && vrstica !== void 0 ? vrstica : (vrstica = v.vrstica);
                razmik !== null && razmik !== void 0 ? razmik : (razmik = v.razmik);
            }
            if (skrit)
                return "skrito";
            const tock = ((pt !== null && pt !== void 0 ? pt : 10) * (visina !== null && visina !== void 0 ? visina : 100)) / 100;
            if (tock <= 1 || (tock * (sirina !== null && sirina !== void 0 ? sirina : 100)) / 100 <= 1)
                return "skrito";
            if (tock < 3 || tock > 96 || (sirina !== null && sirina !== void 0 ? sirina : 100) < 50 || (vrstica && vrstica < tock * 0.6))
                dvom = true;
            if (razmik && (razmik > Math.max(10, tock) || razmik < -0.25 * tock))
                dvom = true;
            poudarek !== null && poudarek !== void 0 ? poudarek : (poudarek = "brez");
            senca !== null && senca !== void 0 ? senca : (senca = "brez");
            barva !== null && barva !== void 0 ? barva : (barva = "auto");
            kritje !== null && kritje !== void 0 ? kritje : (kritje = 1);
            const lastno = poudarek !== "brez" ? poudarek : senca !== "brez" ? senca : undefined;
            let izid;
            const barve = razlage(barva);
            for (const o of lastno === undefined ? ozadja : [lastno])
                for (const p of razlage(o))
                    for (const b of barve)
                        izid = zdruzi(izid, proti(b, p, kritje));
            if (barve.includes("auto") && poudarek !== "brez")
                for (const o of senca !== "brez" ? [senca] : ozadja)
                    for (const p of razlage(o))
                        izid = zdruzi(izid, p === "?" ? "dvom" : proti(temna(p) ? "ffffff" : "000000", poudarek, kritje));
            return dvom || (okras && izid === "skrito") ? "dvom" : (izid !== null && izid !== void 0 ? izid : "vidno");
        }
        function preberiTemo(xml, preslikava, rok, neznan) {
            var _a;
            const t = new Map();
            if (!xml) {
                for (const n of ["background1", "background2", "bg1", "bg2"])
                    t.set(n, "ffffff");
                for (const n of ["text1", "text2", "tx1", "tx2"])
                    t.set(n, "000000");
                return t;
            }
            const MESTA = /^a:(?:(?:dk|lt)[12]|accent[1-6]|hlink|folHlink)$/;
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b;
                const mesto = (_a = sklad[sklad.length - 1]) !== null && _a !== void 0 ? _a : "";
                if (o.zapira)
                    return;
                if ((neznan === null || neznan === void 0 ? void 0 : neznan(o, sklad)) && !sklad.some((y) => /^a:(?:objectDefaults|extLst|ext)$/.test(y)))
                    t.set("neznano", "da");
                if (o.ime === "a:latin" && /^a:m(?:aj|in)orFont$/.test(mesto))
                    t.set(mesto === "a:majorFont" ? "pisava:major" : "pisava:minor", ((_b = atribut(o.notr, "typeface")) !== null && _b !== void 0 ? _b : "").toLowerCase());
                if (mesto === "a:fillStyleLst" && !t.has("polnilo"))
                    t.set("polnilo", o.ime === "a:solidFill" ? "enobarvno" : "drugo");
                if (!MESTA.test(mesto) || t.has(mesto.slice(2)))
                    return;
                const b = o.ime === "a:srgbClr" ? hex(atribut(o.notr, "val")) : o.ime === "a:sysClr" ? hex(atribut(o.notr, "lastClr")) : undefined;
                if (b)
                    t.set(mesto.slice(2), b);
            }, () => undefined);
            const kratko = (n) => n.replace(/^dark/, "dk").replace(/^light/, "lt").replace(/^hyperlink$/, "hlink").replace(/^followedHyperlink$/, "folHlink");
            const dodaj = (ime, iz) => {
                const b = t.get(kratko(iz));
                if (b)
                    t.set(ime, b);
            };
            for (const n of ["dark1", "light1", "dark2", "light2", "hyperlink", "followedHyperlink"])
                dodaj(n, n);
            for (const [k, privzeto, imena] of [["bg1", "light1", ["background1", "bg1"]], ["t1", "dark1", ["text1", "tx1"]], ["bg2", "light2", ["background2", "bg2"]], ["t2", "dark2", ["text2", "tx2"]]])
                for (const n of imena)
                    dodaj(n, (_a = preslikava === null || preslikava === void 0 ? void 0 : preslikava.get(k)) !== null && _a !== void 0 ? _a : privzeto);
            return t;
        }
        function barvaTeme(tema, ime, odtenek, senca) {
            const b = tema.get(ime);
            if (!b)
                return "?";
            const delez = (v) => (v && /^[0-9a-f]{2}$/i.test(v) ? parseInt(v, 16) / 255 : 1);
            return mesaj(mesaj(b, "000000", delez(senca)), "ffffff", delez(odtenek));
        }
        function barvaElementa(o, tema) {
            var _a, _b, _c, _d, _e, _f;
            const vrsta = o.ime.slice(o.ime.indexOf(":") + 1);
            const val = (_b = (_a = atribut(o.notr, "val")) !== null && _a !== void 0 ? _a : atribut(o.notr, "w14:val")) !== null && _b !== void 0 ? _b : "";
            if (vrsta === "srgbClr")
                return (_c = hex(val)) !== null && _c !== void 0 ? _c : "?";
            if (vrsta === "schemeClr")
                return (_d = tema.get(val)) !== null && _d !== void 0 ? _d : "?";
            if (vrsta === "sysClr")
                return (_e = hex(atribut(o.notr, "lastClr"))) !== null && _e !== void 0 ? _e : "?";
            return vrsta === "prstClr" ? ((_f = POUDARKI.get(val.toLowerCase())) !== null && _f !== void 0 ? _f : "?") : "?";
        }
        function spremenjena(b, o) {
            var _a;
            if (!hex(b))
                return b;
            const vrsta = o.ime.slice(o.ime.indexOf(":") + 1);
            const v = Number((_a = atribut(o.notr, "val")) !== null && _a !== void 0 ? _a : atribut(o.notr, "w14:val")) / 100000;
            if (!Number.isFinite(v))
                return "?";
            if (vrsta === "lumMod")
                return osvetli(b, v, 0);
            if (vrsta === "lumOff")
                return osvetli(b, 1, v);
            if (vrsta === "tint")
                return mesaj(b, "ffffff", v);
            if (vrsta === "shade")
                return mesaj(b, "000000", v);
            if (vrsta === "alpha" && o.ime.startsWith("a:"))
                return v >= 1 ? b : v <= 0 ? "brez" : "?";
            return "?";
        }
        const PISAVE_SIMBOLOV = /^(?:symbol|wingdings(?: ?[23])?|webdings|(?:itc ?)?zapf ?dingbats|marlett|mt extra|ms outlook|bookshelf symbol 7)$/;
        function izSimbolov(s, pisava = "") {
            const simbolna = PISAVE_SIMBOLOV.test(pisava);
            if (!simbolna && !/[-]/.test(s))
                return { besedilo: s, neprebrano: false };
            let neprebrano = false;
            const besedilo = [...s]
                .map((z) => {
                const k = z.codePointAt(0);
                const zasebni = k >= 0xe000 && k <= 0xf8ff;
                if (!zasebni && (!simbolna || /\s/.test(z)))
                    return z;
                const mesto = k >= 0xf000 && k <= 0xf0ff ? k - 0xf000 : k;
                if ((mesto === 0xb7 && (pisava === "symbol" || !simbolna)) || (mesto === 0xa7 && pisava !== "symbol"))
                    return "•";
                if (pisava === "symbol" && mesto < 0x80 && /[\d\s.,;:()[\]{}+\-=/%<>|!?&#_]/.test(String.fromCharCode(mesto)))
                    return String.fromCharCode(mesto);
                neprebrano = true;
                return "";
            })
                .join("");
            return { besedilo, neprebrano };
        }
        const RIMSKE = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
        function stevilkaSeznama(n, oblika, zapis = "") {
            if (oblika === "none")
                return "";
            if (!Number.isSafeInteger(n) || n < 0)
                return null;
            if (oblika === "decimal")
                return String(n);
            if (oblika === "decimalZero")
                return String(n).padStart(2, "0");
            if (oblika === "custom") {
                const m = /^(0*)1, (0*)2, (0*)3, \.\.\.$/.exec(zapis);
                return m && m[1] === m[2] && m[1] === m[3] ? String(n).padStart(m[1].length + 1, "0") : null;
            }
            const velika = oblika.startsWith("upper");
            let s = "";
            if (n < 1 || n > 3999)
                return null;
            if (/^(lower|upper)Letter$/.test(oblika))
                s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
            else if (/^(lower|upper)Alpha$/.test(oblika))
                for (let i = n; i > 0; i = Math.floor((i - 1) / 26))
                    s = String.fromCharCode(97 + ((i - 1) % 26)) + s;
            else if (/^(lower|upper)Roman$/.test(oblika)) {
                let i = n;
                for (const [v, z] of RIMSKE)
                    for (; i >= v; i -= v)
                        s += z;
            }
            else
                return null;
            return velika ? s.toUpperCase() : s;
        }
        const KOMPLEKSNE = /[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
        const AZIJSKE = /[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef\u{20000}-\u{3ffff}]/u;
        const poPisavi = (s) => {
            var _a, _b;
            if (!/[\u0590-\u109f\u1100-\u11ff\u1780-\u17ff\u2e80-\uffef]/.test(s))
                return [[s, "pt"]];
            const kosi = [];
            for (const z of s) {
                const v = KOMPLEKSNE.test(z) ? "ptC" : AZIJSKE.test(z) ? "ptA" : /[\p{L}\p{N}]/u.test(z) ? "pt" : ((_b = (_a = kosi[kosi.length - 1]) === null || _a === void 0 ? void 0 : _a[1]) !== null && _b !== void 0 ? _b : "pt");
                const zadnji = kosi[kosi.length - 1];
                if ((zadnji === null || zadnji === void 0 ? void 0 : zadnji[1]) === v)
                    zadnji[0] += z;
                else
                    kosi.push([z, v]);
            }
            return kosi;
        };
        return { POUDARKI, hex, mesaj, osvetli, presodi, proti, zdruzi, poPisavi, jeSimbolna: (pisava) => PISAVE_SIMBOLOV.test(pisava), preberiTemo, barvaTeme, barvaElementa, spremenjena, izSimbolov, stevilkaSeznama };
    })(xml);
    const svet = (function jedroSveta(x, tabela) {
        const { atribut, atributi, odkodirajXml } = x;
        const ENOTE = new Map([["pt", 1], ["cm", 28.3465], ["mm", 2.83465], ["in", 72], ["pc", 12], ["pi", 12], ["px", 0.75]]);
        function dolzina(v) {
            var _a, _b;
            const m = /^\s*([-+]?\d*\.?\d+)(pt|cm|mm|in|pc|pi|px)?\s*$/.exec(v !== null && v !== void 0 ? v : "");
            return m && (m[2] || Number(m[1]) === 0) ? Number(m[1]) * ((_b = ENOTE.get((_a = m[2]) !== null && _a !== void 0 ? _a : "")) !== null && _b !== void 0 ? _b : 0) : undefined;
        }
        function vObsegu(obseg, v) {
            return obseg.split("|").some((z) => {
                if (z === "*" || z === "razresi" || z === v)
                    return true;
                const rob = /^rob\.\.([\d.]+)pt$/.exec(z);
                if (rob)
                    return v.trim().split(/\s+/).every((d) => { var _a; return !/^[-+.\d]/.test(d) || Math.abs((_a = dolzina(d)) !== null && _a !== void 0 ? _a : Infinity) <= Number(rob[1]); });
                const o = /^(-?[\d.]*)\.\.(-?[\d.]*)(pt|%)?$/.exec(z);
                if (!o)
                    return false;
                const m = /^\s*([-+]?\d*\.?\d+)(%?)\s*$/.exec(v);
                const n = o[3] === "pt" ? dolzina(v) : m && (m[2] === "%") === (o[3] === "%") ? Number(m[1]) : undefined;
                return n !== undefined && (!o[1] || n >= Number(o[1])) && (!o[2] || n <= Number(o[2]));
            });
        }
        const poImenih = (m) => new Map(Object.entries(m).flatMap(([imena, v]) => imena.split(" ").map((ime) => [ime, v])));
        function svet(vrsta) {
            const elementi = poImenih(tabela[vrsta]);
            const vKontekstu = new Set([...elementi.keys()].filter((k) => k.includes("/")).map((k) => k.slice(k.indexOf("/") + 1)));
            const prevedi = (p) => (p === undefined || p === null ? null : typeof p === "string" ? "*" : poImenih(p));
            const splosna = prevedi(elementi.get("*"));
            const pravila = new Map();
            const najdi = (ime, stars) => {
                const k = vKontekstu.has(ime) && elementi.has(`${stars}/${ime}`) ? `${stars}/${ime}` : ime;
                let p = pravila.get(k);
                if (p === undefined)
                    pravila.set(k, (p = prevedi(elementi.get(k))));
                return p;
            };
            const seznam = (v, p) => v.split(";").every((del) => {
                const i = del.indexOf(":");
                if (i < 0)
                    return !del.trim();
                const o = p.get(del.slice(0, i).trim().toLowerCase());
                return typeof o === "string" && vObsegu(o, del.slice(i + 1).trim());
            });
            const preveri = (o, stars) => {
                const p = najdi(o.ime, stars);
                if (p === null)
                    return true;
                return p !== "*" && atributi(o.notr).some(([ime, v]) => {
                    var _a;
                    if (ime === "xmlns" || ime.startsWith("xmlns:"))
                        return false;
                    const obseg = (_a = p.get(ime)) !== null && _a !== void 0 ? _a : splosna.get(ime);
                    return !(typeof obseg === "string" ? vObsegu(obseg, odkodirajXml(v)) : obseg && seznam(odkodirajXml(v), poImenih(obseg)));
                });
            };
            const kes = new Map();
            const neznan = (o, stars) => {
                const k = vKontekstu.has(o.ime) ? `${stars}/${o.notr}` : o.notr;
                let v = kes.get(k);
                if (v === undefined) {
                    v = preveri(o, stars);
                    if (kes.size < 4000)
                        kes.set(k, v);
                }
                return v;
            };
            const neznanoBesedilo = (s, ime) => {
                const p = najdi(ime, "");
                const obseg = p && p !== "*" ? p.get("#") : undefined;
                return typeof obseg === "string" && !vObsegu(obseg, s.trim());
            };
            const vsebniki = new Set(tabela.enkrat[vrsta].vsebniki.split(" "));
            const kljuci = poImenih(tabela.enkrat[vrsta].kljuci);
            const presojevalec = () => {
                const otroci = [];
                return (o, sklad) => {
                    var _a;
                    const n = sklad.length;
                    const stars = n ? sklad[n - 1] : "";
                    if (!o.prazna)
                        otroci[n + 1] = undefined;
                    const k = o.ime === "style:style" ? "*" : kljuci.get(o.ime);
                    let ponovljen = false;
                    const vsebnik = vsebniki.has(o.ime);
                    if (k !== "*" && (k !== undefined || vsebnik || vsebniki.has(stars))) {
                        const kljuc = k ? [o.ime, ...k.split(" ").map((ime) => atribut(o.notr, ime))].join("|") : o.ime;
                        const [videni, vrednost] = [((_a = otroci[n]) !== null && _a !== void 0 ? _a : (otroci[n] = new Map())), o.prazna ? o.notr.slice(0, -1).trimEnd() : o.notr];
                        const prej = videni.get(kljuc);
                        if (prej === undefined)
                            videni.set(kljuc, vrednost);
                        else
                            ponovljen = vsebnik || k !== undefined || prej !== vrednost;
                    }
                    return neznan(o, stars) || ponovljen;
                };
            };
            return { presojevalec, neznanoBesedilo };
        }
        const polja = { docx: poImenih(Object.fromEntries(Object.entries(tabela.polja.docx).map(([v, imena]) => [imena, v]))), odt: poImenih(Object.fromEntries(Object.entries(tabela.polja.odt).map(([v, imena]) => [imena, v]))) };
        const vrstaPolja = (vrsta, koda) => {
            var _a, _b, _c;
            const ime = vrsta === "odt" ? koda : ((_b = (_a = /^\s*(=|[^\s"\\]+)/.exec(koda)) === null || _a === void 0 ? void 0 : _a[1]) !== null && _b !== void 0 ? _b : "").toUpperCase();
            return (_c = polja[vrsta].get(ime)) !== null && _c !== void 0 ? _c : "neznano";
        };
        const izBesed = (seznam) => {
            const besede = new Set(seznam.split(" "));
            return (s) => { var _a; return s.length <= 60 && /\d/.test(s) && !/[^\p{L}\d\s.,:;/()'\u2019\u2013-]/u.test(s) && ((_a = s.toLowerCase().normalize("NFC").match(/\p{L}+/gu)) !== null && _a !== void 0 ? _a : []).every((b) => besede.has(b)); };
        };
        const jeDatum = izBesed(tabela.polja.besedeDatuma);
        const jeStran = izBesed(tabela.polja.besedeStrani);
        const smeri = new Set(tabela.polja.besedeSmeri.split(" "));
        const strni = (s) => s.replace(/\s+/g, " ").trim();
        const RIMSKE = new Map([["i", 1], ["v", 5], ["x", 10], ["l", 50], ["c", 100], ["d", 500], ["m", 1000]]);
        function vrednostiStevilke(s) {
            const t = s.toLowerCase().replace(/^[\s([\-\u2013]+|[\s)\]\-\u2013.]+$/g, "");
            if (/^\d{1,6}$/.test(t))
                return [Number(t)];
            const izid = [];
            if (/^(?=.)m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(t))
                izid.push([...t].reduce((n, z, i) => { var _a, _b; return n + (((_b = RIMSKE.get((_a = t[i + 1]) !== null && _a !== void 0 ? _a : "")) !== null && _b !== void 0 ? _b : 0) > RIMSKE.get(z) ? -1 : 1) * RIMSKE.get(z); }, 0));
            if (/^([a-z])\1{0,3}$/.test(t))
                izid.push(t.charCodeAt(0) - 96 + 26 * (t.length - 1));
            return izid;
        }
        function enakDatum(s, iso) {
            var _a;
            const [dan, cas] = [/^(\d{4})-(\d\d)-(\d\d)/.exec(iso), /^(?:PT)?(\d\d)[:H](\d\d)/.exec(iso)];
            const ure = [...s.matchAll(/(\d{1,2})[:.](\d\d)(?:[:.]\d\d)?/g)];
            if (cas)
                return ure.length === 1 && Number(ure[0][1]) % 12 === Number(cas[1]) % 12 && ure[0][2] === cas[2];
            const stevila = ((_a = s.replace(/\d{1,2}:\d\d(?::\d\d)?/g, " ").match(/\d+/g)) !== null && _a !== void 0 ? _a : []).map(Number);
            return dan !== null && [-1, 0, 1].some((d) => {
                const t = new Date(Date.UTC(Number(dan[1]), Number(dan[2]) - 1, Number(dan[3]) + d));
                return stevila.every((n) => [t.getUTCFullYear(), t.getUTCFullYear() % 100, t.getUTCMonth() + 1, t.getUTCDate()].includes(n));
            });
        }
        const golo = (s) => s.replace(/^.*[\\/]/, "").replace(/\.\w{2,5}$/, "").replace(/\s*\(\d+\)$/, "").toLowerCase().normalize("NFC");
        function presodiPolje(v, s, p) {
            var _a, _b, _c, _d, _e;
            const cisto = strni(s);
            if (v === "*" || !cisto)
                return "vidno";
            if (v === "brez")
                return "skrito";
            if (v === "stran" || v === "stevec") {
                const n = vrednostiStevilke(cisto);
                if (!n.length)
                    return "skrito";
                if (v === "stevec")
                    return ((_a = p.stevec) === null || _a === void 0 ? void 0 : _a.call(p, n)) ? "vidno" : "dvom";
                if (p.polja)
                    p.polja.stran = Math.max(p.polja.stran, Math.min(...n));
                return "vidno";
            }
            if (v === "samodejni datum")
                return !jeDatum(cisto) ? (p.datum === undefined ? "skrito" : "dvom") : p.datum === undefined ? "datum" : enakDatum(cisto, p.datum) ? "vidno" : "dvom";
            if (v === "datum")
                return jeDatum(cisto) ? "vidno" : "dvom";
            if (v.startsWith("datum "))
                return jeDatum(cisto) && enakDatum(cisto, (_c = (_b = p.lastnost) === null || _b === void 0 ? void 0 : _b.call(p, v.slice(6))) !== null && _c !== void 0 ? _c : "") ? "vidno" : "dvom";
            if (v === "ime datoteke")
                return p.datoteka !== undefined && golo(cisto) === golo(p.datoteka) ? "vidno" : "dvom";
            if (v === "drugje")
                return "drugje";
            if (v === "smer")
                return smeri.has(cisto.toLowerCase().normalize("NFC")) ? "vidno" : "dvom";
            if (v.startsWith("lastnost "))
                return strni((_e = (_d = p.lastnost) === null || _d === void 0 ? void 0 : _d.call(p, v.slice(9))) !== null && _e !== void 0 ? _e : "") === cisto ? "vidno" : "dvom";
            return "dvom";
        }
        function enakoStevilo(s, vrednost) {
            const m = /([-\u2212(])?[^-\u2212(\d]*(\d[\d.,\s'\u2019]*)/.exec(s);
            if (!m)
                return false;
            const t = (m[1] ? "-" : "") + m[2].replace(/[\s'\u2019]/g, "").replace(/[.,]+$/, "");
            const v = s.includes("%") ? vrednost * 100 : vrednost;
            return [[/\./g, ","], [/,/g, "."]].some(([tisocice, vejica]) => {
                var _a, _b;
                const u = t.replace(tisocice, "").replace(vejica, ".");
                return /^-?\d*(?:\.\d+)?$/.test(u) && Math.abs(Number(u) - v) <= 0.5 * 10 ** -((_b = (_a = u.split(".")[1]) === null || _a === void 0 ? void 0 : _a.length) !== null && _b !== void 0 ? _b : 0) + 1e-9 * Math.abs(v);
            });
        }
        const novaSledPolj = () => ({ sklici: [], cilji: new Map(), stran: 0, prelomov: 0 });
        function stevciPolj() {
            const zadnji = new Map();
            return (ime, obseg) => (n) => {
                var _a;
                const [od, doKod] = obseg((_a = zadnji.get(ime)) !== null && _a !== void 0 ? _a : 0);
                const v = n.find((k) => k >= od && k <= doKod);
                zadnji.set(ime, v !== null && v !== void 0 ? v : n[0]);
                return v !== undefined;
            };
        }
        function zbirnikZaznamkov(cilji) {
            let odprti = [];
            return {
                zacni(id, ime, raven = 0) {
                    if (cilji.has(ime) || odprti.length >= 40 || cilji.size > 20000)
                        return void cilji.set(ime, null);
                    cilji.set(ime, null);
                    odprti.push({ id, ime, deli: [], znakov: 0, raven });
                },
                dodaj(s, raven = 0) {
                    for (const z of odprti)
                        if (z.raven === raven && (z.znakov += s.length) <= 2000)
                            z.deli.push(s);
                },
                koncaj(id) {
                    const z = odprti.find((y) => y.id === id);
                    if (!z)
                        return;
                    odprti = odprti.filter((y) => y !== z);
                    if (z.znakov <= 2000)
                        cilji.set(z.ime, strni(z.deli.join("").replace(/ \[(?:opomba: [^\]]*|samodejni datum)\]/g, "")));
                },
            };
        }
        function neujemanje(besedilo, p) {
            var _a;
            if (p.stran > 3 + besedilo.length / 300 + p.prelomov)
                return true;
            const cisto = (s) => ` ${s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
            const poCilju = (d) => { var _a; return (d.cilj === undefined ? null : ((_a = p.cilji.get(d.cilj)) !== null && _a !== void 0 ? _a : null)); };
            if (p.sklici.some((d) => poCilju(d) !== null && poCilju(d).toLowerCase() !== strni(d.besedilo).toLowerCase()))
                return true;
            const steti = new Map();
            for (const d of p.sklici)
                if (poCilju(d) === null)
                    steti.set(cisto(d.besedilo), ((_a = steti.get(cisto(d.besedilo))) !== null && _a !== void 0 ? _a : 0) + 1);
            if (!steti.size)
                return false;
            const vse = cisto(besedilo);
            return [...steti].some(([s, n]) => {
                for (let i = vse.indexOf(s); i >= 0 && n >= 0; i = vse.indexOf(s, i + s.length - 1))
                    n--;
                return n >= 0;
            });
        }
        function povejNovo(glava, vidno) {
            const cisto = (s) => ` ${s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
            const drugje = cisto(vidno);
            return glava.split(/[\n\t|;,\u2022\u00b7]| [\u2013-] /).some((s) => /[\p{L}\p{N}]/u.test(s) && !jeDatum(s) && !jeStran(s) && !drugje.includes(cisto(s)));
        }
        const stalna = new Set(tabela.polja.stalno.split(" "));
        const [polne, votle] = [new Set(`${tabela.oblike.docx} ${tabela.oblike.odt}`.split(" ")), new Set(tabela.oblike.votle.split(" "))];
        const oblika = (ime) => {
            const k = ime.replace(/^ooxml-/, "");
            return polne.has(k) ? "polna" : votle.has(k) || /^mso-spt\d+$/.test(k) ? "votla" : "neznana";
        };
        return { svet, oblika, strni, jePolje: (ime) => polja.odt.has(ime), vrstaPolja, presodiPolje, jeDatum, enakDatum, enakoStevilo, povejNovo, novaSledPolj, stevciPolj, zbirnikZaznamkov, neujemanje, stalno: (ime) => stalna.has(ime), dolzina };
    })(xml, { "navodilo": "Zaprti svet vrednosti (PRAVILA-VIDNOSTI-DOKUMENTOV.md, tocka 17). Kljuc so imena elementov (locena s presledkom; stars/element velja samo pod tem starsem in prevlada), vrednost obsegi atributov. Obseg: * vsaka vrednost je neskodljiva; razresi = presodi bralnik sam (kdor je ne zna, jo steje za neznano); a..b stevilo, a..bpt dolzina v kateri koli enoti, a..b% delez; rob..Npt vsaka dolzina v vrednosti je najvec N pt (0.5pt solid #000000; 0.1cm 0.1cm), imena in barve so neskodljiva; drugo je tocna vrednost; moznosti loci |. # = besedilo elementa. Objekt pri atributu = seznam lastnost:vrednost; (slog VML). Element z vrednostjo * sme imeti katere koli atribute. * med elementi = atributi, dovoljeni povsod. null ali manjkajoce ime = neznano: besedilo se prebere in dobi oznako NEPREVERJENO.", "docx": { "*": { "mc:Ignorable mc:PreserveAttributes mc:PreserveElements w14:paraId w14:textId w16cex:durableId w16cid:durableId w16du:dateUtc w:author w:date w:displacedByCustomXml w:id w:initials w:rsid w:rsidDel w:rsidP w:rsidR w:rsidRDefault w:rsidRPr w:rsidSect w:rsidTr xml:id xml:lang xml:space": "*" }, "a14:brightnessContrast a14:cameraTool a14:colorTemperature a14:compatExt a14:hiddenEffects a14:hiddenFill a14:hiddenLine a14:imgEffect a14:imgLayer a14:imgProps a14:saturation a14:shadowObscured a14:sharpenSoften": { "amount bright colorTemp contrast r:embed sat spid val": "*" }, "a14:useLocalDpi a16:colId a16:creationId a16:decorative a16:rowId adec:decorative": { "id val": "*" }, "a:accent1 a:accent2 a:accent3 a:accent4 a:accent5 a:accent6 a:ahLst a:alphaCeiling a:alphaFloor a:alphaInv a:avLst a:bgClr a:bgFillStyleLst a:bottom a:cNvCxnSpPr a:cNvGraphicFramePr a:cNvGrpSpPr a:close a:clrFrom a:clrRepl a:clrTo a:comp a:contourClr a:cubicBezTo a:custClrLst a:custDash a:custGeom a:cxnLst a:cxnSp a:dk1 a:dk2 a:duotone a:effectLst a:effectStyle a:effectStyleLst a:extLst a:extraClrScheme a:extraClrSchemeLst a:extrusionClr a:fgClr a:fill a:fillStyleLst a:folHlink a:gamma a:gdLst a:graphic a:gray a:grayscl a:grpFill a:grpSp a:gsLst a:highlight a:hlink a:insideH a:insideV a:inv a:invGamma a:left a:lnDef a:lnSpc a:lnStyleLst a:lnTo a:lstStyle a:lt1 a:lt2 a:majorFont a:masterClrMapping a:minorFont a:moveTo a:noAutofit a:noFill a:nvCxnSpPr a:nvGraphicFramePr a:nvGrpSpPr a:nvPicPr a:nvSpPr a:objectDefaults a:pathLst a:pic a:quadBezTo a:right a:round a:scene3d a:solidFill a:sp a:spAutoFit a:spDef a:spcAft a:spcBef a:stretch a:style a:tabLst a:themeElements a:tl2br a:top a:tr2bl a:txDef a:uFill a:uFillTx a:uLnTx a:useSpRect m:acc m:accPr m:argPr m:bar m:barPr m:borderBox m:borderBoxPr m:box m:boxPr m:ctrlPr m:d m:dPr m:deg m:den m:e m:eqArr m:eqArrPr m:f m:fName m:fPr m:func m:funcPr m:groupChr m:groupChrPr m:lim m:limLow m:limLowPr m:limUpp m:limUppPr m:m m:mPr m:mathPr m:mc m:mcPr m:mcs m:mr m:nary m:naryPr m:num m:oMath m:oMathPara m:oMathParaPr m:phant m:phantPr m:r m:rPr m:rad m:radPr m:sPre m:sPrePr m:sSub m:sSubPr m:sSubSup m:sSubSupPr m:sSup m:sSupPr m:sub m:sup m:t o:FieldCodes o:LinkType o:LockedField pic:nvPicPr pic:pic v:formulas v:handles w10:anchorlock w14:bevel w14:checkbox w14:conflictIns w14:contourClr w14:extrusionClr w14:gradFill w14:gsLst w14:noFill w14:round w14:scene3d w14:solidFill w14:stylisticSets w14:textFill w15:repeatingSection w15:repeatingSectionItem w:altChunkPr w:annotationRef w:autoCaptions w:bibliography w:body w:bookmarkEnd w:captions w:cellIns w:checkBox w:citation w:comment w:commentRangeEnd w:commentRangeStart w:commentReference w:compat w:continuationSeparator w:cr w:customXmlDelRangeEnd w:customXmlDelRangeStart w:customXmlInsRangeEnd w:customXmlInsRangeStart w:customXmlMoveFromRangeEnd w:customXmlMoveFromRangeStart w:customXmlMoveToRangeEnd w:customXmlMoveToRangeStart w:customXmlPr w:dayLong w:dayShort w:ddList w:del w:delInstrText w:delText w:docDefaults w:docPartList w:docPartObj w:docParts w:docVars w:drawing w:endnotePr w:endnoteRef w:endnotes w:equation w:ffData w:fieldMapData w:fldData w:fonts w:footnotePr w:footnoteRef w:footnotes w:forceUpgrade w:ftr w:group w:hdr w:hdrShapeDefaults w:headers w:ins w:instrText w:lastRenderedPageBreak w:mailMerge w:monthLong w:monthShort w:moveFrom w:moveFromRangeEnd w:moveTo w:moveToRangeEnd w:noBreakHyphen w:numPr w:numbering w:odso w:p w:pBdr w:pPr w:pPrChange w:pPrDefault w:permEnd w:pgNum w:pict w:picture w:r w:rPr w:rPrChange w:rPrDefault w:richText w:rsids w:rt w:ruby w:rubyBase w:rubyPr w:sdt w:sdtContent w:sdtEndPr w:sdtPr w:sectPr w:sectPrChange w:separator w:settings w:shapeDefaults w:smartTagPr w:softHyphen w:styles w:t w:tabs w:tbl w:tblBorders w:tblCellMar w:tblGrid w:tblGridChange w:tblPr w:tblPrChange w:tblPrEx w:tblPrExChange w:tc w:tcBorders w:tcMar w:tcPr w:tcPrChange w:textInput w:tr w:trPr w:trPrChange w:txbxContent w:yearLong w:yearShort wp:cNvGraphicFramePr wp:wrapNone wpc:bg wpc:whole wpc:wpc wpg:cNvGrpSpPr wpg:grpSp wpg:wgp wps:cNvCnPr wps:style": {}, "a:ahPolar": { "gdRefAng gdRefR maxAng maxR minAng minR": "*" }, "a:ahXY": { "gdRefX gdRefY maxX maxY minX minY": "*" }, "a:alpha a:lumMod a:lumOff a:prstClr a:schemeClr a:shade a:srgbClr": { "val": "razresi" }, "a:alphaBiLevel a:biLevel": { "thresh": "*" }, "a:alphaMod a:alphaOff a:blue a:blueMod a:blueOff a:green a:greenMod a:greenOff a:hue a:hueMod a:hueOff a:prstDash a:red a:redMod a:redOff a:rtl a:sat a:satMod a:satOff a:spcPct a:spcPts": { "val": "*" }, "a:alphaModFix": { "amt": "*" }, "a:alphaRepl": { "a": "*" }, "a:anchor": { "x y z": "*" }, "a:arcTo": { "hR stAng swAng wR": "*" }, "a:bevel a:bevelB a:bevelT": { "prst": "*", "h w": "0..254000" }, "a:blend a:fillOverlay": { "blend": "*" }, "a:blip": { "cstate r:embed r:link": "*" }, "a:blipFill pic:blipFill": { "dpi rotWithShape": "*" }, "a:blur": { "grow": "*", "rad": "0..63500" }, "a:bodyPr": { "anchor anchorCtr bIns compatLnSpc forceAA fromWordArt horzOverflow lIns numCol rIns rot rtlCol spcCol spcFirstLastPara tIns upright vert vertOverflow wrap": "*" }, "a:cNvPicPr pic:cNvPicPr": { "preferRelativeResize": "*" }, "a:cNvPr": { "descr hidden id name title": "*" }, "a:cNvSpPr wps:cNvSpPr": { "txBox": "*" }, "a:camera": { "fov prst": "*", "zoom": "50000..200000" }, "a:camera/a:rot": { "rev": "*", "lat lon": "0" }, "a:chExt": { "cx cy": "razresi" }, "a:chOff a:off": { "x y": "razresi" }, "a:chart": { "bldStep categoryIdx seriesIdx": "*" }, "a:clrChange": { "useA": "*" }, "a:clrScheme a:custClr a:fmtScheme a:fontScheme a:theme": { "name": "*" }, "a:cpLocks a:cxnSpLocks": { "noAdjustHandles noChangeArrowheads noChangeAspect noChangeShapeType noEditPoints noGrp noMove noResize noRot noSelect": "*" }, "a:cs a:ea a:sym": { "charset panose pitchFamily typeface": "*" }, "a:cxn": { "ang": "*" }, "a:defPPr a:lvl1pPr a:lvl2pPr a:lvl3pPr a:lvl4pPr a:lvl5pPr a:lvl6pPr a:lvl7pPr a:lvl8pPr a:lvl9pPr": { "algn defTabSz eaLnBrk fontAlgn hangingPunct indent latinLnBrk lvl marL marR rtl": "*" }, "a:defRPr": { "altLang b baseline bmk cap dirty err i kern kumimoji lang noProof normalizeH smtClean smtId spc strike sz u": "*" }, "a:dgm": { "bldStep id": "*" }, "a:ds": { "d sp": "*" }, "a:effectRef a:lnRef": { "idx": "*" }, "a:end a:st": { "time track": "*" }, "a:endCxn a:stCxn": { "id idx": "*" }, "a:ext": { "uri": "*", "cx cy": "razresi" }, "a:fillRect a:fillToRect a:rect a:srcRect a:tileRect": { "b l r t": "*" }, "a:fillRef a:fontRef": { "idx": "razresi" }, "a:flatTx": { "z": "*" }, "a:font": { "script typeface": "*" }, "a:gd": { "fmla name": "*" }, "a:glow": { "rad": "0..254000" }, "a:gradFill": { "flip rotWithShape": "*" }, "a:graphicData": { "uri": "*" }, "a:graphicFrameLocks": { "noChangeAspect noDrilldown noGrp noMove noResize noSelect": "*" }, "a:grpSpLocks": { "noChangeAspect noGrp noMove noResize noRot noSelect noUngrp": "*" }, "a:grpSpPr a:spPr pic:spPr wpg:grpSpPr wps:spPr": { "bwMode": "*" }, "a:gs": { "pos": "*" }, "a:headEnd a:tailEnd": { "len type w": "*" }, "a:hlinkClick a:hlinkHover a:hlinkMouseOver": { "action endSnd highlightClick history invalidUrl r:id tgtFrame tooltip": "*" }, "a:hsl a:hslClr": { "hue lum sat": "*" }, "a:innerShdw": { "dir": "*", "blurRad": "0..254000", "dist": "0..400000" }, "a:latin": { "charset panose pitchFamily": "*", "typeface": "razresi" }, "a:lightRig": { "dir rig": "*" }, "a:lin": { "ang scaled": "*" }, "a:ln": { "algn cap cmpd": "*", "w": "0..76200" }, "a:lnB a:lnBlToTr a:lnL a:lnR a:lnT a:lnTlToBr a:uLn": { "algn cap cmpd w": "*" }, "a:lum": { "bright contrast val": "*" }, "a:miter": { "lim": "*" }, "a:norm a:up": { "dx dy dz": "*" }, "a:normAutofit": { "lnSpcReduction": "*", "fontScale": "60000..100000" }, "a:outerShdw": { "algn dir kx ky rotWithShape": "*", "sx sy": "-110000..110000", "blurRad": "0..254000", "dist": "0..400000" }, "a:overrideClrMapping": { "accent1 accent2 accent3 accent4 accent5 accent6 bg1 bg2 folHlink hlink tx1 tx2": "*" }, "a:path": { "extrusionOk fill h path stroke w": "*" }, "a:pattFill a:prstTxWarp": { "prst": "*" }, "a:picLocks": { "noAdjustHandles noChangeArrowheads noChangeAspect noChangeShapeType noCrop noEditPoints noGrp noMove noResize noRot noSelect": "*" }, "a:pos a:pt wp:lineTo wp:simplePos wp:start": { "x y": "*" }, "a:prstGeom": { "prst": "razresi" }, "a:prstShdw": { "dir prst": "*", "dist": "0..400000" }, "a:reflection": { "algn dir endA endPos fadeDir kx ky rotWithShape stA stPos": "*", "sx sy": "-110000..110000", "blurRad": "0..254000", "dist": "0..400000" }, "a:rot": { "lat lon rev": "*" }, "a:scrgbClr": { "b g r": "*" }, "a:snd": { "name r:embed": "*" }, "a:softEdge": { "rad": "0..63500" }, "a:sp3d": { "prstMaterial": "*", "extrusionH z": "0..254000", "contourW": "0..76200" }, "a:spLocks": { "noAdjustHandles noChangeArrowheads noChangeAspect noChangeShapeType noEditPoints noGrp noMove noResize noRot noSelect noTextEdit": "*" }, "a:sx a:sy": { "d n": "*" }, "a:sysClr": { "lastClr val": "razresi" }, "a:tab": { "algn pos": "*" }, "a:tile": { "algn flip sx sy tx ty": "*" }, "a:tint": { "amt hue val": "razresi" }, "a:xfrm": { "flipH flipV kx ky rot sx sy tx ty": "*" }, "asvg:svgBlip": { "r:embed r:link": "*" }, "c:chart cx:chart w:altChunk w:attachedTemplate w:dataSource w:headerSource w:printerSettings w:recipientData w:src w:subDoc": { "r:id": "*" }, "dgm:relIds": { "r:cs r:dm r:lo r:qs": "*" }, "m:aln m:alnScr m:argSz m:baseJc m:begChr m:brkBin m:brkBinSub m:cGp m:cGpRule m:cSp m:chr m:count m:defJc m:degHide m:diff m:dispDef m:endChr m:grow m:hideBot m:hideLeft m:hideRight m:hideTop m:intLim m:interSp m:intraSp m:jc m:lMargin m:limLoc m:lit m:mathFont m:maxDist m:mcJc m:naryLim m:noBreak m:nor m:objDist m:opEmu m:plcHide m:pos m:postSp m:preSp m:rMargin m:rSp m:rSpRule m:scr m:sepChr m:show m:shp m:smallFrac m:strikeBLTR m:strikeH m:strikeTLBR m:strikeV m:sty m:subHide m:supHide m:transp m:type m:vertJc m:wrapIndent m:wrapRight m:zeroAsc m:zeroDesc m:zeroWid": { "m:val": "*" }, "m:brk": { "m:alnAt": "*" }, "o:OLEObject": { "DrawAspect ObjectID ProgID ShapeID Type UpdateMode r:id": "*" }, "o:bottom o:left o:right o:top": { "color color2 dashstyle endarrow endarrowlength endarrowwidth endcap ext filltype imagealignshape imageaspect imagesize insetpen joinstyle linestyle miterlimit o:althref o:forcedash o:href o:title on opacity src startarrow startarrowlength startarrowwidth v:ext weight": "*" }, "o:callout": { "accentbar angle distance drop dropauto ext gap length lengthspecified minusx minusy on textborder type v:ext": "*" }, "o:colormenu": { "ext extrusioncolor fillcolor shadowcolor strokecolor v:ext": "*" }, "o:colormru": { "colors ext v:ext": "*" }, "o:entry": { "new old": "*" }, "o:equationxml": { "contentType": "*" }, "o:extrusion": { "autorotationcenter backdepth brightness color colormode diffusity edge ext facet foredepth lightface lightharsh lightharsh2 lightlevel lightlevel2 lightposition lightposition2 lockrotationcenter metal on orientation orientationangle plane render rotationangle rotationcenter shininess skewamt skewangle specularity type v:ext viewpoint viewpointorigin": "*" }, "o:fill": { "ext type v:ext": "*" }, "o:idmap": { "data ext v:ext": "*" }, "o:lock": { "adjusthandles aspectratio cropping ext grouping position rotation selection shapetype text ungrouping v:ext verticies": "*" }, "o:regrouptable o:shapelayout": { "ext v:ext": "*" }, "o:shapedefaults": { "ext spidmax v:ext": "*" }, "o:signatureline": { "addlxml allowcomments ext id issignatureline provid showsigndate signinginstructions signinginstructionsset sigprovurl suggestedsigner suggestedsigner2 suggestedsigneremail v:ext": "*" }, "pic:cNvPr wp:docPr wpg:cNvPr wps:cNvPr": { "descr id name title": "*", "hidden": "razresi" }, "sl:schema sl:schemaLibrary": { "sl:manifestLocation sl:schemaLocation sl:uri": "*" }, "v:arc v:curve v:group v:line v:oval v:polyline v:rect v:roundrect": { "ID adj alt arcsize chromakey class control1 control2 editas endAngle from href id insetpen o:allowincell o:allowoverlap o:borderbottomcolor o:borderleftcolor o:borderrightcolor o:bordertopcolor o:bullet o:button o:bwmode o:bwnormal o:bwpure o:clip o:cliptowrap o:connectortype o:dgmlayout o:dgmlayoutmru o:dgmnodekind o:doubleclicknotify o:forcedash o:gfxdata o:hr o:hralign o:hrnoshade o:hrpct o:hrstd o:insetmode o:master o:ole o:oleicon o:oned o:preferrelative o:regroupid o:relid o:spid o:spt o:tablelimits o:tableproperties o:userdrawn path points print startAngle strokecolor stroked target title to type wrapcoords": "*", "coordorigin coordsize fillcolor filled opacity": "razresi", "strokeweight": "0..6pt", "style": { "antialias flip mso-char-wrap mso-height-relative mso-kinsoku-overflow mso-left-percent mso-position-horizontal mso-position-vertical mso-top-percent mso-width-relative mso-wrap-distance-bottom mso-wrap-distance-left mso-wrap-distance-right mso-wrap-distance-top mso-wrap-edited mso-wrap-style rotation v-text-anchor": "*", "display height left margin-bottom margin-left margin-right margin-top mso-position-horizontal-relative mso-position-vertical-relative position top visibility width z-index": "razresi", "mso-height-percent mso-width-percent": "0|50..2000" } }, "v:background": { "fillcolor filled id o:bwmode o:bwnormal o:bwpure o:targetscreensize": "*" }, "v:f": { "eqn": "*" }, "v:fill": { "alignshape angle aspect color2 colors focus focusposition focussize id method o:althref o:detectmouseclick o:href o:opacity2 o:relid o:title origin position r:id recolor rotate size src": "*", "color on opacity type": "razresi" }, "v:h": { "invx invy map polar position radiusrange switch xrange yrange": "*" }, "v:image": { "ID adj alt arcsize bilevel blacklevel chromakey class control1 control2 cropbottom cropleft cropright croptop editas endAngle from gain gamma grayscale href id insetpen o:allowincell o:allowoverlap o:borderbottomcolor o:borderleftcolor o:borderrightcolor o:bordertopcolor o:bullet o:button o:bwmode o:bwnormal o:bwpure o:clip o:cliptowrap o:connectortype o:dgmlayout o:dgmlayoutmru o:dgmnodekind o:doubleclicknotify o:forcedash o:gfxdata o:hr o:hralign o:hrnoshade o:hrpct o:hrstd o:insetmode o:master o:ole o:oleicon o:oned o:preferrelative o:regroupid o:relid o:spid o:spt o:tablelimits o:tableproperties o:userdrawn path points print src startAngle strokecolor stroked target title to type wrapcoords": "*", "coordorigin coordsize fillcolor filled opacity": "razresi", "strokeweight": "0..6pt", "style": { "antialias flip mso-char-wrap mso-height-relative mso-kinsoku-overflow mso-left-percent mso-position-horizontal mso-position-vertical mso-top-percent mso-width-relative mso-wrap-distance-bottom mso-wrap-distance-left mso-wrap-distance-right mso-wrap-distance-top mso-wrap-edited mso-wrap-style rotation v-text-anchor": "*", "display height left margin-bottom margin-left margin-right margin-top mso-position-horizontal-relative mso-position-vertical-relative position top visibility width z-index": "razresi", "mso-height-percent mso-width-percent": "0|50..2000" } }, "v:imagedata": { "bilevel blacklevel chromakey cropbottom cropleft cropright croptop embosscolor gain gamma grayscale id o:althref o:detectmouseclick o:href o:movie o:oleid o:relid o:title r:href r:id r:pict recolortarget src": "*" }, "v:path": { "arrowok gradientshapeok id insetpenok limo o:connectangles o:connectlocs o:connecttype o:extrusionok shadowok strokeok v": "*", "fillok textboxrect": "razresi", "textpathok": "t|true|1" }, "v:shadow": { "color color2 id matrix obscured offset offset2 on opacity origin type": "*" }, "v:shape": { "ID adj alt arcsize chromakey class control1 control2 editas endAngle from href id insetpen o:allowincell o:allowoverlap o:borderbottomcolor o:borderleftcolor o:borderrightcolor o:bordertopcolor o:bullet o:button o:bwmode o:bwnormal o:bwpure o:clip o:cliptowrap o:connectortype o:dgmlayout o:dgmlayoutmru o:dgmnodekind o:doubleclicknotify o:forcedash o:gfxdata o:hr o:hralign o:hrnoshade o:hrpct o:hrstd o:insetmode o:master o:ole o:oleicon o:oned o:preferrelative o:regroupid o:relid o:spid o:spt o:tablelimits o:tableproperties o:userdrawn points print startAngle strokecolor stroked target title to wrapcoords": "*", "coordorigin coordsize fillcolor filled opacity path type": "razresi", "strokeweight": "0..6pt", "style": { "antialias flip mso-char-wrap mso-height-relative mso-kinsoku-overflow mso-left-percent mso-position-horizontal mso-position-vertical mso-top-percent mso-width-relative mso-wrap-distance-bottom mso-wrap-distance-left mso-wrap-distance-right mso-wrap-distance-top mso-wrap-edited mso-wrap-style rotation v-text-anchor": "*", "display height left margin-bottom margin-left margin-right margin-top mso-position-horizontal-relative mso-position-vertical-relative position top visibility width z-index": "razresi", "mso-height-percent mso-width-percent": "0|50..2000" } }, "v:shapetype": { "ID adj id o:connectortype o:master o:oned o:preferrelative o:spt strokecolor stroked wrapcoords": "*", "coordsize filled path": "razresi", "strokeweight": "0..6pt" }, "v:stroke": { "color color2 dashstyle endarrow endarrowlength endarrowwidth endcap filltype id imagealignshape imageaspect imagesize insetpen joinstyle linestyle miterlimit o:althref o:forcedash o:href o:relid o:title on opacity r:id src startarrow startarrowlength startarrowwidth weight": "*" }, "v:textbox": { "id o:insetmode o:singleclick": "*", "inset": "razresi", "style": { "direction mso-column-count mso-column-margin mso-direction-alt mso-layout-flow-alt mso-next-textbox mso-rotate-with-shape text-align v-text-anchor": "*", "layout-flow mso-fit-shape-to-text": "razresi" } }, "v:textpath": { "fitpath fitshape id trim xscale": "*", "string": "razresi", "on": "t|true|1", "style": { "font-family font-size font-style font-weight mso-text-shadow v-rotate-letters v-same-letter-heights v-text-align v-text-kern v-text-reverse v-text-spacing v-text-spacing-mode": "*" } }, "w10:borderbottom w10:borderleft w10:borderright w10:bordertop": { "shadow type width": "*" }, "w10:wrap": { "anchorx anchory side type": "*" }, "w14:alpha w14:lumMod w14:lumOff w14:schemeClr w14:shade w14:srgbClr w14:tint": { "w14:val": "razresi" }, "w14:bevelB w14:bevelT": { "w14:prst": "*", "w14:h w14:w": "0..254000" }, "w14:camera": { "w14:prst": "*" }, "w14:camera/w14:rot": { "w14:rev": "*", "w14:lat w14:lon": "0" }, "w14:checked w14:cntxtAlts w14:conflictMode w14:defaultImageDpi w14:discardImageEditingData w14:docId w14:hueMod w14:ligatures w14:lum w14:numForm w14:numSpacing w14:prstDash w14:sat w14:satMod w14:satOff": { "w14:val": "*" }, "w14:checkedState w14:uncheckedState": { "w14:font w14:val": "*" }, "w14:fillToRect": { "w14:b w14:l w14:r w14:t": "*" }, "w14:glow": { "w14:rad": "0..254000" }, "w14:gs": { "w14:pos": "*" }, "w14:lightRig": { "w14:dir w14:rig": "*" }, "w14:lin": { "w14:ang w14:scaled": "*" }, "w14:miter": { "w14:lim": "*" }, "w14:path": { "w14:path": "*" }, "w14:props3d": { "w14:prstMaterial": "*", "w14:extrusionH": "0..254000", "w14:contourW": "0..76200" }, "w14:reflection": { "w14:algn w14:dir w14:endA w14:endPos w14:fadeDir w14:kx w14:ky w14:stA w14:stPos": "*", "w14:sx w14:sy": "-110000..110000", "w14:blurRad": "0..254000", "w14:dist": "0..400000" }, "w14:rot": { "w14:lat w14:lon w14:rev": "*" }, "w14:shadow": { "w14:algn w14:dir w14:kx w14:ky": "*", "w14:sx w14:sy": "-110000..110000", "w14:blurRad": "0..254000", "w14:dist": "0..400000" }, "w14:styleSet": { "w14:id w14:val": "*" }, "w14:textOutline": { "w14:algn w14:cap w14:cmpd w14:w": "*" }, "w15:appearance w15:docId": { "w15:val": "*" }, "w15:chartTrackingRefBased w15:doNotAllowInsertDeleteSection w15:footnoteColumns w15:sectionTitle w15:webExtensionCreated w15:webExtensionLinked": { "w15:val w:val": "*" }, "w15:color": { "w15:themeColor w15:themeShade w15:themeTint w15:val w:themeColor w:themeShade w:themeTint w:val": "*" }, "w15:dataBinding": { "w15:prefixMappings w15:storeItemID w15:xpath w16sdtdh:storeItemChecksum w:prefixMappings w:storeItemID w:xpath": "razresi" }, "w16:ext": { "w16:uri": "*" }, "w16se:symEx": { "w16se:char w16se:font": "*" }, "w:abstractNum": { "w:abstractNumId": "razresi", "w15:restartNumberingAfterBreak": "0|false|off" }, "w:abstractNumId w:altName w:basedOn w:checked w:contextualSpacing w:cs w:default w:displayBackgroundShape w:emboss w:evenAndOddHeaders w:gridAfter w:gridBefore w:gridSpan w:hMerge w:highlight w:ilvl w:imprint w:isLgl w:listEntry w:lvlJc w:lvlPicBulletId w:lvlRestart w:noWrap w:numId w:numStyleLink w:outline w:pStyle w:pageBreakBefore w:rStyle w:result w:rtl w:shadow w:specVanish w:startOverride w:styleLink w:sz w:szCs w:tblStyle w:tblStyleColBandSize w:tblStyleRowBandSize w:tcPr/w:textDirection w:titlePg w:type w:vMerge w:vanish w:vertAlign w:w w:webHidden": { "w:val": "razresi" }, "w:active w:activeRecord w:addressFieldName w:adjustLineHeightInTable w:adjustRightInd w:alias w:aliases w:alignBordersAndEdges w:alignTablesRowByRow w:allowSpaceOfSameStyleInTable w:alwaysMergeEmptyNamespace w:alwaysShowPlaceholderText w:applyBreakingRules w:attachedSchema w:autoFormatOverride w:autoHyphenation w:autoRedefine w:autoSpaceDE w:autoSpaceDN w:autoSpaceLikeWord95 w:autofitToFirstFixedWidthCell w:b w:bCs w:balanceSingleByteDoubleByteWidth w:bidi w:bidiVisual w:bookFoldPrinting w:bookFoldPrintingSheets w:bookFoldRevPrinting w:bordersDoNotSurroundFooter w:bordersDoNotSurroundHeader w:cachedColBalance w:calcOnExit w:calendar w:cantSplit w:caps w:characterSpacingControl w:checkErrors w:clickAndTypeStyle w:colDelim w:column w:connectString w:consecutiveHyphenLimit w:convMailMergeEsc w:dataType w:dateFormat w:decimalSymbol w:defaultTableStyle w:destination w:dirty w:displayHangulFixedWidth w:displayHorizontalDrawingGridEvery w:displayVerticalDrawingGridEvery w:divId w:doNotAutoCompressPictures w:doNotAutofitConstrainedTables w:doNotBreakConstrainedForcedTable w:doNotBreakWrappedTables w:doNotDemarcateInvalidXml w:doNotDisplayPageBoundaries w:doNotEmbedSmartTags w:doNotExpandShiftReturn w:doNotHyphenateCaps w:doNotIncludeSubdocsInStats w:doNotLeaveBackslashAlone w:doNotShadeFormData w:doNotSnapToGridInCell w:doNotSuppressBlankLines w:doNotSuppressIndentation w:doNotSuppressParagraphBorders w:doNotTrackFormatting w:doNotTrackMoves w:doNotUseEastAsianBreakRules w:doNotUseHTMLParagraphAutoSpacing w:doNotUseIndentAsNumberingTabStop w:doNotUseMarginsForDrawingGridOrigin w:doNotValidateAgainstSchema w:doNotVertAlignCellWithSp w:doNotVertAlignInTxbx w:doNotWrapTextWithPunct w:docPart w:docPartCategory w:docPartGallery w:docPartUnique w:documentType w:drawingGridHorizontalOrigin w:drawingGridHorizontalSpacing w:drawingGridVerticalOrigin w:drawingGridVerticalSpacing w:dstrike w:dynamicAddress w:effect w:em w:embedSystemFonts w:embedTrueTypeFonts w:enabled w:entryMacro w:exitMacro w:fHdr w:family w:footnoteLayoutLikeWW8 w:forgetLastTabAlignment w:formProt w:format w:formsDesign w:growAutofit w:gutterAtTop w:header w:hidden w:hideGrammaticalErrors w:hideMark w:hideSpellingErrors w:hpsBaseText w:hyphenationZone w:i w:iCs w:id w:ignoreMixedContent w:jc w:keepLines w:keepNext w:kern w:kinsoku w:label w:layoutRawTableWidth w:layoutTableRowsApart w:lid w:lineWrapLikeWord6 w:link w:linkStyles w:linkToQuery w:listSeparator w:lock w:locked w:mailAsAttachment w:mailSubject w:mainDocumentType w:mappedName w:matchSrc w:maxLength w:mirrorIndents w:mirrorMargins w:multiLevelType w:mwSmallCaps w:next w:noColumnBalance w:noExtraLineSpacing w:noLeading w:noProof w:noPunctuationKerning w:noSpaceRaiseLower w:noTabHangInd w:notTrueType w:nsid w:numIdMacAtCleanup w:numRestart w:numStart w:oMath w:outlineLvl w:overflowPunct w:panose1 w:personal w:personalCompose w:personalReply w:pitch w:placeholder w:pos w:printBodyTextBeforeHeader w:printColBlack w:printFormsData w:printFractionalCharacterWidth w:printPostScriptOverText w:printTwoOnOne w:qFormat w:query w:removeDateAndTime w:removePersonalInformation w:rsid w:rsidRoot w:rtlGutter w:rubyAlign w:saveFormsData w:saveInvalidXml w:savePreviewPicture w:saveSubsetFonts w:saveXmlDataOnly w:selectFldWithFirstOrLastChar w:semiHidden w:shapeLayoutLikeWW8 w:showBreaksInFrames w:showEnvelope w:showXMLTags w:showingPlcHdr w:size w:sizeAuto w:smallCaps w:snapToGrid w:spaceForUL w:spacingInWholePoints w:splitPgBreakAndParaMark w:storeMappedDataAs w:strictFirstAndLastChars w:strike w:styleLockQFSet w:styleLockTheme w:stylePaneSortMethod w:subFontBySize w:suff w:summaryLength w:suppressAutoHyphens w:suppressBottomSpacing w:suppressLineNumbers w:suppressOverlap w:suppressSpBfAfterPgBrk w:suppressSpacingAtTopOfPage w:suppressTopSpacing w:suppressTopSpacingWP w:swapBordersFacingPages w:tabIndex w:table w:tag w:tblCaption w:tblDescription w:tblHeader w:tblOverlap w:temporary w:textAlignment w:textDirection w:textboxTightWrap w:tmpl w:topLinePunct w:trackRevisions w:truncateFontHeightsLikeWP6 w:udl w:uiPriority w:ulTrailSpace w:underlineTabInNumList w:unhideWhenUsed w:uniqueTag w:useAltKinsokuLineBreakRules w:useAnsiKerningPairs w:useFELayout w:useNormalStyleForList w:usePrinterMetrics w:useSingleBorderforContiguousCells w:useWord2002TableStyleRules w:useWord97LineBreakRules w:useXSLTWhenSaving w:vAlign w:view w:viewMergedData w:widowControl w:woUserID w:wordWrap w:wpJustification w:wpSpaceWidth w:wrapTrailSpaces": { "w:val": "*" }, "w:activeWritingStyle": { "w:appName w:checkStyle w:dllVersion w:lang w:nlCheck w:vendorID": "*" }, "w:attr w:compatSetting": { "w:name w:uri w:val": "*" }, "w:autoCaption": { "w:caption w:name": "*" }, "w:background": { "w:color w:themeColor w:themeShade w:themeTint": "razresi" }, "w:bar w:between w:end w:insideH w:insideV": { "w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:space": "0..31", "w:sz": "0..96" }, "w:bdo w:dir": { "w:val": "ltr" }, "w:bdr": { "w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:space": "0..10", "w:sz": "0..48" }, "w:bookmarkStart w:moveFromRangeStart w:moveToRangeStart": { "w:colFirst w:colLast w:name": "*" }, "w:bottom": { "r:bottomLeft r:bottomRight r:id w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:space": "0..31", "w:sz": "0..96" }, "w:br": { "w:clear w:type": "razresi" }, "w:caption": { "w:chapNum w:heading w:name w:noLabel w:numFmt w:pos w:sep": "*" }, "w:charset": { "w:characterSet w:val": "*" }, "w:clrSchemeMapping": { "w:accent1 w:accent2 w:accent3 w:accent4 w:accent5 w:accent6 w:bg1 w:bg2 w:followedHyperlink w:hyperlink w:t1 w:t2": "razresi" }, "w:cnfStyle": { "w:evenHBand w:evenVBand w:firstColumn w:firstRow w:firstRowFirstColumn w:firstRowLastColumn w:lastColumn w:lastRow w:lastRowFirstColumn w:lastRowLastColumn w:oddHBand w:oddVBand w:val": "*" }, "w:col": { "w:space w:w": "razresi" }, "w:color": { "w:themeColor w:themeShade w:themeTint w:val": "razresi" }, "w:cols": { "w:equalWidth w:sep": "*", "w:space": "razresi", "w:num": "1..45" }, "w:comboBox w:dropDownList": { "w:lastValue": "*" }, "w:control": { "r:id w:name w:shapeid": "*" }, "w:customXml w:smartTag": { "w:element w:uri": "*" }, "w:dataBinding": { "w16sdtdh:storeItemChecksum": "*", "w:prefixMappings w:storeItemID w:xpath": "razresi" }, "w:date": { "w:fullDate": "*" }, "w:defaultTabStop": { "w:val": "0..2880" }, "w:docGrid": { "w:linePitch w:type": "*", "w:charSpace": "-41000..100000|4294926000..4294967295" }, "w:docVar": { "w:name w:val": "*" }, "w:document": { "w:conformance": "transitional|strict" }, "w:documentProtection": { "w:algIdExt w:algIdExtSource w:algorithmName w:cryptAlgorithmClass w:cryptAlgorithmSid w:cryptAlgorithmType w:cryptProvider w:cryptProviderType w:cryptProviderTypeExt w:cryptProviderTypeExtSource w:cryptSpinCount w:edit w:enforcement w:formatting w:hash w:hashValue w:salt w:saltValue w:spinCount": "*" }, "w:endnote w:footnote": { "w:id w:type": "razresi" }, "w:endnoteReference w:footnoteReference": { "w:customMarkFollows": "*", "w:id": "razresi" }, "w:fldChar": { "w:fldCharType w:fldLock": "razresi", "w:dirty": "0|false|off" }, "w:fldSimple": { "w:fldLock w:instr": "razresi", "w:dirty": "0|false|off" }, "w:font": { "w:name": "*" }, "w:footerReference w:headerReference": { "r:id w:type": "razresi" }, "w:framePr": { "w:anchorLock w:dropCap w:xAlign w:yAlign": "*", "w:h w:hAnchor w:hRule w:vAnchor w:x w:y": "razresi", "w:lines": "0..10", "w:hSpace w:vSpace": "0..2000", "w:w": "300..23811", "w:wrap": "around|auto|none|notBeside" }, "w:gridCol": { "w:w": "razresi" }, "w:helpText w:statusText": { "w:type w:val": "*" }, "w:hps": { "w:val": "8..200" }, "w:hpsRaise": { "w:val": "0..200" }, "w:hyperlink": { "r:id w:anchor w:docLocation w:history w:tgtFrame w:tooltip": "*" }, "w:ind": { "w:end w:firstLine w:hanging w:left w:right w:start": "razresi", "w:endChars w:firstLineChars w:hangingChars w:leftChars w:rightChars w:startChars": "-300..4000" }, "w:lang w:themeFontLang": { "w:bidi w:eastAsia w:val": "*" }, "w:latentStyles": { "w:count w:defLockedState w:defQFormat w:defSemiHidden w:defUIPriority w:defUnhideWhenUsed": "*" }, "w:left w:right": { "r:id w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:space": "0..31", "w:sz": "0..96" }, "w:legacy": { "w:legacy": "*", "w:legacyIndent": "-1000..4000", "w:legacySpace": "0..2000" }, "w:listItem": { "w:displayText w:value": "*" }, "w:lnNumType": { "w:countBy w:distance w:restart w:start": "*" }, "w:lsdException": { "w:locked w:name w:qFormat w:semiHidden w:uiPriority w:unhideWhenUsed": "*" }, "w:lvl": { "w:tentative w:tplc": "*", "w:ilvl": "razresi" }, "w:lvlOverride": { "w:ilvl": "razresi" }, "w:lvlText": { "w:null": "*", "w:val": "razresi" }, "w:name": { "w:decorated w:val": "*" }, "w:noLineBreaksAfter w:noLineBreaksBefore": { "w:lang w:val": "*" }, "w:num": { "w:numId": "razresi" }, "w:numFmt": { "w:format w:val": "razresi" }, "w:numPicBullet": { "w:numPicBulletId": "razresi" }, "w:numberingChange": { "w:original": "*" }, "w:object": { "w:dxaOrig w:dyaOrig": "*" }, "w:objectEmbed": { "r:id w:drawAspect w:fieldCodes w:progId w:shapeId": "*" }, "w:objectLink": { "r:id w:drawAspect w:fieldCodes w:lockedField w:progId w:shapeId w:updateMode": "*" }, "w:paperSrc": { "w:first w:other": "*" }, "w:permStart": { "w:colFirst w:colLast w:ed w:edGrp": "*" }, "w:pgBorders": { "w:display w:offsetFrom w:zOrder": "*" }, "w:pgMar": { "w:bottom w:left w:right w:top": "razresi", "w:gutter": "0..3000", "w:footer w:header": "0..4000" }, "w:pgNumType": { "w:chapSep w:chapStyle w:fmt w:start": "*" }, "w:pgSz": { "w:code w:orient": "*", "w:h w:w": "razresi" }, "w:position": { "w:val": "-40..40" }, "w:proofErr": { "w:type": "*" }, "w:proofState": { "w:grammar w:spelling": "*" }, "w:ptab": { "w:alignment w:leader w:relativeTo": "*" }, "w:rFonts": { "w:ascii w:asciiTheme w:cs w:cstheme w:eastAsia w:eastAsiaTheme w:hAnsi w:hAnsiTheme w:hint": "razresi" }, "w:readModeInkLockDown": { "w:actualPg w:fontSz w:h w:w": "*" }, "w:revisionView": { "w:comments w:formatting w:inkAnnotations w:insDel w:markup": "*" }, "w:saveThroughXslt": { "r:id w:solutionID": "*" }, "w:shd": { "w:color w:fill w:themeColor w:themeFill w:themeFillShade w:themeFillTint w:themeShade w:themeTint w:val": "razresi" }, "w:sig": { "w:csb0 w:csb1 w:usb0 w:usb1 w:usb2 w:usb3": "*" }, "w:smartTagType": { "w:name w:namespaceuri w:url": "*" }, "w:spacing": { "w:afterAutospacing w:beforeAutospacing": "*", "w:after w:before w:line w:lineRule w:val": "razresi", "w:afterLines w:beforeLines": "0..1000" }, "w:start": { "w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "razresi", "w:space": "0..31", "w:sz": "0..96" }, "w:style": { "w:customStyle": "*", "w:default w:styleId w:type w:val": "razresi" }, "w:stylePaneFormatFilter": { "w:allStyles w:alternateStyleNames w:clearFormatting w:customStyles w:directFormattingOnNumbering w:directFormattingOnParagraphs w:directFormattingOnRuns w:directFormattingOnTables w:headingStyles w:latentStyles w:numberingStyles w:stylesInUse w:tableStyles w:top3HeadingStyles w:val w:visibleStyles": "*" }, "w:sym": { "w:char w:font": "razresi" }, "w:tab": { "w:leader w:val": "*", "w:pos": "razresi" }, "w:tblCellMar/w:bottom w:tblCellMar/w:top w:tcMar/w:bottom w:tcMar/w:top": { "w:w": "0..2880", "w:type": "dxa|nil|auto" }, "w:tblCellMar/w:end w:tblCellMar/w:left w:tblCellMar/w:right w:tblCellMar/w:start w:tcMar/w:end w:tcMar/w:left w:tcMar/w:right w:tcMar/w:start": { "w:w": "razresi", "w:type": "dxa|nil|auto" }, "w:tblCellSpacing": { "w:type": "*", "w:w": "0..400" }, "w:tblInd": { "w:w": "razresi", "w:type": "dxa|auto|nil" }, "w:tblLayout w:tblStylePr": { "w:type": "razresi" }, "w:tblLook": { "w:firstColumn w:firstRow w:lastColumn w:lastRow w:noHBand w:noVBand w:val": "razresi" }, "w:tblW w:tcW": { "w:type w:w": "razresi" }, "w:tblpPr": { "w:bottomFromText w:leftFromText w:rightFromText w:topFromText": "*", "w:horzAnchor w:tblpX w:tblpXSpec w:tblpY w:tblpYSpec w:vertAnchor": "razresi" }, "w:text": { "w:multiLine": "*" }, "w:tl2br w:tr2bl": { "w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:sz": "0..24", "w:space": "0..31" }, "w:top": { "r:id r:topLeft r:topRight w:color w:frame w:shadow w:themeColor w:themeShade w:themeTint w:val": "*", "w:space": "0..31", "w:sz": "0..96" }, "w:trHeight": { "w:hRule w:val": "razresi" }, "w:u": { "w:color w:themeColor w:themeShade w:themeTint w:val": "*" }, "w:updateFields": { "w:val": "0|false|off" }, "w:wAfter": { "w:type": "*", "w:w": "0..23811" }, "w:wBefore": { "w:type": "*", "w:w": "0..12000" }, "w:writeProtection": { "w:algIdExt w:algIdExtSource w:algorithmName w:cryptAlgorithmClass w:cryptAlgorithmSid w:cryptAlgorithmType w:cryptProvider w:cryptProviderType w:cryptProviderTypeExt w:cryptProviderTypeExtSource w:cryptSpinCount w:hash w:hashValue w:recommended w:salt w:saltValue w:spinCount": "*" }, "w:zoom": { "w:percent w:val": "*" }, "wp14:pctHeight wp14:pctWidth": { "#": "0..200000" }, "wp14:pctPosHOffset wp14:pctPosVOffset": { "#": "-10000..90000" }, "wp14:sizeRelH wp14:sizeRelV": { "relativeFrom": "*" }, "wp:align": { "#": "*" }, "wp:anchor": { "allowOverlap distB distL distR distT layoutInCell locked wp14:anchorId wp14:editId": "*", "behindDoc hidden relativeHeight": "razresi", "simplePos": "0|false|off" }, "wp:effectExtent": { "b l r t": "-20000..10058400" }, "wp:extent": { "cx cy": "0..20116800" }, "wp:inline": { "distB distL distR distT wp14:anchorId wp14:editId": "*" }, "wp:posOffset": { "#": "razresi" }, "wp:positionH wp:positionV": { "relativeFrom": "razresi" }, "wp:wrapPolygon": { "edited": "*" }, "wp:wrapSquare wp:wrapThrough wp:wrapTight wp:wrapTopAndBottom": { "distB distL distR distT wrapText": "*" }, "wps:bodyPr": { "anchor anchorCtr compatLnSpc forceAA fromWordArt horzOverflow rot rtlCol spcFirstLastPara upright vertOverflow": "*", "bIns lIns numCol rIns spcCol tIns vert wrap": "razresi" }, "wps:linkedTxbx": { "id seq": "*" }, "wps:txbx": { "id": "*" }, "wps:wsp": { "normalEastAsianFlow": "*" }, "a:alphaOutset a:cont a:effect a:effectDag a:relOff w:cellDel w:cellMerge w:contentPart w:eastAsianLayout w:embedBold w:embedBoldItalic w:embedItalic w:embedRegular w:fitText w:movie w:noEndnote w:tcFitText w:trPr/w:del w:trPr/w:hidden": null }, "odt": { "*": { "draw:class-names grddl:transformation officeooo:document-rsid officeooo:paragraph-rsid officeooo:rsid text:class-names text:id xml:id xml:space": "*" }, "dc:creator dc:date draw:applet draw:area-circle draw:area-polygon draw:area-rectangle draw:contour-path draw:contour-polygon draw:control draw:equation draw:fill-image draw:floating-frame draw:glue-point draw:gradient draw:handle draw:hatch draw:image-map draw:layer draw:layer-set draw:marker draw:object draw:object-ole draw:opacity draw:param draw:plugin draw:stroke-dash field:fieldmark field:fieldmark-end field:fieldmark-separator field:fieldmark-start field:param form:button form:checkbox form:column form:combobox form:connection-resource form:date form:file form:fixed-text form:form form:formatted-text form:frame form:generic-control form:grid form:hidden form:image form:image-frame form:item form:list-property form:list-value form:listbox form:number form:option form:password form:properties form:property form:radio form:text form:textarea form:time form:value-range loext:background-complex-color loext:border-complex-color loext:char-complex-color loext:color loext:complex-color loext:content-control loext:fill-complex-color loext:gradient-stop loext:list-item loext:opacity-stop loext:theme loext:theme-colors loext:transformation meta:creator-initials meta:date-string number:am-pm number:boolean number:boolean-style number:boolean-style/style:map number:currency-style number:currency-style/style:map number:currency-symbol number:date-style number:date-style/style:map number:day number:day-of-week number:embedded-text number:era number:fill-character number:fraction number:hours number:minutes number:month number:number number:number-style number:number-style/style:map number:percentage-style number:percentage-style/style:map number:quarter number:scientific-number number:seconds number:text number:text-content number:text-style number:text-style/style:map number:time-style number:time-style/style:map number:week-of-year number:year office:annotation office:annotation-end office:automatic-styles office:body office:change-info office:dde-source office:document-content office:document-styles office:event-listeners office:font-face-decls office:forms office:master-styles office:meta office:script office:scripts office:settings office:styles office:text script:event-listener style:column-sep style:default-page-layout style:footer-style style:footnote-sep style:header-style style:ruby-properties svg:desc svg:font-face-name svg:linearGradient svg:radialGradient svg:stop svg:title table:background table:body table:desc table:even-columns table:even-rows table:first-column table:first-row table:last-column table:last-row table:odd-columns table:odd-rows table:table-template table:title text:alphabetical-index-auto-mark-file text:alphabetical-index-entry-template text:alphabetical-index-mark text:alphabetical-index-mark-end text:alphabetical-index-mark-start text:alphabetical-index-source text:bibliography-configuration text:bibliography-entry-template text:bibliography-source text:bookmark text:bookmark-end text:bookmark-start text:change text:change-end text:change-start text:changed-region text:dde-connection-decl text:dde-connection-decls text:deletion text:format-change text:illustration-index-entry-template text:illustration-index-source text:index-entry-bibliography text:index-entry-chapter text:index-entry-link-end text:index-entry-link-start text:index-entry-page-number text:index-entry-span text:index-entry-tab-stop text:index-entry-text text:index-source-style text:index-source-styles text:index-title-template text:insertion text:label text:line-break text:linenumbering-configuration text:linenumbering-separator text:meta text:meta-field text:note-citation text:notes-configuration text:object-index-entry-template text:object-index-source text:page text:page-sequence text:reference-mark text:reference-mark-end text:reference-mark-start text:sequence-decl text:sequence-decls text:soft-page-break text:sort-key text:tab text:table-index-entry-template text:table-index-source text:table-of-content-entry-template text:table-of-content-source text:toc-mark text:toc-mark-end text:toc-mark-start text:tracked-changes text:user-field-decl text:user-field-decls text:user-index-entry-template text:user-index-mark text:user-index-mark-end text:user-index-mark-start text:user-index-source text:variable-decl text:variable-decls xforms:model": "*", "draw:a": { "office:name office:server-map office:target-frame-name office:title xlink:actuate xlink:href xlink:show xlink:type": "*" }, "draw:caption draw:circle draw:connector draw:custom-shape draw:ellipse draw:line draw:measure draw:path draw:polygon draw:polyline draw:rect draw:regular-polygon": { "draw:caption-id draw:caption-point-x draw:caption-point-y draw:concave draw:copy-of draw:corner-radius draw:corners draw:data draw:end-angle draw:end-glue-point draw:end-shape draw:id draw:kind draw:layer draw:line-skew draw:name draw:nav-order draw:points draw:sharpness draw:start-angle draw:start-glue-point draw:start-shape draw:text-style-name draw:type loext:decorative loext:rel-height-rel loext:rel-width-rel presentation:class presentation:placeholder presentation:style-name presentation:user-transformed svg:cx svg:cy svg:d svg:r svg:rx svg:ry svg:viewBox table:end-cell-address table:end-x table:end-y table:table-background text:anchor-page-number": "*", "draw:display draw:style-name draw:z-index style:rel-height style:rel-width svg:height svg:width svg:x svg:y text:anchor-type": "razresi", "svg:x1 svg:x2 svg:y1 svg:y2": "-60..1700pt" }, "draw:enhanced-geometry": { "draw:concentric-gradient-fill-allowed draw:extrusion-allowed draw:glue-point-leaving-directions draw:glue-point-type draw:glue-points draw:mirror-horizontal draw:mirror-vertical draw:modifiers draw:path-stretchpoint-x draw:path-stretchpoint-y draw:text-path-allowed draw:text-path-mode draw:text-path-same-letter-heights draw:text-path-scale drawooo:enhanced-path drawooo:sub-view-size drawooo:text-path-allowed loext:sub-view-size loext:text-path-same-letter-heights svg:viewBox": "*", "draw:enhanced-path draw:text-areas draw:type": "razresi", "draw:text-rotate-angle": "0|90|180|270|-90|-180|-270", "draw:extrusion draw:text-path": "false" }, "draw:frame": { "draw:caption-id draw:copy-of draw:corner-radius draw:id draw:layer draw:name draw:nav-order draw:text-style-name loext:decorative loext:rel-height-rel loext:rel-width-rel presentation:class presentation:placeholder presentation:style-name presentation:user-transformed table:end-cell-address table:end-x table:end-y table:table-background text:anchor-page-number": "*", "draw:display draw:style-name draw:z-index style:rel-height style:rel-width svg:height svg:width svg:x svg:y text:anchor-type": "razresi" }, "draw:g": { "draw:caption-id draw:copy-of draw:corner-radius draw:id draw:layer draw:name draw:nav-order draw:text-style-name loext:decorative loext:rel-height-rel loext:rel-width-rel presentation:class presentation:placeholder presentation:style-name presentation:user-transformed table:end-cell-address table:end-x table:end-y table:table-background text:anchor-page-number": "*", "draw:display draw:style-name draw:z-index svg:height svg:width svg:x svg:y text:anchor-type": "razresi" }, "draw:image": { "draw:filter-name draw:mime-type draw:opacity loext:mime-type style:filter-name style:position style:repeat xlink:actuate xlink:href xlink:show xlink:type": "*" }, "draw:text-box": { "draw:chain-next-name draw:corner-radius fo:min-width": "*", "fo:min-height": "razresi", "fo:max-width": "20..2000pt", "fo:max-height": "20..2000pt|50..100%" }, "loext:graphic-properties style:drawing-page-properties": { "draw:background-size draw:fill-gradient-name draw:fill-hatch-name draw:fill-hatch-solid draw:fill-image-height draw:fill-image-name draw:fill-image-ref-point draw:fill-image-ref-point-x draw:fill-image-ref-point-y draw:fill-image-width draw:gradient-step-count draw:secondary-fill-color draw:tile-repeat-offset presentation:background-objects-visible presentation:background-visible presentation:display-date-time presentation:display-footer presentation:display-header presentation:display-page-number presentation:transition-speed presentation:transition-type style:background-transparency style:repeat svg:fill-rule": "*", "draw:fill draw:fill-color draw:opacity fo:background-color": "razresi" }, "style:background-image": { "draw:opacity style:filter-name style:position style:repeat xlink:actuate xlink:show xlink:type": "*", "xlink:href": "razresi" }, "style:column": { "fo:end-indent fo:start-indent style:rel-width": "razresi", "fo:space-after fo:space-before": "0..20pt" }, "style:columns": { "fo:column-count fo:column-gap": "razresi" }, "style:default-page-layout/style:page-layout-properties": { "style:layout-grid-standard-mode": "*", "style:writing-mode": "lr-tb|rl-tb|lr|rl|page|inherit" }, "style:default-style": { "style:family": "razresi" }, "style:drop-cap": { "style:length style:style-name": "*", "style:lines": "0..10", "style:distance": "0..36pt" }, "style:font-face": { "style:font-adornments style:font-charset style:font-family-generic style:font-pitch svg:font-size svg:font-stretch svg:font-style svg:font-variant svg:font-weight svg:panose-1 svg:units-per-em": "*", "style:name svg:font-family": "razresi" }, "style:footer style:footer-first style:footer-left style:header style:header-first style:header-left": { "style:display": "razresi" }, "style:graphic-properties": { "draw:auto-grow-height draw:auto-grow-width draw:background-size draw:blue draw:caption-angle draw:caption-angle-type draw:caption-escape draw:caption-escape-direction draw:caption-fit-line-length draw:caption-gap draw:caption-line-length draw:caption-type draw:color draw:color-inversion draw:color-mode draw:contrast draw:end-line-spacing-horizontal draw:end-line-spacing-vertical draw:fill-gradient-name draw:fill-hatch-name draw:fill-hatch-solid draw:fill-image-height draw:fill-image-name draw:fill-image-ref-point draw:fill-image-ref-point-x draw:fill-image-ref-point-y draw:fill-image-width draw:frame-display-border draw:frame-display-scrollbar draw:frame-margin-horizontal draw:frame-margin-vertical draw:gamma draw:gradient-step-count draw:green draw:guide-distance draw:image-opacity draw:luminance draw:marker-end draw:marker-end-center draw:marker-end-width draw:marker-start draw:marker-start-center draw:marker-start-width draw:measure-align draw:measure-vertical-align draw:move-protect draw:red draw:secondary-fill-color draw:shadow draw:shadow-color draw:shadow-opacity draw:size-protect draw:start-line-spacing-horizontal draw:start-line-spacing-vertical draw:stroke draw:stroke-dash draw:stroke-dash-names draw:stroke-linejoin draw:symbol-color draw:textarea-horizontal-align draw:textarea-vertical-align draw:tile-repeat-offset draw:wrap-influence-on-position fo:clip fo:margin fo:margin-bottom fo:margin-left fo:margin-right fo:margin-top fo:max-height fo:max-width fo:min-height fo:min-width fo:wrap-option loext:allow-overlap loext:decorative loext:fill-use-slide-background loext:glow-color loext:glow-transparency loext:rel-height-rel loext:rel-width-rel loext:shadow-blur style:editable style:flow-with-text style:font-independent-line-spacing style:mirror style:number-wrapped-paragraphs style:overflow-behavior style:protect style:repeat style:shrink-to-fit style:wrap-contour style:wrap-contour-mode style:wrap-dynamic-threshold svg:fill-rule svg:stroke-color svg:stroke-linecap svg:stroke-opacity text:anchor-page-number": "*", "draw:fill draw:fill-color draw:fit-to-size draw:opacity fo:background-color fo:padding fo:padding-left fo:padding-right loext:writing-mode style:background-transparency style:horizontal-pos style:horizontal-rel style:run-through style:vertical-pos style:vertical-rel style:wrap style:writing-mode svg:height svg:width svg:x svg:y": "razresi", "draw:shadow-offset-x draw:shadow-offset-y": "-20..20pt", "fo:padding-bottom fo:padding-top": "0..100pt", "loext:glow-radius": "0..20pt", "loext:softedge-radius": "0..5pt", "svg:stroke-width": "0..6pt", "style:rel-height style:rel-width": "20..100%", "text:anchor-type": "as-char|char|page|paragraph", "text:animation": "none", "style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top style:border-line-width style:border-line-width-bottom style:border-line-width-left style:border-line-width-right style:border-line-width-top": "rob..6pt", "style:print-content": "true" }, "style:header-footer-properties": { "draw:background-size draw:fill-gradient-name draw:fill-hatch-name draw:fill-hatch-solid draw:fill-image-height draw:fill-image-name draw:fill-image-ref-point draw:fill-image-ref-point-x draw:fill-image-ref-point-y draw:fill-image-width draw:gradient-step-count draw:secondary-fill-color draw:tile-repeat-offset fo:min-height style:dynamic-spacing style:repeat svg:fill-rule": "*", "draw:fill draw:fill-color draw:opacity fo:background-color fo:padding fo:padding-left fo:padding-right svg:height": "razresi", "fo:margin fo:margin-bottom fo:margin-left fo:margin-right fo:margin-top": "0..400pt", "fo:padding-bottom fo:padding-top": "0..40pt", "style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top style:border-line-width style:border-line-width-bottom style:border-line-width-left style:border-line-width-right style:border-line-width-top": "rob..6pt" }, "style:list-level-label-alignment": { "text:label-followed-by": "*", "fo:margin-left fo:text-indent": "razresi", "text:list-tab-stop-position": "0..480pt" }, "style:list-level-properties": { "fo:font-family fo:height fo:text-align fo:width style:font-charset style:font-family-generic style:font-name style:font-pitch style:vertical-pos style:vertical-rel svg:y text:list-level-position-and-space-mode": "*", "text:min-label-width text:space-before": "razresi", "text:min-label-distance": "0..40pt" }, "style:master-page": { "loext:hidden style:hidden": "*", "draw:style-name style:display-name style:name style:next-style-name style:page-layout-name": "razresi" }, "style:page-layout": { "style:page-usage": "*", "style:name": "razresi" }, "style:page-layout-properties": { "draw:background-size draw:fill-gradient-name draw:fill-hatch-name draw:fill-hatch-solid draw:fill-image-height draw:fill-image-name draw:fill-image-ref-point draw:fill-image-ref-point-x draw:fill-image-ref-point-y draw:fill-image-width draw:gradient-step-count draw:secondary-fill-color draw:tile-repeat-offset loext:layout-grid-snap-to loext:rtl-gutter loext:scale-to-X loext:scale-to-Y style:book-fold style:first-page-number style:layout-grid-base-height style:layout-grid-base-width style:layout-grid-color style:layout-grid-display style:layout-grid-lines style:layout-grid-mode style:layout-grid-print style:layout-grid-ruby-below style:layout-grid-ruby-height style:layout-grid-snap-to style:layout-grid-standard-mode style:num-format style:num-letter-sync style:num-prefix style:num-suffix style:paper-tray-name style:print style:print-orientation style:print-page-order style:register-truth-ref-style-name style:repeat style:rtl-gutter style:scale-to style:scale-to-X style:scale-to-Y style:scale-to-pages style:table-centering svg:fill-rule": "*", "draw:fill draw:fill-color draw:opacity fo:background-color fo:padding fo:padding-left fo:padding-right fo:page-height fo:page-width": "razresi", "style:footnote-max-height": "0..0pt|72..2000pt", "fo:padding-bottom fo:padding-top": "0..100pt", "fo:margin fo:margin-bottom fo:margin-left fo:margin-right fo:margin-top": "0..1700pt", "loext:margin-gutter": "0..85pt", "style:writing-mode": "lr-tb|rl-tb|lr|rl|page|inherit", "style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top style:border-line-width style:border-line-width-bottom style:border-line-width-left style:border-line-width-right style:border-line-width-top": "rob..6pt" }, "style:paragraph-properties": { "fo:hyphenation-keep fo:hyphenation-ladder-count fo:keep-together fo:keep-with-next fo:orphans fo:text-align fo:text-align-last fo:widows loext:hyphenation-keep-line loext:hyphenation-keep-type loext:letter-spacing-maximum loext:letter-spacing-minimum loext:word-spacing loext:word-spacing-maximum loext:word-spacing-minimum style:auto-text-indent style:background-transparency style:font-independent-line-spacing style:join-border style:justify-single-word style:line-break style:page-number style:punctuation-wrap style:register-true style:snap-to-layout-grid style:text-autospace style:vertical-align style:writing-mode-automatic text:line-number text:number-lines": "*", "fo:background-color fo:break-before fo:line-height fo:margin fo:margin-left fo:margin-right fo:padding-left fo:padding-right fo:text-indent loext:contextual-spacing style:contextual-spacing style:line-height-at-least": "razresi", "loext:tab-stop-distance style:tab-stop-distance": "0..144pt", "fo:padding fo:padding-bottom fo:padding-top style:line-spacing": "0..20pt", "fo:margin-bottom fo:margin-top": "0..400pt|0..200%", "fo:break-after": "auto", "style:writing-mode": "lr-tb|rl-tb|lr|rl|page|inherit", "style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top style:border-line-width style:border-line-width-bottom style:border-line-width-left style:border-line-width-right style:border-line-width-top": "rob..6pt" }, "style:section-properties": { "style:background-transparency style:editable style:protect text:dont-balance-text-columns": "*", "fo:background-color fo:margin-left fo:margin-right": "razresi", "style:writing-mode": "lr-tb|rl-tb|lr|rl|page|inherit" }, "style:style": { "loext:hidden loext:linked-style-name style:auto-update style:class style:data-style-name style:display-name style:hidden style:list-level style:next-style-name style:percentage-data-style-name": "*", "style:default-outline-level style:family style:list-style-name style:master-page-name style:name style:parent-style-name": "razresi" }, "style:tab-stop": { "style:char style:leader-color style:leader-style style:leader-text style:leader-text-style style:leader-type style:leader-width": "*", "style:position style:type": "razresi" }, "style:tab-stops table:table-columns table:table-header-columns table:table-header-rows table:table-rows text:index-body text:note-body text:ruby-base": {}, "style:table-cell-properties": { "fo:wrap-option loext:horizontal-justify loext:vertical-justify style:decimal-places style:diagonal-bl-tr style:diagonal-bl-tr-widths style:diagonal-tl-br style:diagonal-tl-br-widths style:glyph-orientation-vertical style:repeat-content style:rotation-align style:rotation-angle style:text-align-source style:vertical-align": "*", "fo:background-color fo:padding fo:padding-left fo:padding-right loext:writing-mode style:writing-mode": "razresi", "fo:padding-bottom fo:padding-top": "0..100pt", "style:shrink-to-fit": "false", "style:direction": "ltr", "style:cell-protect": "none|protected|formula-hidden", "style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top style:border-line-width style:border-line-width-bottom style:border-line-width-left style:border-line-width-right style:border-line-width-top": "rob..6pt", "style:print-content": "true" }, "style:table-column-properties": { "fo:break-after fo:break-before style:use-optimal-column-width": "*", "style:column-width style:rel-column-width": "razresi" }, "style:table-properties": { "fo:break-after fo:break-before fo:keep-with-next style:may-break-between-rows style:page-number table:border-model table:tab-color": "*", "fo:background-color fo:margin fo:margin-left fo:margin-right style:rel-width style:width table:align": "razresi", "fo:margin-bottom fo:margin-top": "-20..400pt", "style:writing-mode": "lr-tb|rl-tb|lr|rl|page|inherit", "style:shadow": "rob..12pt", "table:display": "true" }, "style:table-row-properties": { "fo:break-after fo:break-before fo:keep-together style:min-row-height style:use-optimal-row-height": "*", "fo:background-color style:row-height": "razresi" }, "style:text-properties": { "fo:country fo:font-style fo:font-variant fo:font-weight fo:hyphenate fo:hyphenation-push-char-count fo:hyphenation-remain-char-count fo:language fo:line-height fo:script fo:text-align fo:text-transform loext:char-shading-value loext:color-lum-mod loext:color-lum-off loext:font-width-type loext:hyphenation-compound-remain-char-count loext:hyphenation-keep loext:hyphenation-keep-type loext:hyphenation-no-caps loext:hyphenation-no-last-word loext:hyphenation-word-char-count loext:hyphenation-zone loext:script-type loext:theme-color style:contextual-spacing style:country-asian style:country-complex style:font-charset style:font-charset-asian style:font-charset-complex style:font-family-asian style:font-family-complex style:font-family-generic style:font-family-generic-asian style:font-family-generic-complex style:font-name-asian style:font-name-complex style:font-pitch style:font-pitch-asian style:font-pitch-complex style:font-style-asian style:font-style-complex style:font-style-name style:font-style-name-asian style:font-style-name-complex style:font-weight-asian style:font-weight-complex style:language-asian style:language-complex style:letter-kerning style:rfc-language-tag style:rfc-language-tag-asian style:rfc-language-tag-complex style:script-asian style:script-complex style:script-type style:text-blinking style:text-emphasize style:text-line-through-color style:text-line-through-mode style:text-line-through-style style:text-line-through-text-style style:text-line-through-type style:text-line-through-width style:text-overline-color style:text-overline-mode style:text-overline-style style:text-overline-type style:text-overline-width style:text-rotation-scale style:text-underline-color style:text-underline-mode style:text-underline-style style:text-underline-type style:text-underline-width": "*", "fo:background-color fo:color fo:font-family fo:font-size fo:text-shadow loext:opacity style:font-name style:font-relief style:font-size-asian style:font-size-complex style:text-outline style:text-position style:text-scale style:use-window-font-color text:display": "razresi", "style:text-line-through-text": "", "style:text-rotation-angle": "0", "fo:padding fo:padding-bottom fo:padding-left fo:padding-right fo:padding-top loext:padding loext:padding-bottom loext:padding-left loext:padding-right loext:padding-top": "0..36pt", "style:text-combine": "none", "fo:letter-spacing": "normal|-2..20pt", "loext:shadow style:shadow": "rob..12pt", "fo:border fo:border-bottom fo:border-end fo:border-left fo:border-right fo:border-start fo:border-top loext:border loext:border-bottom loext:border-end loext:border-left loext:border-right loext:border-start loext:border-top": "rob..6pt" }, "table:covered-table-cell table:table-cell": { "office:currency table:content-validation-name table:number-matrix-columns-spanned table:number-matrix-rows-spanned table:number-rows-spanned table:protect table:protected": "*", "office:boolean-value office:date-value office:string-value office:time-value office:value office:value-type table:formula table:number-columns-repeated table:number-columns-spanned table:style-name": "razresi" }, "table:table": { "loext:template-name table:is-sub-table table:name table:print table:print-ranges table:protected table:protection-key table:protection-key-digest-algorithm table:template-name table:use-banding-columns-styles table:use-banding-rows-styles table:use-first-column-styles table:use-first-row-styles table:use-last-column-styles table:use-last-row-styles": "*", "table:style-name": "razresi" }, "table:table-column": { "table:default-cell-style-name table:number-columns-repeated table:style-name": "razresi", "table:visibility": "visible" }, "table:table-column-group table:table-row-group": { "table:display": "true" }, "table:table-row": { "table:default-cell-style-name": "*", "table:number-rows-repeated table:style-name": "razresi", "table:visibility": "visible" }, "text:a": { "office:name office:target-frame office:target-frame-name office:title text:visited-style-name xlink:actuate xlink:href xlink:show xlink:type": "*", "text:style-name": "razresi" }, "text:alphabetical-index text:bibliography text:illustration-index text:index-title text:object-index text:table-index text:table-of-content text:user-index": { "text:name text:protected text:protection-key text:protection-key-digest-algorithm": "*", "text:style-name": "razresi" }, "text:author-initials text:author-name text:bookmark-ref text:chapter text:character-count text:creation-date text:creation-time text:creator text:database-display text:database-name text:database-next text:database-row-number text:database-row-select text:date text:dde-connection text:description text:drop-down text:editing-cycles text:editing-duration text:endnote-ref text:execute-macro text:expression text:file-name text:footnote-ref text:image-count text:initial-creator text:keywords text:measure text:modification-date text:modification-time text:note-ref text:object-count text:page-continuation text:page-count text:page-number text:page-variable-get text:page-variable-set text:paragraph-count text:placeholder text:print-date text:print-time text:printed-by text:reference-ref text:sender-city text:sender-company text:sender-country text:sender-email text:sender-fax text:sender-firstname text:sender-initials text:sender-lastname text:sender-phone-private text:sender-phone-work text:sender-position text:sender-postal-code text:sender-state-or-province text:sender-street text:sender-title text:sequence text:sequence-ref text:sheet-name text:subject text:table-count text:table-formula text:template-name text:text-input text:time text:title text:user-defined text:user-field-get text:user-field-input text:variable-get text:variable-input text:variable-set text:word-count": { "loext:reference-language office:currency script:language style:data-style-name style:num-format style:num-letter-sync style:num-prefix style:num-suffix text:active text:column-name text:connection-name text:database-name text:description text:duration text:help text:kind text:note-class text:outline-level text:page-adjust text:placeholder-type text:row-number text:select-page text:table-name text:table-type xlink:type": "*", "office:boolean-value office:date-value office:string-value office:time-value office:value office:value-type text:date-value text:display text:fixed text:formula text:identifier text:name text:ref-name text:reference-format text:string-value text:time-value": "razresi" }, "text:bibliography-mark": { "loext:reference-language office:currency script:language style:data-style-name style:num-format style:num-letter-sync style:num-prefix style:num-suffix text:active text:address text:annote text:author text:bibliography-type text:booktitle text:chapter text:column-name text:connection-name text:custom1 text:custom2 text:custom3 text:custom4 text:custom5 text:database-name text:description text:duration text:edition text:editor text:help text:howpublished text:institution text:isbn text:issn text:journal text:kind text:month text:note text:note-class text:number text:organizations text:outline-level text:page-adjust text:pages text:placeholder-type text:publisher text:report-type text:row-number text:school text:select-page text:series text:table-name text:table-type text:title text:url text:volume text:year xlink:type": "*", "office:boolean-value office:date-value office:string-value office:time-value office:value office:value-type text:date-value text:display text:fixed text:formula text:identifier text:name text:ref-name text:reference-format text:string-value text:time-value": "razresi" }, "text:conditional-text text:hidden-text": { "text:current-value text:is-hidden": "*", "text:condition text:string-value text:string-value-if-false text:string-value-if-true": "razresi" }, "text:h text:p": { "loext:marker-style-name": "*", "text:is-list-header text:outline-level text:restart-numbering text:start-value text:style-name": "razresi" }, "text:hidden-paragraph": { "text:is-hidden": "*", "text:condition": "razresi" }, "text:list": { "text:continue-list text:continue-numbering text:style-name": "razresi" }, "text:list-header text:list-item": { "text:start-value": "razresi" }, "text:list-level-style-bullet text:list-level-style-image": { "draw:opacity loext:num-list-format style:filter-name style:num-format style:num-letter-sync style:num-prefix style:num-suffix style:position style:repeat text:bullet-char text:bullet-relative-size text:display-levels text:start-value xlink:actuate xlink:href xlink:show xlink:type": "*", "text:level text:style-name": "razresi" }, "text:list-level-style-number text:outline-level-style": { "loext:num-list-format style:num-format style:num-letter-sync style:num-prefix style:num-suffix text:display-levels text:level text:start-value text:style-name": "razresi" }, "text:list-style": { "loext:hidden style:display-name style:hidden": "*", "style:name": "razresi", "text:consecutive-numbering": "false" }, "text:note": { "text:id text:note-class": "*" }, "text:numbered-paragraph": { "text:continue-numbering": "*", "text:level text:list-id text:start-value text:style-name": "razresi" }, "text:outline-style": { "style:name": "razresi" }, "text:ruby": { "text:style-name": "*" }, "text:ruby-text": { "text:style-name": "razresi" }, "text:s": { "text:c": "razresi" }, "text:script": { "script:language xlink:href xlink:type": "*" }, "text:section": { "text:is-hidden text:name text:protected text:protection-key text:protection-key-digest-algorithm": "*", "text:condition text:display text:style-name": "razresi" }, "text:section-source": { "text:filter-name text:section-name": "*" }, "text:span": { "loext:marker-style-name": "*", "text:style-name": "razresi" }, "style:map svg:definition-src svg:font-face-src svg:font-face-uri": null }, "polja": { "navodilo": "Kako se presodi shranjeni izid polja. stran = stevilka strani, opombe ali odseka (stevke, rimska, crka; drugo je skrito), v telesu najvec 3 + znakov/300 + prelomov strani, slik in opomb, sicer NEPREVERJENO; stevec = zaporedna stevilka istega stevca; samodejni datum = datum z oznako [samodejni datum], drugo je skrito; datum = oblika datuma, datum X = datum lastnosti X; lastnost X = lastnost dokumenta; drugje = besedilo cilja (zaznamka) ali vsaj drugje v dokumentu; smer = beseda iz besedeSmeri (DOCX: REF s stikalom \\p, ODT: text:reference-format=direction); vrednost = deklaracija ali atribut polja; ime datoteke = ime tega dokumenta; koda = vidno besedilo je v kodi; brez = polje nicesar ne pokaze; neznano = NEPREVERJENO; * = program pokaze shranjeni izid. stalno: s text:fixed=true velja shranjeni izid. ODT: text:reference-format=page in note-ref sta stran, text:sequence in text:expression brez text:formula in text:variable-set brez vrednosti pokazejo shranjeni izid. Neujemanje je NEPREVERJENO. Neznano polje = neznano.", "docx": { "stran": "PAGE NUMPAGES SECTIONPAGES SECTION PAGEREF NOTEREF", "stevec": "SEQ", "samodejni datum": "DATE TIME", "datum": "CREATEDATE", "datum modified": "SAVEDATE", "datum lastPrinted": "PRINTDATE", "lastnost title": "TITLE", "lastnost subject": "SUBJECT", "lastnost keywords": "KEYWORDS", "lastnost description": "COMMENTS", "drugje": "REF STYLEREF", "ime datoteke": "FILENAME", "koda": "MACROBUTTON GOTOBUTTON", "brez": "SET ASK XE TC TA RD PRIVATE NEXT NEXTIF SKIPIF ADVANCE PRINT", "*": "= AUTHOR LASTSAVEDBY MERGEFIELD MERGEREC MERGESEQ DOCPROPERTY DOCVARIABLE INFO QUOTE USERNAME USERINITIALS USERADDRESS HYPERLINK FORMTEXT FORMCHECKBOX FORMDROPDOWN TOC TOA INDEX ADDRESSBLOCK GREETINGLINE AUTOTEXT AUTOTEXTLIST AUTONUM AUTONUMLGL AUTONUMOUT LISTNUM BARCODE DISPLAYBARCODE MERGEBARCODE BIBLIOGRAPHY CITATION DATABASE DDE DDEAUTO EQ FILLIN GLOSSARY INCLUDE INCLUDEPICTURE INCLUDETEXT LINK EMBED SHAPE SYMBOL CONTROL HTMLCONTROL ADDIN" }, "odt": { "stran": "text:page-number text:page-count", "stevec": "text:sequence", "samodejni datum": "text:date text:time", "datum creation-date": "text:creation-date text:creation-time", "datum date": "text:modification-date text:modification-time", "datum print-date": "text:print-date text:print-time", "lastnost title": "text:title", "lastnost subject": "text:subject", "lastnost keyword": "text:keywords", "lastnost description": "text:description", "lastnost initial-creator": "text:initial-creator", "lastnost creator": "text:creator", "drugje": "text:bookmark-ref text:reference-ref text:note-ref text:sequence-ref text:footnote-ref text:endnote-ref text:chapter", "vrednost": "text:user-field-get text:user-field-input text:variable-get text:variable-set text:expression text:drop-down text:bibliography-mark text:user-defined text:conditional-text text:hidden-text", "brez": "text:script", "ime datoteke": "text:file-name", "neznano": "text:page-continuation text:author-name text:author-initials text:template-name text:sheet-name text:printed-by text:editing-cycles text:editing-duration text:paragraph-count text:word-count text:character-count text:table-count text:image-count text:object-count text:database-name text:database-row-number text:dde-connection text:measure text:sender-firstname text:sender-lastname text:sender-initials text:sender-title text:sender-position text:sender-email text:sender-phone-private text:sender-fax text:sender-company text:sender-phone-work text:sender-street text:sender-city text:sender-postal-code text:sender-country text:sender-state-or-province", "*": "text:placeholder text:page-variable-get text:page-variable-set text:text-input text:variable-input text:database-display text:database-next text:database-row-select text:execute-macro text:meta-field text:meta text:table-formula" }, "besedeDatuma": "a abr abril ago agosto am août apr ápr april apríl apríla aprile április at aug august augusta augustus augusztus avg avgust avr avril bře březen března cs csütörtök cze czerwca czerwiec czw czwartek červen července červenec června čet četrtek četvrtak čt čtvrtek čvc čvn de dec déc decembar december decembra décembre del den der dez dezember dezembro di dic dicembre diciembre dienstag dim dimanche dinsdag dne do dom domenica domingo donderdag donnerstag dub duben dubna el ene enero et feb febbraio febr febrero februar február februára februari february feira fev fevereiro févr février fr freitag fri friday g gen gennaio gio giovedì giu giugno god gru grudnia grudzień h hétfő il jan janeiro januar január januára januari january janv janvier jeu jeudi jue jueves juil juillet juin jul júl júla julho juli julij julio július july jun jún júna june junho juni junij junio június k kedd kol kolovoz kolovoza kvě květen května kwi kwiecień kwietnia le led leden ledna lip lipanj lipca lipiec lipnja lis listopad listopada listopadu lug luglio lun lundi lunedì lunes lut lutego luty ma maandag maart mag maggio mai maio maj máj maja mája május mar mär márc marca march március março mardi marec mars mart martedì martes märz marzec marzo may mayo mei mer mercoledì mercredi mi mié miércoles mittwoch mo mon monday montag mrt nd ne ned nedeľa neděle nedelja nedjelja niedz niedziela nov novembar november novembra novembre novembro noviembre ob oct october octobre octubre of okt oktobar oktober október októbra ott ottobre out outubro ožu ožujak ožujka p pá pátek paź październik października péntek pet petak petek pi piątek piatok pm po pon pondělí pondelok ponedeljak ponedeljek ponedjeljak poniedziałek pro prosinac prosinca prosince prosinec pt qua quarta qui quinta rd říj říjen října ruj rujan rujna sa sab sáb sábado sabato sam samedi samstag sat saturday seg segunda sep sept septembar september septembra septembre septiembre set setembro settembre sex sexta sie sierpień sierpnia sij siječanj siječnja so sob sobota sonntag śr sre sreda sri srijeda środa srp srpanj srpen srpna srpnja st streda středa stu studeni studenoga sty styczeń stycznia sub subota sun sunday svi svibanj svibnja sze szept szeptember szerda szo szombat št štvrtok ter terça th the thu thursday tor torek tra travanj travnja tue tuesday uhr um úno únor února ure ut út úterý uto utorak utorok v vasárnap velj veljača veljače ven vendredi venerdì vie viernes vr vrijdag wed wednesday wo woensdag wrz wrzesień września wt wtorek za zář září zaterdag zo zondag", "stalno": "text:author-name text:author-initials text:initial-creator text:creator text:title text:subject text:description text:keywords text:creation-date text:creation-time text:modification-date text:modification-time text:print-date text:print-time text:printed-by text:editing-cycles text:editing-duration text:file-name text:user-defined text:sender-firstname text:sender-lastname text:sender-initials text:sender-title text:sender-position text:sender-email text:sender-phone-private text:sender-fax text:sender-company text:sender-phone-work text:sender-street text:sender-city text:sender-postal-code text:sender-country text:sender-state-or-province", "besedeSmeri": "nad pod zgoraj spodaj iznad ispod gore dolje above below oben unten über unter ci-dessus ci-dessous sopra sotto arriba abajo acima abaixo boven onder výše níže vyššie nižšie powyżej poniżej fent lent felette alatta", "besedeStrani": "stran strana strani str page pages p seite seiten s side sida pagina página pág pag oldal strona sivu od of von di de sur van z iz" }, "enkrat": { "navodilo": "Vsebnik lastnosti ima vsakega otroka in vsak njegov stars vsak vsebnik najvec enkrat; druga ponovitev je neznana, ker programi ne vzamejo iste (w:vanish in nato w:vanish w:val=0). kljuci: element se sme ponoviti z drugo vrednostjo teh atributov (»*« = poljubno), v katerem koli starsu; prazno = nikoli.", "docx": { "vsebniki": "w:rPr w:pPr w:numPr w:tblPr w:tblPrEx w:trPr w:tcPr w:sdtPr w:sectPr w:settings w:rPrDefault w:pPrDefault w:docDefaults w:lvlOverride wp:positionH wp:positionV wps:spPr wps:style wps:bodyPr wpg:grpSpPr pic:spPr a:xfrm a:clrScheme a:fontScheme", "kljuci": { "w:style": "w:styleId", "w:abstractNum": "w:abstractNumId", "w:num": "w:numId", "w:lvl w:lvlOverride": "w:ilvl", "w:tblStylePr w:headerReference w:footerReference": "w:type", "w:footnote w:endnote": "w:id", "w:body w:tblGrid w:sdtContent w:txbxContent wps:txbx v:textbox v:fill wp:anchor wp:inline wp:extent": "", "w:activeWritingStyle w:attachedSchema w:smartTagType w:noLineBreaksAfter w:noLineBreaksBefore": "*" } }, "odt": { "vsebniki": "style:text-properties style:paragraph-properties style:graphic-properties loext:graphic-properties style:section-properties style:table-properties style:table-column-properties style:table-row-properties style:table-cell-properties style:drawing-page-properties style:page-layout-properties style:header-footer-properties style:list-level-properties style:header-style style:footer-style", "kljuci": { "style:style": "style:family style:name", "style:default-style": "style:family", "text:list-style style:page-layout style:master-page": "style:name", "style:font-face": "*", "text:list-level-style-number text:list-level-style-bullet text:list-level-style-image text:outline-level-style": "text:level", "text:user-field-decl text:variable-decl text:sequence-decl": "text:name", "office:styles office:automatic-styles office:master-styles office:body office:text style:header style:header-left style:header-first style:footer style:footer-left style:footer-first text:note-body": "" } } }, "oblike": { "navodilo": "docx (a:prstGeom prst) in odt (draw:type, tudi »ooxml-« + ime iz docx): polnilo zanesljivo pokrije obmocje besedila. votle (tudi mso-spt + stevilka, v ODT brez draw:type), a:custGeom, v:shape s potjo, ki ni pravokotnik, in draw:enhanced-path z ukazom F (brez polnila): besedilo presodi dvakrat, na polnilu lika in na podlagi pod likom; ce se izida ne ujemata, je NEPREVERJENO. Neznana oblika: besedilo v njej je NEPREVERJENO.", "docx": "triangle rtTriangle rect diamond parallelogram trapezoid pentagon hexagon heptagon octagon decagon dodecagon star6 star7 star8 star10 star12 star16 star24 star32 roundRect round1Rect round2SameRect round2DiagRect snipRoundRect snip1Rect snip2SameRect snip2DiagRect plaque ellipse teardrop homePlate rightArrow leftArrow upArrow downArrow stripedRightArrow notchedRightArrow leftRightArrow upDownArrow leftArrowCallout rightArrowCallout upArrowCallout downArrowCallout leftRightArrowCallout upDownArrowCallout quadArrowCallout cube can heart smileyFace irregularSeal1 irregularSeal2 foldedCorner bevel callout1 callout2 callout3 accentCallout1 accentCallout2 accentCallout3 borderCallout1 borderCallout2 borderCallout3 accentBorderCallout1 accentBorderCallout2 accentBorderCallout3 wedgeRectCallout wedgeRoundRectCallout wedgeEllipseCallout cloudCallout cloud ribbon ribbon2 ellipseRibbon ellipseRibbon2 verticalScroll horizontalScroll wave doubleWave plus flowChartProcess flowChartDecision flowChartInputOutput flowChartPredefinedProcess flowChartInternalStorage flowChartDocument flowChartMultidocument flowChartTerminator flowChartPreparation flowChartManualInput flowChartManualOperation flowChartConnector flowChartPunchedCard flowChartPunchedTape flowChartSummingJunction flowChartOr flowChartCollate flowChartSort flowChartExtract flowChartMerge flowChartOfflineStorage flowChartOnlineStorage flowChartMagneticTape flowChartMagneticDisk flowChartMagneticDrum flowChartDisplay flowChartDelay flowChartAlternateProcess flowChartOffpageConnector actionButtonBlank actionButtonHome actionButtonHelp actionButtonInformation actionButtonForwardNext actionButtonBackPrevious actionButtonEnd actionButtonBeginning actionButtonReturn actionButtonDocument actionButtonSound actionButtonMovie", "odt": "rectangle round-rectangle quadrat round-quadrat circle ellipse isosceles-triangle right-triangle diamond parallelogram trapezoid pentagon hexagon octagon cross cube can paper cloud star8 star24 heart smiley right-arrow left-arrow up-arrow down-arrow left-right-arrow up-down-arrow pentagon-right notched-right-arrow striped-right-arrow vertical-scroll horizontal-scroll wave double-wave quad-bevel rectangular-callout round-rectangular-callout round-callout cloud-callout line-callout-1 line-callout-2 line-callout-3 left-arrow-callout right-arrow-callout up-arrow-callout down-arrow-callout left-right-arrow-callout up-down-arrow-callout flowchart-process flowchart-alternate-process flowchart-decision flowchart-data flowchart-predefined-process flowchart-internal-storage flowchart-document flowchart-multidocument flowchart-terminator flowchart-preparation flowchart-manual-input flowchart-manual-operation flowchart-connector flowchart-off-page-connector flowchart-card flowchart-punched-tape flowchart-summing-junction flowchart-or flowchart-extract flowchart-merge flowchart-stored-data flowchart-delay flowchart-sequential-access flowchart-magnetic-disk flowchart-direct-access-storage flowchart-display mso-spt202", "votle": "line lineInv nonIsoscelesTrapezoid star4 star5 chevron pieWedge pie blockArc donut noSmoking bentUpArrow leftUpArrow leftRightUpArrow quadArrow bentArrow uturnArrow circularArrow leftCircularArrow leftRightCircularArrow curvedRightArrow curvedLeftArrow curvedUpArrow curvedDownArrow swooshArrow lightningBolt sun moon frame halfFrame corner diagStripe chord arc leftBracket rightBracket leftBrace rightBrace bracketPair bracePair straightConnector1 bentConnector2 bentConnector3 bentConnector4 bentConnector5 curvedConnector2 curvedConnector3 curvedConnector4 curvedConnector5 leftRightRibbon gear6 gear9 funnel mathPlus mathMinus mathMultiply mathDivide mathEqual mathNotEqual cornerTabs squareTabs plaqueTabs chartX chartStar chartPlus non-primitive circle-pie ring block-arc circular-arrow forbidden left-bracket right-bracket bracket-pair left-brace right-brace brace-pair lightning flower puzzle octagon-bevel diamond-bevel quad-arrow up-right-arrow up-right-down-arrow corner-right-arrow split-arrow split-round-arrow s-sharped-arrow quad-arrow-callout bang concave-star6 signet doorplate sinusoid flowchart-collate flowchart-sort" } });
    const post = (function jedroPostavitve() {
        const A4 = { sirina: 595, visina: 842, levo: 72, desno: 72, zgoraj: 72, spodaj: 72 };
        const noveMeje = () => [0, Infinity];
        function zahtevaj(m, x, od) {
            if (Math.abs(od) < 1e-9)
                x < 0 && (m[0] = Infinity);
            else if (od > 0)
                m[0] = Math.max(m[0], -x / od);
            else
                m[1] = Math.min(m[1], -x / od);
        }
        const zunajMej = (m, sirina) => sirina < m[0] - 0.01 || sirina > m[1] + 0.01;
        const cezRob = (rob, sirina, levo, desno) => zunajMej(rob.meje, sirina) || rob.vrstice.some((v) => v.od !== undefined && (v.x0 + v.od * sirina < -levo || v.x0 + v.od * sirina > sirina + desno));
        const novRob = () => ({ levo: 0, zacetek: 0, tab: 0, konec: 0, desno: 0, liki: [], vrstice: [], prelomov: 0, odPreloma: 0, meje: noveMeje(), visoko: 0 });
        const SIRINE = Array.from({ length: 128 }, (_, k) => (/[iljtfrI.,:;'|!()[\] ]/.test(String.fromCharCode(k)) ? 0.26 : /[mwMW@%]/.test(String.fromCharCode(k)) ? 0.72 : /[A-Z]/.test(String.fromCharCode(k)) ? 0.58 : 0.46));
        function sirinaBesedila(s) {
            var _a;
            let v = 0;
            for (let i = 0; i < s.length; i++)
                v += (_a = SIRINE[s.charCodeAt(i)]) !== null && _a !== void 0 ? _a : 0.46;
            return v;
        }
        const STALNA = /courier|mono|consol|typewriter/;
        const PISAVE = [
            [STALNA, 1.3, 1.15],
            [/verdana|dejavu sans|lucida/, 1.28, 1.2],
            [/narrow|condensed/, 0.92, 1.15],
            [/arial|helvetica|sans|segoe|tahoma|roboto|trebuchet|franklin|gothic|aptos|lato/, 1.12, 1.17],
            [/calibri|carlito/, 1.02, 1.22],
        ];
        function dodajBesedilo(m, s, { pt = 10, sirina = 100, razmik = 0, pisava = "" }) {
            var _a, _b, _c, _d;
            const [, siroka, visoka] = (_a = PISAVE.find(([p]) => p.test(pisava))) !== null && _a !== void 0 ? _a : ["", 1, 1.15];
            for (const d of s.split(/([\t\n])/)) {
                if (d === "\t" || d === "\n") {
                    ((_b = m.tabi) !== null && _b !== void 0 ? _b : (m.tabi = [])).push(d === "\t" ? m.sirina - ((_c = m.odTaba) !== null && _c !== void 0 ? _c : 0) : -1);
                    m.odTaba = m.sirina;
                }
                else if (d.trim()) {
                    m.sirina += ((STALNA.test(pisava) ? 0.6 * d.length : sirinaBesedila(d) * siroka) * pt * sirina) / 100 + d.length * razmik;
                    m.pt = Math.max(m.pt, pt);
                    m.vrstica = Math.max((_d = m.vrstica) !== null && _d !== void 0 ? _d : 0, pt * visoka);
                }
            }
        }
        const vrstic = (sirina, siroko, pt) => {
            if (sirina <= siroko)
                return 1;
            const znak = 0.5 * pt;
            return Math.ceil(sirina / Math.max(znak, siroko > 8 * pt ? siroko - 1.3 * pt : 0.85 * Math.floor(siroko / znak) * znak));
        };
        function dodajOdstavek(p, m, q, vrstica, prazna = 10) {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            const pt = m.pt || prazna;
            const siroko = Math.max(0.5 * pt, ((_a = p.sirina) !== null && _a !== void 0 ? _a : 480) - Math.max(0, (_b = q.levo) !== null && _b !== void 0 ? _b : 0) - Math.max(0, (_c = q.desno) !== null && _c !== void 0 ? _c : 0));
            const enojna = vrstica || Math.max((m.vrstica || 1.15 * pt) * ((_d = q.delez) !== null && _d !== void 0 ? _d : 1), (_e = q.najmanj) !== null && _e !== void 0 ? _e : 0);
            const [pred, po] = q.strnjen ? [0, 0] : [(_f = q.pred) !== null && _f !== void 0 ? _f : 0, (_g = q.po) !== null && _g !== void 0 ? _g : 0];
            const vrh = p.y + Math.max(0, pred - ((_h = p.po) !== null && _h !== void 0 ? _h : 0));
            const dno = vrh + (vrstic(m.sirina, siroko, pt) + m.prelomov) * enojna + (vrstica ? 0 : Math.max(0, ((_j = m.visoko) !== null && _j !== void 0 ? _j : 0) - enojna));
            (p.y = dno + po), (p.po = po);
            if (m.pt)
                (p.vsebina = dno), (p.vrstica = enojna);
            (_k = p.koraki) === null || _k === void 0 ? void 0 : _k.push((drugi) => dodajOdstavek(drugi, m, q, vrstica, prazna));
            return [vrh, dno];
        }
        function dodajVisino(p, visina) {
            var _a;
            (p.y += visina), (p.po = 0);
            (_a = p.koraki) === null || _a === void 0 ? void 0 : _a.push((drugi) => dodajVisino(drugi, visina));
        }
        const naSirino = (p, sirina) => {
            var _a;
            const drugi = { y: 0, sirina };
            for (const korak of (_a = p.koraki) !== null && _a !== void 0 ? _a : [])
                korak(drugi);
            return drugi;
        };
        function zacetki(q) {
            var _a, _b;
            const levo = (_a = q.levo) !== null && _a !== void 0 ? _a : 0;
            const prva = levo + ((_b = q.prva) !== null && _b !== void 0 ? _b : 0);
            return [Math.min(levo, prva), Math.max(levo, prva)];
        }
        function tabulatorji(q, m, prostor = 480) {
            var _a, _b, _c, _d, _e;
            const lege = Object.entries((_a = q.tabi) !== null && _a !== void 0 ? _a : {}).flatMap(([t, vrsta]) => (vrsta ? [[Number(t), vrsta]] : [])).sort((a, b) => a[0] - b[0]);
            const izid = [0, 0];
            if (!lege.length)
                return izid;
            const [levo, polje] = [(_b = q.levo) !== null && _b !== void 0 ? _b : 0, Math.max(36, prostor - ((_c = q.levo) !== null && _c !== void 0 ? _c : 0))];
            const tabi = [...(m.stevilka ? [12] : []), ...((_d = m.tabi) !== null && _d !== void 0 ? _d : [])];
            for (const merilo of [0.8, 1, 1.25]) {
                let [x, delez] = [levo + ((_e = q.prva) !== null && _e !== void 0 ? _e : 0), 1];
                tabi.forEach((w, i) => {
                    if (w < 0)
                        return void ([x, delez] = [levo, 1]);
                    x += w * merilo * delez;
                    if (x > levo + polje)
                        x = levo + ((x - levo) % polje);
                    const lega = lege.find(([t]) => t > x + 1);
                    delez = 1;
                    if (x < levo - 1 && (!lega || lega[0] > levo))
                        x = levo;
                    else if (!lega)
                        x += 36;
                    else {
                        x = lega[0];
                        if (lega[1] === 1 || (m.stevilka && !i))
                            izid[0] = Math.max(izid[0], x);
                        else
                            (izid[1] = Math.max(izid[1], x)), (delez = 0);
                    }
                });
            }
            return izid;
        }
        const cezRobProstora = (p, q, m) => {
            var _a, _b;
            const [[levo, desno], [tab, konec]] = [zacetki(q), tabulatorji(q, m, p.sirina)];
            return levo < -12 || ((_a = q.desno) !== null && _a !== void 0 ? _a : 0) < -12 || (p.sirina !== undefined && desno > Math.max(p.sirina - 3, 12)) || Math.max(tab, konec - 9) > Math.max(((_b = p.sirina) !== null && _b !== void 0 ? _b : 480) - 3, 12);
        };
        function naStran(rob, q, m, x = 0) {
            var _a, _b;
            const [[levo, desno], [tab, konec]] = [zacetki(q), m ? tabulatorji(q, m) : [0, 0]];
            rob.levo = Math.min(rob.levo, x + levo);
            rob.zacetek = Math.max(rob.zacetek, x + desno);
            if (tab)
                rob.tab = Math.max(rob.tab, x + tab);
            if (konec)
                rob.konec = Math.max(rob.konec, x + konec);
            rob.desno = Math.max(rob.desno, -((_a = q.desno) !== null && _a !== void 0 ? _a : 0));
            rob.visoko = Math.max(rob.visoko, (_b = m === null || m === void 0 ? void 0 : m.visoko) !== null && _b !== void 0 ? _b : 0);
        }
        const pretesno = (p, visina) => { var _a, _b; return visina < 5 || ((_a = p.vsebina) !== null && _a !== void 0 ? _a : 0) > visina + 0.25 * ((_b = p.vrstica) !== null && _b !== void 0 ? _b : 12); };
        const tesnaVrstica = (p, visina) => { var _a; return pretesno(p, visina) || visina > 1000 || ((_a = p.vsebina) !== null && _a !== void 0 ? _a : 0) > 690; };
        const nenavaden = (q, vrstica = 0, pt = 0) => { var _a, _b, _c, _d, _e; return ((_a = q.delez) !== null && _a !== void 0 ? _a : 1) < 0.5 || ((_b = q.delez) !== null && _b !== void 0 ? _b : 1) > 20 || Math.max((_c = q.pred) !== null && _c !== void 0 ? _c : 0, (_d = q.po) !== null && _d !== void 0 ? _d : 0, (_e = q.najmanj) !== null && _e !== void 0 ? _e : 0, vrstica) > 400 || pt > 96; };
        const navpicnoTesno = (p, visina) => {
            var _a, _b, _c;
            const q = naSirino(p, visina);
            return pretesno(q, (_a = p.sirina) !== null && _a !== void 0 ? _a : 480) || (visina < 40 && ((_b = q.vsebina) !== null && _b !== void 0 ? _b : 0) > 1.5 * ((_c = q.vrstica) !== null && _c !== void 0 ? _c : 12));
        };
        const OZEK = 60;
        const najozjiStolpec = (polje, stolpci) => {
            const merilo = Math.min(1, polje / stolpci.reduce((a, [w]) => a + w, 0));
            return Math.min(...stolpci.map(([w, razmika]) => w * merilo - razmika));
        };
        const obseg = (l, od, doKod, velikost) => (typeof l === "number" ? od + l : l === "zacetek" ? od : l === "konec" ? doKod - velikost : (od + doKod - velikost) / 2);
        const presek = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
        function presodiStran(rob, s, glava = false) {
            var _a, _b, _c;
            const [polje, vrsta] = [s.sirina - s.levo - s.desno, s.visina - Math.abs(s.zgoraj) - Math.abs(s.spodaj)];
            if (polje < 36 || vrsta < 36 || rob.levo < -s.levo - 1 || Math.max(rob.zacetek, rob.konec) > s.sirina - s.levo - 6 || rob.desno > s.desno + 1)
                return true;
            if (rob.visoko > vrsta)
                return true;
            if (rob.tab > polje + 6)
                return true;
            if (cezRob(rob, polje, s.levo + 1, s.desno - 6))
                return true;
            if (rob.liki.length * (rob.vrstice.length + rob.liki.length) > 2e6)
                return true;
            const okvirji = rob.liki.map((l) => {
                const [x0, xD] = l.xOd === "stran" ? [0, s.sirina] : l.xOd === "daljniRob" ? [s.sirina - s.desno, s.sirina] : [s.levo, s.sirina - s.desno];
                const sidro = Math.abs(s.zgoraj) + l.sidro;
                const [y0, yD] = l.yOd === "stran" ? [0, s.visina] : l.yOd === "daljniRob" ? [s.visina - Math.abs(s.spodaj), s.visina] : l.yOd === "rob" ? [Math.abs(s.zgoraj), s.visina - Math.abs(s.spodaj)] : [sidro, sidro + l.visina];
                return { l, x: obseg(l.x, x0, xD, l.sirina), y: obseg(l.y, y0, yD, l.visina) };
            });
            for (const { l, x, y } of okvirji) {
                if (!l.besedilo)
                    continue;
                if (x + l.sirina < 6 || x > s.sirina - 6 || ((_a = l.vsebina) !== null && _a !== void 0 ? _a : 0) > s.visina)
                    return true;
                if (x + ((_b = l.prva) !== null && _b !== void 0 ? _b : Infinity) < -6 || x + ((_c = l.zadnja) !== null && _c !== void 0 ? _c : 0) > s.sirina - 6)
                    return true;
                if (l.yOd !== "odstavek") {
                    if (y + l.visina < 6 || y > s.visina - 6)
                        return true;
                }
                else if (typeof l.y === "number" && (l.sidro < vrsta ? y + l.visina < 6 || (l.y > Math.abs(s.spodaj) - 6 && y + l.sidro / 4 > s.visina - 6) : l.y > 150 || l.y + l.visina < -150))
                    return true;
            }
            return okvirji.some(({ l, x, y }) => {
                if (!l.pokriva)
                    return false;
                const cez = (x0, x1, y0, y1) => presek(x, x + l.sirina, x0, x1) > 12 && presek(y, y + l.visina, y0, y1) > 4;
                const drugi = okvirji.some((d) => d.l.besedilo && d.l !== l && d.l.z < l.z && d.l.stran === l.stran && presek(x, x + l.sirina, d.x, d.x + d.l.sirina) > d.l.sirina * 0.4 && presek(y, y + l.visina, d.y, d.y + d.l.visina) > d.l.visina * 0.4);
                if (drugi || glava || l.pokriva === "like")
                    return drugi;
                if (l.yOd !== "odstavek" && l.sidro >= vrsta)
                    return cez(s.levo, s.levo + polje, Math.abs(s.zgoraj), Math.abs(s.zgoraj) + vrsta);
                return rob.vrstice.some((v) => {
                    var _a;
                    const [v0, v1] = [Math.abs(s.zgoraj) + v.y0, Math.abs(s.zgoraj) + v.y1];
                    const negotovo = 0.2 * Math.abs(l.yOd === "odstavek" ? v.y0 - l.sidro : v.y0);
                    const od = s.levo + ((_a = v.od) !== null && _a !== void 0 ? _a : 0) * polje;
                    return v.stran === l.stran && cez(od + v.x0, od + v.x1, v0 - negotovo, v1 + negotovo);
                });
            });
        }
        return { A4, novRob, dodajBesedilo, dodajOdstavek, dodajVisino, naSirino, zacetki, cezRobProstora, naStran, pretesno, tesnaVrstica, nenavaden, navpicnoTesno, OZEK, najozjiStolpec, noveMeje, zahtevaj, zunajMej, cezRob, presodiStran };
    })();
    const slogiDocx = (function jedroSlogovDocx(x, vid, svet) {
        const { atribut, vklopljeno, prehodiXml } = x;
        const { POUDARKI, hex, mesaj, barvaTeme, barvaElementa, spremenjena } = vid;
        const { presojevalec } = svet.svet("docx");
        const jeStara = (sklad) => sklad.some((y) => /^w:\w+Change$/.test(y));
        function mera(v, enot = 20) {
            return /^\s*[-+]?\d+(?:\.\d+)?\s*$/.test(v !== null && v !== void 0 ? v : "") ? Number(v) / enot : svet.dolzina(v);
        }
        function barvaIz(o, vrednost, ime, odtenek, sencenje, tema, razlaga) {
            var _a;
            const [t, v] = [atribut(o.notr, ime), atribut(o.notr, vrednost)];
            if (t && t !== "none" && (razlaga === 0 || v === undefined))
                return barvaTeme(tema, t, atribut(o.notr, odtenek), atribut(o.notr, sencenje));
            return v === undefined || v === "auto" ? "auto" : ((_a = hex(v)) !== null && _a !== void 0 ? _a : "?");
        }
        const obeRazlagi = (f) => {
            const [a, b] = [f(0), f(1)];
            return a === b || a === "?" ? a : a === "brez" || b === "brez" ? "?" : `${a}/${b}`;
        };
        const barvaZnaka = (o, vrednost, tema) => obeRazlagi((r) => barvaIz(o, vrednost, "w:themeColor", "w:themeTint", "w:themeShade", tema, r));
        const senca = (o, tema) => obeRazlagi((r) => {
            var _a, _b, _c;
            const polnilo = barvaIz(o, "w:fill", "w:themeFill", "w:themeFillTint", "w:themeFillShade", tema, r);
            const crta = barvaIz(o, "w:color", "w:themeColor", "w:themeTint", "w:themeShade", tema, r);
            const vzorec = (_a = atribut(o.notr, "w:val")) !== null && _a !== void 0 ? _a : "clear";
            if (vzorec === "clear" || vzorec === "nil")
                return polnilo === "auto" ? "brez" : vzorec === "nil" ? "?" : polnilo;
            const [c, p] = [crta === "auto" ? "000000" : crta, polnilo === "auto" ? "ffffff" : polnilo];
            if (vzorec === "solid" && crta === "auto")
                return "?";
            if (vzorec === "solid" || c === p)
                return c;
            const delez = Number((_c = (_b = /^pct(\d\d?)$/.exec(vzorec)) === null || _b === void 0 ? void 0 : _b[1]) !== null && _c !== void 0 ? _c : 100);
            return delez < 50 && c !== "?" && p !== "?" ? mesaj(c, p, delez / 100) : "?";
        });
        let polnilo14 = null;
        function lastnostTeka(l, o, tema) {
            var _a, _b, _c, _d;
            const val = atribut(o.notr, "w:val");
            switch (o.ime) {
                case "w:vanish":
                    return void (l.skrit = vklopljeno(o.notr));
                case "w:webHidden":
                    return void (l.spletno = vklopljeno(o.notr));
                case "w:specVanish":
                    return void (vklopljeno(o.notr) && (l.skrit = true));
                case "w:color":
                    return void (l.barva = barvaZnaka(o, "w:val", tema));
                case "w:sz":
                case "w:szCs": {
                    const pt = mera(val, 2);
                    if (pt !== undefined)
                        l[o.ime === "w:sz" ? "pt" : "ptC"] = pt;
                    return;
                }
                case "w:w": {
                    const p = Number.parseFloat(val !== null && val !== void 0 ? val : "");
                    if (p > 200)
                        l.dvom = true;
                    else if (p > 0)
                        l.sirina = p;
                    return;
                }
                case "w:spacing":
                    return void (l.razmik = mera(val));
                case "w:rtl":
                case "w:cs":
                    return void (vklopljeno(o.notr) && (l.desno = true));
                case "w:highlight":
                    return void (l.poudarek = val === "none" ? "brez" : ((_a = POUDARKI.get((val !== null && val !== void 0 ? val : "").toLowerCase())) !== null && _a !== void 0 ? _a : "?"));
                case "w:shd":
                    return void (l.senca = senca(o, tema));
                case "w:vertAlign":
                    return void (l.lega = val === "superscript" ? 1 : val === "subscript" ? -1 : 0);
                case "w:outline":
                case "w:shadow":
                case "w:emboss":
                case "w:imprint":
                case "w14:shadow":
                case "w14:glow":
                case "w14:reflection":
                case "w14:textOutline":
                    if (vklopljeno(o.notr))
                        l.okras = true;
                    if (o.ime === "w14:textOutline")
                        polnilo14 = l;
                    return;
                case "w:rFonts": {
                    const izTeme = (_b = atribut(o.notr, "w:asciiTheme")) !== null && _b !== void 0 ? _b : atribut(o.notr, "w:hAnsiTheme");
                    const p = izTeme !== undefined ? ((_c = tema.get(izTeme.startsWith("major") ? "pisava:major" : "pisava:minor")) !== null && _c !== void 0 ? _c : "") : ((_d = atribut(o.notr, "w:ascii")) !== null && _d !== void 0 ? _d : atribut(o.notr, "w:hAnsi"));
                    if (p !== undefined)
                        l.pisava = p.toLowerCase();
                    return;
                }
                case "w14:textFill":
                    (l.barva14 = "?"), (polnilo14 = l);
            }
        }
        function lastnost14(o, sklad, tema) {
            var _a;
            if (!polnilo14 || o.zapira)
                return;
            const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
            if (stars === "w14:textOutline" && o.ime === "w14:noFill")
                polnilo14.okras = undefined;
            else if (stars === "w14:textFill" && o.ime === "w14:noFill")
                polnilo14.barva14 = "brez";
            else if (stars === "w14:solidFill" && dedek === "w14:textFill")
                polnilo14.barva14 = barvaElementa(o, tema);
            else if (dedek === "w14:solidFill" && sklad[sklad.length - 3] === "w14:textFill")
                polnilo14.barva14 = spremenjena((_a = polnilo14.barva14) !== null && _a !== void 0 ? _a : "?", o);
        }
        function lastnostOdstavka(z, l, o, stars) {
            var _a, _b;
            const a = (...imena) => mera(imena.map((i) => atribut(o.notr, i)).find((v) => v !== undefined));
            if (stars === "w:tabs" && o.ime === "w:tab") {
                const lega = a("w:pos");
                if (lega !== undefined)
                    z.tabi = { ...z.tabi, [lega]: /^(?:clear|bar)$/.test((_a = atribut(o.notr, "w:val")) !== null && _a !== void 0 ? _a : "") ? 0 : /^(?:center|right|end|decimal)$/.test((_b = atribut(o.notr, "w:val")) !== null && _b !== void 0 ? _b : "") ? 2 : 1 };
            }
            else if (stars !== "w:pPr")
                return;
            else if (o.ime === "w:ind") {
                const [levo, desno, viseca, prva] = [a("w:left", "w:start"), a("w:right", "w:end"), a("w:hanging"), a("w:firstLine")];
                if (levo !== undefined)
                    z.levo = levo;
                if (desno !== undefined)
                    z.desno = desno;
                if (viseca !== undefined || prva !== undefined)
                    z.prva = viseca !== undefined ? -viseca : prva;
            }
            else if (o.ime === "w:spacing") {
                const [pred, po, vrstica, pravilo] = [a("w:before"), a("w:after"), a("w:line"), atribut(o.notr, "w:lineRule")];
                if (pred !== undefined)
                    z.pred = pred;
                if (po !== undefined)
                    z.po = po;
                if (vrstica !== undefined)
                    (l.vrstica = pravilo === "exact" ? Math.max(0.1, vrstica) : 0), (z.delez = pravilo === "exact" || pravilo === "atLeast" ? 1 : vrstica / 12), (z.najmanj = pravilo === "atLeast" ? vrstica : 0);
            }
            else if (o.ime === "w:contextualSpacing")
                z.strnjen = vklopljeno(o.notr);
        }
        const ROB_CELICE = { "w:left": "levo", "w:start": "levo", "w:right": "desno", "w:end": "desno", "w:top": "zgoraj" };
        function robCelice(r, o, najvec = false) {
            var _a, _b;
            const k = ROB_CELICE[o.ime];
            return k ? { ...r, [k]: Math.max(najvec ? ((_a = r === null || r === void 0 ? void 0 : r[k]) !== null && _a !== void 0 ? _a : 0) : 0, (_b = mera(atribut(o.notr, "w:w"))) !== null && _b !== void 0 ? _b : (atribut(o.notr, "w:w") === undefined ? 0 : Infinity)) } : (r !== null && r !== void 0 ? r : {});
        }
        const zdruziZamik = (spodnji, zgornji) => { var _a; return spodnji && zgornji ? { ...spodnji, ...zgornji, tabi: spodnji.tabi && zgornji.tabi ? { ...spodnji.tabi, ...zgornji.tabi } : ((_a = zgornji.tabi) !== null && _a !== void 0 ? _a : spodnji.tabi) } : (zgornji !== null && zgornji !== void 0 ? zgornji : spodnji); };
        function slogiDocx(xml, tema, rok = Infinity) {
            const slogi = new Map();
            const privzeti = new Map();
            const osnova = { znak: {}, pogoji: new Map() };
            let tren = null;
            let pogoj = null;
            let neznano = false;
            const neznan = presojevalec();
            if (xml)
                prehodiXml(xml, rok, (o, sklad) => {
                    var _a, _b, _c, _d, _e, _f;
                    const stars = (_a = sklad[sklad.length - 1]) !== null && _a !== void 0 ? _a : "";
                    const oznaciNeznano = () => {
                        var _a;
                        if (jeStara(sklad))
                            return;
                        const c = (_a = pogoj !== null && pogoj !== void 0 ? pogoj : tren) !== null && _a !== void 0 ? _a : (sklad.includes("w:docDefaults") ? osnova : null);
                        if (c)
                            c.znak.dvom = true;
                        else
                            neznano = true;
                    };
                    if (o.ime === "w:style") {
                        tren = null;
                        if (o.zapira || o.prazna)
                            return;
                        const id = (_b = atribut(o.notr, "w:styleId")) !== null && _b !== void 0 ? _b : "";
                        slogi.set(id, (tren = { znak: {}, pogoji: new Map() }));
                        if (atribut(o.notr, "w:default") !== undefined && vklopljeno(o.notr, "w:default"))
                            privzeti.set((_c = atribut(o.notr, "w:type")) !== null && _c !== void 0 ? _c : "", id);
                        if (neznan(o, sklad))
                            oznaciNeznano();
                        return;
                    }
                    if (o.ime === "w:tblStylePr") {
                        pogoj = null;
                        if (!tren || o.zapira || o.prazna)
                            return;
                        (tren).pogoji.set((_d = atribut(o.notr, "w:type")) !== null && _d !== void 0 ? _d : "", (pogoj = { znak: {} }));
                        if (neznan(o, sklad))
                            oznaciNeznano();
                        return;
                    }
                    if (o.zapira)
                        return;
                    if (neznan(o, sklad) || (o.ime === "w:rPr" && !o.prazna && stars === "w:pPr" && sklad[sklad.length - 2] === "w:pPrDefault"))
                        oznaciNeznano();
                    const [dedek, pra] = [sklad[sklad.length - 2], sklad[sklad.length - 3]];
                    const t = tren;
                    if (stars === "w:style" && o.ime === "w:basedOn" && t)
                        t.osnova = atribut(o.notr, "w:val");
                    else if (stars === "w:numPr" && dedek === "w:pPr" && pra === "w:style" && t) {
                        if (o.ime === "w:numId")
                            t.numId = atribut(o.notr, "w:val");
                        else if (o.ime === "w:ilvl")
                            t.ilvl = atribut(o.notr, "w:val");
                    }
                    else if (o.ime.startsWith("w14:") && stars !== "w:rPr")
                        lastnost14(o, sklad, tema);
                    else if (t && (stars === "w:tblCellMar" || stars === "w:tcMar"))
                        t.robovi = robCelice(t.robovi, o, stars === "w:tcMar");
                    else {
                        const nad = stars === "w:tabs" ? pra : dedek;
                        const cilj = nad === "w:style" ? t : nad === "w:tblStylePr" ? pogoj : nad === "w:rPrDefault" || nad === "w:pPrDefault" ? osnova : null;
                        if (!cilj)
                            return;
                        if (stars === "w:rPr")
                            lastnostTeka(cilj.znak, o, tema);
                        else if (stars === "w:pPr" && o.ime === "w:pageBreakBefore" && t)
                            t.novaStran = vklopljeno(o.notr);
                        else if (stars === "w:tabs" || (stars === "w:pPr" && o.ime !== "w:shd"))
                            lastnostOdstavka(((_e = cilj.zamik) !== null && _e !== void 0 ? _e : (cilj.zamik = {})), cilj.znak, o, stars);
                        else if (o.ime === "w:shd") {
                            if (stars === "w:pPr")
                                cilj.odstavek = senca(o, tema);
                            else if (stars === "w:tcPr")
                                cilj.celica = senca(o, tema);
                            else if (stars === "w:tblPr" && t)
                                t.tabela = senca(o, tema);
                        }
                        else if (stars === "w:tcPr" && o.ime === "w:textDirection" && !/^(?:lr)?tbV?$/i.test((_f = atribut(o.notr, "w:val")) !== null && _f !== void 0 ? _f : ""))
                            cilj.znak.dvom = true;
                        else if (stars === "w:tblPr" && t && /^w:tblStyle(Row|Col)BandSize$/.test(o.ime))
                            t[o.ime === "w:tblStyleRowBandSize" ? "pasV" : "pasS"] = Number(atribut(o.notr, "w:val")) || 1;
                    }
                }, () => undefined);
            const PRAZEN = { znak: {}, pogoji: new Map(), lastni: new Map() };
            const razreseni = new Map();
            const razresi = (id) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
                const ze = razreseni.get(id);
                if (ze)
                    return ze;
                const r = { ...PRAZEN, znak: {}, pogoji: new Map(), lastni: (_b = (_a = slogi.get(id)) === null || _a === void 0 ? void 0 : _a.pogoji) !== null && _b !== void 0 ? _b : new Map() };
                const videni = new Set();
                for (let i = id; i !== undefined && slogi.has(i) && !videni.has(i) && videni.size < 32; i = slogi.get(i).osnova) {
                    videni.add(i);
                    const s = slogi.get(i);
                    r.znak = { ...s.znak, ...r.znak };
                    r.zamik = zdruziZamik(s.zamik, r.zamik);
                    (_c = r.novaStran) !== null && _c !== void 0 ? _c : (r.novaStran = s.novaStran);
                    (_d = r.odstavek) !== null && _d !== void 0 ? _d : (r.odstavek = s.odstavek);
                    (_e = r.celica) !== null && _e !== void 0 ? _e : (r.celica = s.celica);
                    (_f = r.tabela) !== null && _f !== void 0 ? _f : (r.tabela = s.tabela);
                    r.robovi = { ...s.robovi, ...r.robovi };
                    (_g = r.ilvl) !== null && _g !== void 0 ? _g : (r.ilvl = s.ilvl);
                    (_h = r.pasV) !== null && _h !== void 0 ? _h : (r.pasV = s.pasV);
                    (_j = r.pasS) !== null && _j !== void 0 ? _j : (r.pasS = s.pasS);
                    if (r.numId === undefined && s.numId !== undefined)
                        (r.numId = s.numId), (r.numSlog = i);
                    for (const [k, p] of s.pogoji) {
                        const n = r.pogoji.get(k);
                        r.pogoji.set(k, n ? { znak: { ...p.znak, ...n.znak }, zamik: zdruziZamik(p.zamik, n.zamik), odstavek: (_k = n.odstavek) !== null && _k !== void 0 ? _k : p.odstavek, celica: (_l = n.celica) !== null && _l !== void 0 ? _l : p.celica } : p);
                    }
                }
                razreseni.set(id, r);
                return r;
            };
            const privzetOdstavek = privzeti.get("paragraph");
            const [privzetiZnak, privzetaTabela] = [privzeti.get("character"), privzeti.get("table")];
            const imaVidez = (v) => Object.keys(v).some((k) => k !== "pisava" && k !== "lega" && k !== "vrstica");
            return {
                privzeto: osnova.znak,
                razlage: [osnova.znak, ...(osnova.znak.poudarek !== undefined || osnova.znak.senca !== undefined ? [{ ...osnova.znak, poudarek: undefined, senca: undefined }] : [])],
                privzetaSenca: osnova.odstavek,
                privzetiZnak: privzetiZnak !== undefined && imaVidez(razresi(privzetiZnak).znak) ? razresi(privzetiZnak).znak : undefined,
                privzetaTabela,
                privzetZamik: osnova.zamik,
                neznano,
                odstavek: (id) => (id !== undefined && slogi.has(id) ? razresi(id) : privzetOdstavek !== undefined ? razresi(privzetOdstavek) : PRAZEN),
                brezOpisa: (id) => id !== undefined && !slogi.has(id),
                znak: (id) => (id !== undefined && slogi.has(id) ? razresi(id).znak : undefined),
                tabela: (id) => (id !== undefined && slogi.has(id) ? razresi(id) : undefined),
                seznam: (id) => (slogi.has(id) ? razresi(id).numId : undefined),
            };
        }
        const BREZ_RAVNI = { start: 0, oblika: "decimal", besedilo: "", pravno: false };
        function stevilcenjeDocx(xml, tema, rok = Infinity) {
            const st = { abstrakt: new Map(), num: new Map() };
            let abs;
            let num;
            let raven;
            let prepis = 0;
            let neznano = false;
            const neznan = presojevalec();
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b, _c, _d, _e, _f;
                if (o.zapira) {
                    if (o.ime === "w:lvl")
                        raven = undefined;
                    return;
                }
                const [stars, dedek] = [(_a = sklad[sklad.length - 1]) !== null && _a !== void 0 ? _a : "", sklad[sklad.length - 2]];
                if ((neznan(o, sklad) || (o.ime === "w:rPr" && !o.prazna && stars === "w:pPr")) && !jeStara(sklad))
                    raven ? (raven.videz.dvom = true) : (neznano = true);
                const val = atribut(o.notr, "w:val");
                if (o.ime === "w:abstractNum")
                    st.abstrakt.set((_b = atribut(o.notr, "w:abstractNumId")) !== null && _b !== void 0 ? _b : "", (abs = { ravni: new Map() }));
                else if (o.ime === "w:num")
                    st.num.set((_c = atribut(o.notr, "w:numId")) !== null && _c !== void 0 ? _c : "", (num = { abs: "", zacetki: new Map(), ravni: new Map() }));
                else if (stars === "w:abstractNum" && abs && o.ime === "w:numStyleLink")
                    abs.povezava = val;
                else if (stars === "w:abstractNum" && abs && o.ime === "w:styleLink")
                    abs.slog = val;
                else if (stars === "w:num" && num && o.ime === "w:abstractNumId")
                    num.abs = val !== null && val !== void 0 ? val : "";
                else if (stars === "w:num" && o.ime === "w:lvlOverride")
                    prepis = Number((_d = atribut(o.notr, "w:ilvl")) !== null && _d !== void 0 ? _d : 0);
                else if (stars === "w:lvlOverride" && num && o.ime === "w:startOverride")
                    num.zacetki.set(prepis, Number(val !== null && val !== void 0 ? val : 0));
                else if (o.ime === "w:lvl") {
                    const l = Number((_e = atribut(o.notr, "w:ilvl")) !== null && _e !== void 0 ? _e : prepis);
                    if (stars === "w:abstractNum") {
                        const nova = { ...BREZ_RAVNI, videz: {} };
                        abs === null || abs === void 0 ? void 0 : abs.ravni.set(l, (raven = nova));
                    }
                    else if (stars === "w:lvlOverride" && dedek === "w:num")
                        num === null || num === void 0 ? void 0 : num.ravni.set(l, (raven = { videz: {} }));
                    else
                        raven = undefined;
                }
                else if (stars === "w:lvl" && raven) {
                    if (o.ime === "w:start")
                        raven.start = Number(val !== null && val !== void 0 ? val : 0);
                    else if (o.ime === "w:numFmt")
                        (raven.oblika = val !== null && val !== void 0 ? val : "decimal"), (raven.zapis = atribut(o.notr, "w:format"));
                    else if (o.ime === "w:lvlText")
                        raven.besedilo = val !== null && val !== void 0 ? val : "";
                    else if (o.ime === "w:isLgl")
                        raven.pravno = vklopljeno(o.notr);
                    else if (o.ime === "w:lvlRestart")
                        raven.znova = Number(val !== null && val !== void 0 ? val : 0);
                    else if (o.ime === "w:pStyle")
                        raven.slog = val;
                    else if (o.ime === "w:lvlPicBulletId")
                        raven.oblika = "bullet";
                    else if (o.ime === "w:lvlJc")
                        raven.desno = val === "right" || val === "end";
                }
                else if (stars === "w:rPr" && dedek === "w:lvl" && raven)
                    lastnostTeka(raven.videz, o, tema);
                else if (raven && ((stars === "w:pPr" && dedek === "w:lvl") || (stars === "w:tabs" && sklad[sklad.length - 3] === "w:lvl")))
                    lastnostOdstavka(((_f = raven.zamik) !== null && _f !== void 0 ? _f : (raven.zamik = {})), raven.videz, o, stars);
                else if (o.ime.startsWith("w14:"))
                    lastnost14(o, sklad, tema);
            }, () => undefined);
            return { ...st, neznano };
        }
        function nastavitveDocx(xml, rok = Infinity) {
            const n = { sodeStrani: false, prikaziOzadje: false, preslikava: new Map(), neznano: false };
            const neznan = presojevalec();
            if (xml)
                prehodiXml(xml, rok, (o, sklad) => {
                    if (o.zapira)
                        return;
                    if (neznan(o, sklad))
                        n.neznano = true;
                    if (sklad.length !== 1 || sklad[0] !== "w:settings")
                        return;
                    if (o.ime === "w:evenAndOddHeaders")
                        n.sodeStrani = vklopljeno(o.notr);
                    else if (o.ime === "w:displayBackgroundShape")
                        n.prikaziOzadje = vklopljeno(o.notr);
                    else if (o.ime === "w:clrSchemeMapping")
                        for (const k of ["bg1", "t1", "bg2", "t2"])
                            if (atribut(o.notr, `w:${k}`) !== undefined)
                                n.preslikava.set(k, atribut(o.notr, `w:${k}`));
                }, () => undefined);
            return n;
        }
        function pisaveDocx(xml, rok = Infinity) {
            let [neznano, ime] = [false, ""];
            const neznan = presojevalec();
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b;
                if (o.zapira)
                    return;
                if (o.ime === "w:font")
                    ime = ((_a = atribut(o.notr, "w:name")) !== null && _a !== void 0 ? _a : "").toLowerCase();
                if (neznan(o, sklad) || (o.ime === "w:altName" && ((_b = atribut(o.notr, "w:val")) !== null && _b !== void 0 ? _b : "").split(",").some((a) => vid.jeSimbolna(a.trim().toLowerCase()) && !vid.jeSimbolna(ime))))
                    neznano = true;
            }, () => undefined);
            return neznano;
        }
        return { BREZ_RAVNI, mera, senca, barvaZnaka, lastnostTeka, lastnost14, lastnostOdstavka, robCelice, zdruziZamik, jeStara, nastavitveDocx, slogiDocx, stevilcenjeDocx, pisaveDocx };
    })(xml, vid, svet);
    const docx = (function jedroDocx(x, vid, svet, post, lastnostiDocx) {
        const { atribut, vklopljeno, odkodirajXml, prehodiXml, zbiralnik } = x;
        const { POUDARKI, hex, presodi, zdruzi, poPisavi, barvaElementa, spremenjena, izSimbolov, stevilkaSeznama } = vid;
        const { BREZ_RAVNI, mera: beriMero, senca, barvaZnaka, lastnostTeka, lastnost14, lastnostOdstavka, robCelice, zdruziZamik, jeStara, slogiDocx } = lastnostiDocx;
        const { presojevalec, neznanoBesedilo } = svet.svet("docx");
        const mnozica = (s) => new Set(s.split(" "));
        const NOSILCI = mnozica("w:document w:body w:hdr w:ftr w:footnotes w:endnotes w:footnote w:endnote w:sdt w:sdtContent w:customXml w:smartTag w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:ruby w:rt w:rubyBase " +
            "w:drawing w:pict wp:inline wp:anchor a:graphic a:graphicData wpc:wpc wpg:wgp wpg:grpSp wps:wsp wps:txbx w:txbxContent v:group v:shape v:rect v:roundrect v:oval v:line v:polyline v:arc v:curve v:image v:textbox " +
            "m:oMathPara m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim m:f m:sSup m:sSub m:sSubSup m:sPre m:rad m:nary m:d m:m m:mr m:eqArr m:limLow m:limUpp m:acc m:bar m:groupChr m:func m:box m:borderBox");
        const BLOK = mnozica(" w:body w:tc w:txbxContent w:hdr w:ftr w:footnote w:endnote w:sdtContent w:customXml w:ins w:moveTo");
        const STARSI = new Map([
            ["w:t", mnozica("w:r")],
            ["m:t", mnozica("m:r")],
            ["w:r", mnozica("w:p w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:smartTag w:customXml w:sdtContent w:rt w:rubyBase")],
            ["m:r", mnozica("m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim")],
            ["w:p", BLOK],
            ["w:tbl", BLOK],
            ["w:tr", mnozica("w:tbl w:sdtContent w:customXml w:ins w:moveTo")],
            ["w:tc", mnozica("w:tr w:sdtContent w:customXml")],
        ]);
        const jeNosilec = (ime, stars) => { var _a, _b; return (_b = (_a = STARSI.get(ime)) === null || _a === void 0 ? void 0 : _a.has(stars)) !== null && _b !== void 0 ? _b : NOSILCI.has(ime); };
        const POT_LIKA = /(?:^| )w:r (?:w:drawing wp:(?:inline|anchor) a:graphic a:graphicData(?: wp[cg]:\w+)* wps:wsp|w:pict(?: v:\w+)+)$/;
        const VRSTA_NAPISA = /^(?:2[4-9]|3[01]|13[6-9]|1[4-6]\d|17[0-5])$/;
        const BREZ_BESEDILA = mnozica("w:instrText w:delInstrText w:fldData w:binData wp:posOffset wp:align wp14:pctWidth wp14:pctHeight wp14:pctPosHOffset wp14:pctPosVOffset o:LinkType o:LockedField o:FieldCodes");
        const DRUGJE = mnozica("w:object w:altChunk w:subDoc w:control c:chart cx:chart dgm:relIds w:dayShort w:dayLong w:monthShort w:monthLong w:yearShort w:yearLong");
        const POLJA_BREZ_VSEBINE = /^\s*(?:PAGE|NUMPAGES|SECTIONPAGES|SECTION|XE|TC|TA|RD|SET|ASK|PRIVATE|NEXT|NEXTIF|SKIPIF|TOC|INDEX|HYPERLINK|FORMTEXT|FORMCHECKBOX|FORMDROPDOWN|INCLUDEPICTURE|ADVANCE)\b/i;
        const LASTNOSTI = mnozica("w:rPr w:pPr w:tblPr w:tblPrEx w:tblGrid w:trPr w:tcPr w:sectPr w:sdtPr w:fldChar wps:spPr wps:style wps:bodyPr wpg:grpSpPr wp:positionH wp:positionV m:dPr");
        const NESKRIT = { skrit: false };
        const BREZ_TABELE = [{ znak: {} }];
        const novaSled = () => ({ skrito: false, ozadje: ["ffffff"], glave: new Map(), opombe: new Map(), polja: svet.novaSledPolj() });
        const EMU = 12700;
        function besediloDocx(xml, rok = Infinity, znakov = Infinity, tabele = false, slogi = slogiDocx("", new Map()), tema = vid.preberiTemo(undefined, undefined, Infinity), stevilcenje, sled = novaSled()) {
            var _a;
            const ven = zbiralnik(znakov);
            const zgodba = (deli, spodaj, oznake, vrsta = "telo") => ({ vrsta, prostor: { y: 0 }, meje: post.noveMeje(), liki: [], kontrole: [], oznake, teki: [], odstavki: [], tabele: [], kode: [], deli, spodaj, prozorna: false, negotova: false, nadaljuj: null, skritPred: null, zadnji: "", lega: 0 });
            const zgodbe = [zgodba(null, sled.ozadje, sled)];
            let z = zgodbe[0];
            let celic = 0;
            let zona = 0;
            let beriLastnosti = false;
            const oblike = [];
            const mera = (v) => {
                const pt = beriMero(v);
                if (v && pt === undefined)
                    z.oznake.pregled = true;
                return pt;
            };
            const jeNe = (o, ime) => { var _a; return /^(?:f|false|0|off)$/i.test((_a = atribut(o.notr, ime)) !== null && _a !== void 0 ? _a : ""); };
            const NEPROSOJNO = /^(?:1|1\.0|100%|65536f)?$/;
            const OBMOCJA = [
                [/^(?:star[45]|sun|moon|lightningBolt)$/, [0.25, 0.25]],
                [/^(?:triangle|rtTriangle|diamond|upDownArrow|arc|star(?:7|12|16|24|32)|heart|irregularSeal[12]|quadArrow\w*|(?:leftUp|leftRightUp|bentUp)Arrow|(?:left|right)Brace|math(?:Plus|Minus|Divide)|flowChart(?:Decision|Collate|Sort|Extract|Merge|OfflineStorage))$/, [0.5, 0.5]],
                [/^(?:upArrow|downArrow|(?:ellipseR|r)ibbon2?|pentagon|flowChart(?:InputOutput|Preparation|ManualOperation|MagneticDrum))$/, [0.55, 1]],
            ];
            const RAVNA_POT = "m,l,21600r21600,l21600,xe";
            const potiVml = new Map();
            const vrsteNapisov = new Set();
            let risba = {};
            let likov = 0;
            let rob = post.novRob();
            let stran = {};
            let visine = [];
            let stolpci = { stevilo: 1, razmik: 36, sirine: [] };
            let [odsekov, vrstaOdseka] = [0, "nextPage"];
            let seznamPolja = null;
            let potrditev = null;
            let odsek = [];
            let prvaStran = false;
            const velja = new Map();
            let opomba = "";
            let locilo = false;
            let vecLikov;
            const drugiLiki = () => {
                if (vecLikov === undefined) {
                    let [n, zasidran] = [0, false];
                    prehodiXml(xml, rok, (o) => {
                        if (o.zapira)
                            return;
                        if (/^(?:pic:pic|wps:wsp|v:(?:shape|rect|roundrect|oval))$/.test(o.ime))
                            n++;
                        zasidran || (zasidran = o.ime === "wp:anchor" || (o.ime.startsWith("v:") && slogVml(o).get("position") === "absolute"));
                    }, () => undefined);
                    vecLikov = zasidran && n > 1;
                }
                return vecLikov;
            };
            const prelom = () => (celic ? " " : "\n");
            const [zaznamki, stevecPolja] = [svet.zbirnikZaznamkov(sled.polja.cilji), svet.stevciPolj()];
            const lovec = () => {
                let i = z.kode.length;
                while (i > 0 && !z.kode[i - 1].ulov)
                    i--;
                return i;
            };
            const izhod = (s, dodano = false) => {
                if (!s)
                    return;
                z.zadnji = s[s.length - 1];
                const i = lovec();
                if (!dodano)
                    zaznamki.dodaj(s, zgodbe.length * 1000 + i);
                if (i)
                    return void z.kode[i - 1].ulov.push(s);
                if (z.deli)
                    z.deli.push(s);
                else
                    ven.dodaj(s);
            };
            const skritost = (tek, znak, odst, tab) => {
                var _a, _b;
                if (tek !== undefined)
                    return tek ? "skrito" : "vidno";
                const lo = znak && odst ? false : ((_b = (_a = znak !== null && znak !== void 0 ? znak : odst) !== null && _a !== void 0 ? _a : tab) !== null && _b !== void 0 ? _b : false);
                const word = !!slogi.privzeto.skrit || (znak === true) !== ((odst === true) !== (tab === true));
                return lo !== word ? "dvom" : lo ? "skrito" : "vidno";
            };
            const razliciceSloga = new Map();
            const razlicice = (t) => {
                var _a, _b, _c, _d;
                if (!t)
                    return BREZ_TABELE;
                const s = slogi.tabela((_a = t.slog) !== null && _a !== void 0 ? _a : slogi.privzetaTabela);
                if (!s || !t.celica)
                    return BREZ_TABELE;
                if (t.celica.razlicice)
                    return t.celica.razlicice;
                const [pasV, pasS] = [(_b = s.pasV) !== null && _b !== void 0 ? _b : 1, (_c = s.pasS) !== null && _c !== void 0 ? _c : 1];
                const lega = (n, pas) => (n > 0 ? 1 + (n % (2 * pas)) : 0);
                const kljuc = [t.slog === undefined, !!t.celica.brezSloga, t.videzi.join(), lega(t.vrstica, pasV), lega(t.stolpec, pasS), t.mreza === t.stolpec ? "" : lega(t.mreza, pasS)].join("|");
                const kes = (_d = razliciceSloga.get(s)) !== null && _d !== void 0 ? _d : new Map();
                if (!kes.size)
                    razliciceSloga.set(s, kes);
                const ze = kes.get(kljuc);
                if (ze)
                    return (t.celica.razlicice = ze);
                const iz = (pogoji, mapa = s.pogoji) => {
                    var _a, _b;
                    let r = { znak: s.znak, odstavek: s.odstavek, celica: s.celica, tabela: s.tabela };
                    for (const k of pogoji) {
                        const p = mapa.get(k);
                        if (p)
                            r = { znak: { ...r.znak, ...p.znak }, odstavek: (_a = p.odstavek) !== null && _a !== void 0 ? _a : r.odstavek, celica: (_b = p.celica) !== null && _b !== void 0 ? _b : r.celica, tabela: r.tabela };
                    }
                    return r;
                };
                const pogoji = (videz, stolpec, pasV, pasS) => {
                    const [prvaV, prviS] = [!!(videz & 0x20), !!(videz & 0x80)];
                    const [v, c] = [t.vrstica - (prvaV ? 1 : 0), stolpec - (prviS ? 1 : 0)];
                    const p = ["wholeTable"];
                    if (!(videz & 0x400) && c >= 0)
                        p.push(`band${(Math.floor(c / pasS) % 2) + 1}Vert`);
                    if (!(videz & 0x200) && v >= 0)
                        p.push(`band${(Math.floor(v / pasV) % 2) + 1}Horz`);
                    if (prviS && t.stolpec === 0)
                        p.push("firstCol");
                    if (prvaV && t.vrstica === 0)
                        p.push("firstRow");
                    if (prvaV && prviS && t.vrstica === 0 && t.stolpec === 0)
                        p.push("nwCell");
                    return p;
                };
                const izid = [];
                if (!s.pogoji.size)
                    izid.push(iz([]));
                else {
                    for (const videz of t.videzi) {
                        const osnovni = pogoji(videz, t.stolpec, pasV, pasS);
                        izid.push(iz(osnovni));
                        for (const [k, da, pas] of [["lastRow", videz & 0x40, "Horz"], ["lastCol", videz & 0x100, "Vert"], ["seCell", videz & 0x40 && videz & 0x100, "-"], ["neCell", videz & 0x20 && videz & 0x100 && t.vrstica === 0, "-"], ["swCell", videz & 0x40 && videz & 0x80 && t.stolpec === 0, "-"]])
                            if (da && (s.pogoji.has(k) || osnovni.some((o) => o.endsWith(pas) && s.pogoji.has(o))))
                                izid.push(iz([...osnovni.filter((o) => !o.endsWith(pas)), k]));
                        if (osnovni.includes("firstCol") && osnovni.includes("firstRow") && !s.pogoji.has("nwCell"))
                            izid.push(iz([...osnovni.filter((k) => k !== "firstCol" && k !== "nwCell"), "firstCol", "nwCell"]));
                        if (pasV !== 1 || pasS !== 1)
                            izid.push(iz(pogoji(videz, t.stolpec, 1, 1)));
                        if (t.mreza !== t.stolpec)
                            izid.push(iz(pogoji(videz, t.mreza, pasV, pasS)));
                        if (s.lastni.size !== s.pogoji.size || [...s.pogoji].some(([k, p]) => s.lastni.get(k) !== p))
                            izid.push(iz(osnovni, s.lastni));
                    }
                }
                if (t.slog === undefined || t.celica.brezSloga)
                    izid.push(BREZ_TABELE[0]);
                kes.set(kljuc, izid);
                return (t.celica.razlicice = izid);
            };
            const ozadjeCelice = (t, r) => (t.brezSenc ? [...sencaCelice(t, r), ...t.spodaj] : sencaCelice(t, r));
            const sencaCelice = (t, r) => {
                var _a;
                const lastna = (_a = t.celica) === null || _a === void 0 ? void 0 : _a.senca;
                if (lastna !== undefined && lastna !== "brez")
                    return [lastna];
                const slogovna = r.celica !== undefined && r.celica !== "brez" ? r.celica : undefined;
                if (lastna === "brez")
                    return slogovna !== undefined ? [...t.spodaj, slogovna] : t.spodaj;
                if (slogovna !== undefined)
                    return [slogovna];
                const cela = [t.vrsticaSenca, t.senca, r.tabela].find((b) => b !== undefined && b !== "brez");
                return cela !== undefined ? [cela, ...t.spodaj] : t.spodaj;
            };
            const podlaga = () => {
                const t = z.tabele[z.tabele.length - 1];
                return t ? [...new Set(razlicice(t).flatMap((r) => ozadjeCelice(t, r)))] : z.spodaj;
            };
            const okolica = () => {
                var _a, _b, _c;
                let v = (_a = z.skrita) !== null && _a !== void 0 ? _a : "vidno";
                for (const t of z.tabele) {
                    const c = (_c = (_b = t.celica) === null || _b === void 0 ? void 0 : _b.skrita) !== null && _c !== void 0 ? _c : (t.dvom || t.vrsticaDvom ? "dvom" : "vidno");
                    if (c === "skrito" || v === "skrito")
                        return "skrito";
                    if (c === "dvom")
                        v = "dvom";
                }
                return v;
            };
            const vidnostVerige = (l, slog, dodatno, velikost = "pt") => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
                const o = z.odstavki[z.odstavki.length - 1];
                const odst = slogi.odstavek(o === null || o === void 0 ? void 0 : o.slog);
                const t = z.tabele[z.tabele.length - 1];
                const razl = razlicice(t);
                const znaki = slog === undefined && slogi.privzetiZnak ? [undefined, slogi.privzetiZnak] : [slogi.znak(slog)];
                if (((_a = znaki[0]) === null || _a === void 0 ? void 0 : _a.poudarek) !== undefined && l.poudarek === undefined)
                    znaki.push({ ...znaki[0], poudarek: undefined });
                const lastnaSenca = (_b = o === null || o === void 0 ? void 0 : o.senca) !== null && _b !== void 0 ? _b : odst.odstavek;
                let izid;
                for (const r of razl)
                    for (const znak of znaki)
                        for (const privzeto of slogi.razlage) {
                            const s = skritost((_c = l.skrit) !== null && _c !== void 0 ? _c : dodatno === null || dodatno === void 0 ? void 0 : dodatno.skrit, znak === null || znak === void 0 ? void 0 : znak.skrit, odst.znak.skrit, r.znak.skrit);
                            let v = "skrito";
                            if (s !== "skrito") {
                                const veriga = [NESKRIT, l, dodatno, znak, o === null || o === void 0 ? void 0 : o.lastno, odst.znak, r.znak, privzeto, z.osnova];
                                const senca = (_e = (_d = lastnaSenca !== null && lastnaSenca !== void 0 ? lastnaSenca : r.odstavek) !== null && _d !== void 0 ? _d : slogi.privzetaSenca) !== null && _e !== void 0 ? _e : "brez";
                                const pod = t ? ozadjeCelice(t, r) : z.spodaj;
                                const ozadja = senca === "brez" ? pod : slogi.brezOpisa(o === null || o === void 0 ? void 0 : o.slog) ? [senca, ...pod] : [senca];
                                v = presodi(veriga, ozadja, velikost);
                                const prva = (k) => { var _a; return (_a = veriga.find((w) => (w === null || w === void 0 ? void 0 : w[k]) !== undefined)) === null || _a === void 0 ? void 0 : _a[k]; };
                                if (v === "vidno" && z.prozorna && senca === "brez" && ((_f = prva("barva")) !== null && _f !== void 0 ? _f : "auto") === "auto" && ((_g = prva("senca")) !== null && _g !== void 0 ? _g : "brez") === "brez")
                                    v = zdruzi(v, presodi([NESKRIT, { barva: "000000" }, ...veriga], ozadja, velikost));
                                if (v === "vidno" && !vKazalu() && ((_h = veriga.find((w) => { var _a; return ((_a = (w)) === null || _a === void 0 ? void 0 : _a.spletno) !== undefined; })) === null || _h === void 0 ? void 0 : _h.spletno))
                                    v = "dvom";
                                const b14 = (_j = veriga.find((w) => (w === null || w === void 0 ? void 0 : w.barva14) !== undefined)) === null || _j === void 0 ? void 0 : _j.barva14;
                                if (b14 !== undefined)
                                    v = zdruzi(v, b14 === "brez" ? (((_k = veriga.find((w) => (w === null || w === void 0 ? void 0 : w.okras) !== undefined)) === null || _k === void 0 ? void 0 : _k.okras) ? "dvom" : "skrito") : presodi([NESKRIT, { barva: b14 }, ...veriga], ozadja, velikost));
                                if (v === "skrito" && z.negotova && senca === "brez")
                                    v = presodi(veriga, ["?"], velikost);
                                if (s === "dvom" && v === "vidno")
                                    v = "dvom";
                            }
                            izid = zdruzi(izid, v);
                        }
                const ok = okolica();
                const v = ok === "skrito" ? ok : ok === "dvom" && izid === "vidno" ? ok : (izid !== null && izid !== void 0 ? izid : "vidno");
                return { v, videz: (k) => { var _a; return (_a = [l, dodatno, znaki[0], o === null || o === void 0 ? void 0 : o.lastno, odst.znak, razl[0].znak, slogi.privzeto].find((w) => (w === null || w === void 0 ? void 0 : w[k]) !== undefined)) === null || _a === void 0 ? void 0 : _a[k]; } };
            };
            const seznami = new Map();
            const seznam = (numId) => {
                var _a, _b, _c, _d, _e, _f;
                if (!seznami.has(numId)) {
                    const n = stevilcenje === null || stevilcenje === void 0 ? void 0 : stevilcenje.num.get(numId);
                    let kljuc = (_a = n === null || n === void 0 ? void 0 : n.abs) !== null && _a !== void 0 ? _a : "";
                    const videni = new Set();
                    for (let a = stevilcenje === null || stevilcenje === void 0 ? void 0 : stevilcenje.abstrakt.get(kljuc); (a === null || a === void 0 ? void 0 : a.povezava) !== undefined && !videni.has(kljuc); a = stevilcenje === null || stevilcenje === void 0 ? void 0 : stevilcenje.abstrakt.get(kljuc)) {
                        videni.add(kljuc);
                        const cilj = a.povezava;
                        kljuc = (_f = (_c = (_b = [...stevilcenje.abstrakt].find(([, y]) => y.slog === cilj)) === null || _b === void 0 ? void 0 : _b[0]) !== null && _c !== void 0 ? _c : (_e = stevilcenje.num.get((_d = slogi.seznam(cilj)) !== null && _d !== void 0 ? _d : "")) === null || _e === void 0 ? void 0 : _e.abs) !== null && _f !== void 0 ? _f : "";
                    }
                    const a = stevilcenje === null || stevilcenje === void 0 ? void 0 : stevilcenje.abstrakt.get(kljuc);
                    const ravni = (m) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((l) => {
                        const [osnova, prepis] = [a === null || a === void 0 ? void 0 : a.ravni.get(l), n === null || n === void 0 ? void 0 : n.ravni.get(l)];
                        if (!prepis || (m === 0 && !osnova))
                            return m === 0 && prepis ? undefined : osnova;
                        return m === 0 ? { ...osnova, ...prepis, pravno: osnova.pravno || !!prepis.pravno } : { ...BREZ_RAVNI, ...prepis };
                    });
                    seznami.set(numId, n && a ? { kljuc, ravni: [ravni(0), ravni(1)], prepisi: n.zacetki } : null);
                }
                return seznami.get(numId);
            };
            const mestoSeznama = (o, m) => {
                var _a, _b, _c;
                const odst = slogi.odstavek(o.slog);
                const numId = (_a = o.numId) !== null && _a !== void 0 ? _a : odst.numId;
                if (numId === undefined || numId === "0")
                    return null;
                const s = seznam(numId);
                const povezana = m === 1 && o.numId === undefined && o.ilvl === undefined ? [0, 1, 2, 3, 4, 5, 6, 7, 8].find((l) => { var _a; return odst.numSlog !== undefined && ((_a = s === null || s === void 0 ? void 0 : s.ravni[1][l]) === null || _a === void 0 ? void 0 : _a.slog) === odst.numSlog; }) : undefined;
                const r = povezana !== null && povezana !== void 0 ? povezana : Math.min(8, Math.max(0, Number((_c = (_b = o.ilvl) !== null && _b !== void 0 ? _b : (m === 0 || o.numId === undefined ? odst.ilvl : undefined)) !== null && _c !== void 0 ? _c : 0) || 0));
                return { numId, s, r, raven: s === null || s === void 0 ? void 0 : s.ravni[m][r] };
            };
            const stevci = new Map();
            const stevciSeznama = (kljuc) => {
                let st = stevci.get(kljuc);
                if (!st)
                    stevci.set(kljuc, (st = { zgodba: z, razlagi: [{ c: [], zaceti: new Set() }, { c: [], zaceti: new Set() }], zmeda: !!sled.vOpombah }));
                if (st.zgodba !== z)
                    st.zmeda = true;
                return st;
            };
            const stej = (m, mesto) => {
                var _a, _b, _c, _d;
                if (!(mesto === null || mesto === void 0 ? void 0 : mesto.s))
                    return [];
                const { numId, s, r } = mesto;
                const { c, zaceti } = stevciSeznama(s.kljuc).razlagi[m];
                const ravni = s.ravni[m];
                const zacetek = (l) => { var _a, _b, _c; return (_c = (_a = (m === 1 ? s.prepisi.get(l) : undefined)) !== null && _a !== void 0 ? _a : (_b = ravni[l]) === null || _b === void 0 ? void 0 : _b.start) !== null && _c !== void 0 ? _c : 0; };
                const [kljuc, prepis] = [`${numId}:${r}`, s.prepisi.get(r)];
                c[r] = prepis !== undefined && !zaceti.has(kljuc) ? prepis : c[r] === undefined ? zacetek(r) : c[r] + 1;
                zaceti.add(kljuc);
                if (m === 0)
                    for (let l = 0; l < r; l++)
                        (_a = c[l]) !== null && _a !== void 0 ? _a : (c[l] = (_c = (_b = ravni[l]) === null || _b === void 0 ? void 0 : _b.start) !== null && _c !== void 0 ? _c : 0);
                for (let l = r + 1; l < 9; l++) {
                    const znova = (_d = ravni[l]) === null || _d === void 0 ? void 0 : _d.znova;
                    if (m === 0 || znova === undefined || znova > l || r < znova)
                        c[l] = undefined;
                }
                return ravni.slice(0, r + 1).map((u, l) => {
                    var _a;
                    const n = c[l];
                    if (!u || n === undefined || u.oblika === "bullet")
                        return null;
                    const nicla = m === 0 && u.oblika === "decimalZero";
                    return stevilkaSeznama(n, nicla ? (n ? u.oblika : "decimal") : ((_a = ravni[r]) === null || _a === void 0 ? void 0 : _a.pravno) && u.oblika !== "none" ? "decimal" : u.oblika, u.zapis);
                });
            };
            const porabiZacetek = (o) => {
                const y = mestoSeznama(o, 0);
                if (y === null || y === void 0 ? void 0 : y.s)
                    stevciSeznama(y.s.kljuc).razlagi[0].zaceti.add(`${y.numId}:${y.r}`);
            };
            const oznakaSeznama = (o) => {
                var _a, _b, _c, _d, _e, _f, _g;
                const [a, b] = [mestoSeznama((_a = o.skritPred) !== null && _a !== void 0 ? _a : o, 0), mestoSeznama(o, 1)];
                if (!a && !b)
                    return null;
                const [zapisA, zapisB] = [(_c = (_b = o.skritPred) === null || _b === void 0 ? void 0 : _b.zapis) !== null && _c !== void 0 ? _c : stej(0, a), stej(1, b)];
                if (o.skritPred)
                    porabiZacetek(o);
                const manjka = (a !== null && !a.raven) || (b !== null && !b.raven);
                const raven = (_d = b === null || b === void 0 ? void 0 : b.raven) !== null && _d !== void 0 ? _d : a === null || a === void 0 ? void 0 : a.raven;
                if (!manjka && [a, b].every((y) => { var _a; return !y || ((_a = y.raven) === null || _a === void 0 ? void 0 : _a.oblika) === "bullet"; })) {
                    if (!b)
                        return null;
                    const znak = raven.besedilo.trim();
                    return { besedilo: znak || !raven.besedilo ? "\u2022" : "", neznano: [...znak].length > 1, raven };
                }
                const razlicna = ((_e = a === null || a === void 0 ? void 0 : a.raven) === null || _e === void 0 ? void 0 : _e.besedilo) !== ((_f = b === null || b === void 0 ? void 0 : b.raven) === null || _f === void 0 ? void 0 : _f.besedilo);
                let neznano = manjka || (razlicna && [a, b].some((y) => { var _a, _b; return /%[1-9]/.test((_b = (_a = y === null || y === void 0 ? void 0 : y.raven) === null || _a === void 0 ? void 0 : _a.besedilo) !== null && _b !== void 0 ? _b : ""); }));
                const zmeda = [a, b].some((y) => (y === null || y === void 0 ? void 0 : y.s) && stevciSeznama(y.s.kljuc).zmeda);
                const besedilo = ((_g = raven === null || raven === void 0 ? void 0 : raven.besedilo) !== null && _g !== void 0 ? _g : "").replace(/%([1-9])/g, (_, k) => {
                    const [x, y] = [zapisA[Number(k) - 1], zapisB[Number(k) - 1]];
                    const brezLastne = (raven === null || raven === void 0 ? void 0 : raven.oblika) === "none" && Number(k) - 1 !== (b !== null && b !== void 0 ? b : a).r;
                    if (typeof x === "string" && x === y && !razlicna && !zmeda && !brezLastne)
                        return x;
                    neznano = true;
                    return "?";
                });
                return { besedilo, neznano, raven };
            };
            const ostevilci = (o) => {
                var _a, _b, _c, _d, _e;
                if (o.ostevilcen)
                    return;
                o.ostevilcen = true;
                if (o.nadaljevanje !== undefined) {
                    if (![o.nadaljevanje, "", "0"].includes((_b = (_a = o.numId) !== null && _a !== void 0 ? _a : slogi.odstavek(o.slog).numId) !== null && _b !== void 0 ? _b : ""))
                        z.oznake.neprebrano = true;
                    return porabiZacetek(o);
                }
                const n = oznakaSeznama(o);
                if (!n)
                    return;
                if (n.neznano)
                    z.oznake.neprebrano = true;
                if (!n.besedilo)
                    return;
                const { v } = vidnostVerige({ ...(_c = n.raven) === null || _c === void 0 ? void 0 : _c.videz, skrit: false }, undefined, { ...o.konec, skrit: false });
                const stevilka = /[\p{L}\p{N}]/u.test(n.besedilo);
                if (v === "skrito")
                    return void (stevilka && (z.oznake.skrito = true));
                if (stevilka && (v === "dvom" || ((_d = n.raven) === null || _d === void 0 ? void 0 : _d.videz.skrit) || (((_e = n.raven) === null || _e === void 0 ? void 0 : _e.desno) && n.besedilo.length > 12)))
                    z.oznake.pregled = true;
                izhod(`${n.besedilo} `, true);
            };
            const izpisi = (s) => {
                if (!s)
                    return;
                const o = z.odstavki[z.odstavki.length - 1];
                if (o && !vKodi())
                    ostevilci(o), (o.izpisano = true);
                izhod(s);
            };
            const konecOdstavka = () => {
                const o = z.odstavki[z.odstavki.length - 1];
                if (!o)
                    return;
                const prazen = !o.izpisano;
                const t = z.tabele[z.tabele.length - 1];
                postaviOdstavek(o);
                const skritKonec = skritost(o.konec.skrit, undefined, slogi.odstavek(o.slog).znak.skrit, razlicice(t)[0].znak.skrit) === "skrito";
                if (o.brisan)
                    z.oznake.neprebrano = true;
                if (o.brisan && prazen) {
                    if (o.nadaljevanje !== undefined || o.skritPred)
                        porabiZacetek(o);
                    else
                        stej(0, mestoSeznama(o, 0));
                }
                else if (skritKonec) {
                    if (!prazen)
                        return void (z.nadaljuj = z.odstavki.pop());
                    if (o.skritPred)
                        (z.skritPred = o.skritPred), porabiZacetek(o);
                    else if (o.imaSkrito)
                        z.skritPred = { ...o, zapis: stej(0, mestoSeznama(o, 0)) };
                }
                else {
                    ostevilci(o);
                    izhod(prelom());
                }
                z.odstavki.pop();
                for (const p of o.polja)
                    izhod(celic ? `${p.replace(/\s*\n\s*/g, " ")} ` : `${p}\n`, true);
            };
            const prostor = () => {
                for (let i = z.tabele.length - 1; i >= 0; i--)
                    if (z.tabele[i].celica)
                        return z.tabele[i].celica.prostor;
                return z.prostor;
            };
            const zamikiOdstavka = (o) => {
                var _a, _b;
                const slog = zdruziZamik(slogi.privzetZamik, slogi.odstavek(o.slog).zamik);
                const raven = (_b = (_a = mestoSeznama(o, 1)) === null || _a === void 0 ? void 0 : _a.raven) === null || _b === void 0 ? void 0 : _b.zamik;
                o.mera.stevilka = raven !== undefined;
                const vse = [zdruziZamik(slog, raven), ...(raven && slog && o.numId === undefined ? [zdruziZamik(raven, slog)] : [])];
                return vse.map((q) => { var _a; return (_a = zdruziZamik(q, o.zamik)) !== null && _a !== void 0 ? _a : o.zamik; });
            };
            const postaviOdstavek = (o) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
                const t = z.tabele[z.tabele.length - 1];
                const [p, q, m] = [prostor(), zamikiOdstavka(o), o.mera];
                const naStrani = z.vrsta !== "polje" && !t;
                if (naStrani && ((_a = o.novaStran) !== null && _a !== void 0 ? _a : slogi.odstavek(o.slog).novaStran) && p.y > 0)
                    novaStran();
                const [vrstica, pt] = [(_c = (_b = o.lastno.vrstica) !== null && _b !== void 0 ? _b : slogi.odstavek(o.slog).znak.vrstica) !== null && _c !== void 0 ? _c : slogi.privzeto.vrstica, (_e = (_d = o.konec.pt) !== null && _d !== void 0 ? _d : slogi.odstavek(o.slog).znak.pt) !== null && _e !== void 0 ? _e : slogi.privzeto.pt];
                const [y0, y1] = post.dodajOdstavek(p, m, q[0], vrstica, pt);
                if (!o.okvir)
                    z.okvir = undefined;
                else if (((_f = z.okvir) === null || _f === void 0 ? void 0 : _f.kljuc) !== o.okvir.kljuc)
                    z.okvir = { kljuc: o.okvir.kljuc, prostor: { y: 0, sirina: o.okvir.sirina } };
                const h = z.okvir ? post.dodajOdstavek(z.okvir.prostor, m, {})[1] : 0;
                if (!m.pt)
                    return;
                for (const y of q) {
                    if (!naStrani && post.cezRobProstora(t && p.sirina ? { ...p, sirina: p.sirina - Math.max(0, robova(t) - 10.8) } : p, y, m))
                        z.oznake.pregled = true;
                    if (naStrani)
                        post.naStran(rob, y, m);
                    if (post.nenavaden(y, vrstica, pt))
                        z.oznake.pregled = true;
                }
                if (((_g = t === null || t === void 0 ? void 0 : t.celica) === null || _g === void 0 ? void 0 : _g.brezPreloma) && t.stalna && p.sirina !== undefined && m.sirina > 1.3 * p.sirina + 6)
                    z.oznake.pregled = true;
                if (o.okvir) {
                    const { sirina, visina: v, tocna, lik } = o.okvir;
                    if (tocna && post.pretesno(z.okvir.prostor, v))
                        z.oznake.pregled = true;
                    rob.liki.push({ ...lik, sirina: sirina !== null && sirina !== void 0 ? sirina : 100, visina: tocna ? v : h, sidro: z.prostor.y, stran: visine.length, besedilo: true, vsebina: h });
                }
                else if (z.vrsta !== "polje") {
                    const vrh = t ? z.tabele.slice(0, -1).reduce((a, y) => { var _a, _b; return a + ((_b = (_a = y.celica) === null || _a === void 0 ? void 0 : _a.prostor.y) !== null && _b !== void 0 ? _b : 0); }, z.prostor.y) : 0;
                    const x0 = Math.max(0, (_h = q[0].levo) !== null && _h !== void 0 ? _h : 0);
                    (_k = (t ? (_j = t.celica) === null || _j === void 0 ? void 0 : _j.pasovi : rob.vrstice)) === null || _k === void 0 ? void 0 : _k.push({ stran: visine.length, y0: vrh + y0, y1: vrh + y1, x0, x1: x0 + m.sirina });
                }
            };
            const novaStran = () => {
                sled.polja.prelomov++;
                visine.push(z.prostor.y);
                z.prostor.y = z.prostor.po = 0;
            };
            const vsota = (y) => y.reduce((a, b) => a + b, 0);
            const SIRINA_POLJA = 480;
            const zacetekCelice = (t) => (t.stolpci.length && !t.poravnava ? t.zamik + vsota(t.stolpci.slice(0, t.mreza)) * merilo(t) : undefined);
            const koncajNadaljevanje = () => {
                z.skritPred = null;
                if (!z.nadaljuj)
                    return;
                z.odstavki.push({ ...z.nadaljuj, konec: { skrit: false }, brisan: false, mera: novaMera() });
                z.nadaljuj = null;
                konecOdstavka();
            };
            const novaMera = () => ({ sirina: 0, pt: 0, prelomov: 0 });
            const konecTeka = (t) => {
                var _a;
                if (!t.deli.length && !t.polja.length && !t.neprebrano && !t.strani)
                    return;
                const { v, videz } = vidnostVerige(t.l, t.slog);
                const m = (_a = z.odstavki[z.odstavki.length - 1]) === null || _a === void 0 ? void 0 : _a.mera;
                if (m && v !== "skrito" && !vKodi()) {
                    m.prelomov += t.prelomov;
                    for (; t.strani > 0 && z.vrsta === "telo" && !z.tabele.length; t.strani--)
                        z.prostor.y += m.sirina / 40, novaStran();
                }
                const sidro = () => {
                    var _a;
                    const odst = slogi.odstavek((_a = z.odstavki[z.odstavki.length - 1]) === null || _a === void 0 ? void 0 : _a.slog).znak.skrit;
                    const moznosti = razlicice(z.tabele[z.tabele.length - 1]).map((r) => { var _a; return skritost(t.l.skrit, (_a = slogi.znak(t.slog)) === null || _a === void 0 ? void 0 : _a.skrit, odst, r.znak.skrit); });
                    return okolica() === "skrito" ? "skrito" : moznosti.reduce((a, b) => zdruzi(a, b));
                };
                let kos = "";
                for (const d of t.deli) {
                    if (typeof d === "string")
                        kos += d;
                    else
                        razreziKos(t, kos, v, videz), (kos = ""), vstaviOpombo(d.opomba, sidro(), v);
                }
                razreziKos(t, kos, v, videz);
                if (!t.polja.length)
                    return;
                const s = sidro();
                if (s !== "skrito")
                    for (const p of t.polja)
                        pripniPolje(p, s);
                else if (t.polja.some((p) => p.besedilo || p.oznake.skrito || p.oznake.neprebrano))
                    z.oznake.skrito = true;
            };
            const vstaviOpombo = (id, sidro, znak) => {
                var _a, _b;
                const o = sled.opombe.get(id);
                if (!o)
                    return;
                o.rabljena = true;
                const besedilo = o.besedilo.replace(/\s*\n\s*/g, " ").trim();
                if (sidro === "skrito")
                    return void ((_a = z.oznake).skrito || (_a.skrito = besedilo !== "" || o.oznake.skrito || !!o.oznake.neprebrano));
                (_b = z.oznake).skrito || (_b.skrito = o.oznake.skrito);
                if (o.oznake.neprebrano)
                    z.oznake.neprebrano = true;
                if (o.oznake.pregled || (besedilo && (sidro === "dvom" || znak !== "vidno")))
                    z.oznake.pregled = true;
                if (besedilo)
                    vZunanjiTek(` [opomba: ${besedilo}]`);
            };
            const vZunanjiTek = (s) => {
                const zunanji = z.teki[z.teki.length - 1];
                if (zunanji)
                    zunanji.deli.push(s);
                else
                    izpisi(s);
            };
            const razreziKos = (t, kos, v, videz) => {
                const kosi = poPisavi(kos);
                if (kosi.length === 1 && kosi[0][1] !== "ptC" && !t.l.desno)
                    return konecKosa(t, kos, v, videz);
                const c = vidnostVerige(t.l, t.slog, undefined, "ptC").v;
                for (const [s, pisava] of kosi)
                    konecKosa(t, s, pisava === "ptC" ? c : t.l.desno ? zdruzi(v, c) : v, videz);
                if (!kos)
                    konecKosa(t, kos, v, videz);
            };
            const konecKosa = (t, besedilo, v, videz) => {
                var _a, _b, _c;
                if (v === "skrito") {
                    if (besedilo.trim() || t.neprebrano)
                        z.oznake.skrito = true;
                    const o = z.odstavki[z.odstavki.length - 1];
                    if (o && besedilo)
                        o.imaSkrito = true;
                }
                else {
                    const s = izSimbolov(besedilo, (_a = videz("pisava")) !== null && _a !== void 0 ? _a : "");
                    besedilo = s.besedilo;
                    if (s.neprebrano || t.neprebrano)
                        z.oznake.neprebrano = true;
                    if (v === "dvom" && (besedilo.trim() || t.neprebrano))
                        z.oznake.pregled = true;
                    const lega = (_b = videz("lega")) !== null && _b !== void 0 ? _b : 0;
                    if (/^\d/.test(besedilo) && /\d/.test(z.zadnji) && lega !== z.lega)
                        besedilo = `${lega > 0 ? "^" : lega < 0 ? "_" : " "}${besedilo}`;
                    if (besedilo)
                        z.lega = lega;
                    const m = (_c = z.odstavki[z.odstavki.length - 1]) === null || _c === void 0 ? void 0 : _c.mera;
                    if (m && besedilo && !vKodi()) {
                        post.dodajBesedilo(m, besedilo, { pt: videz("pt"), sirina: videz("sirina"), razmik: videz("razmik"), pisava: videz("pisava") });
                    }
                    vZunanjiTek(besedilo);
                }
            };
            const pripniPolje = (p, sidro) => {
                if (p.oznake.skrito)
                    z.oznake.skrito = true;
                if (p.oznake.neprebrano)
                    z.oznake.neprebrano = true;
                if (p.oznake.pregled || (sidro === "dvom" && p.besedilo))
                    z.oznake.pregled = true;
                const o = z.odstavki[z.odstavki.length - 1];
                if (!p.besedilo)
                    return;
                if (vKodi())
                    return void (z.oznake.skrito = true);
                if (o)
                    o.polja.push(p.besedilo);
                else
                    izhod(`${p.besedilo}${prelom()}`);
            };
            const novTek = () => ({ l: {}, deli: [], polja: [], neprebrano: false, prelomov: 0, strani: 0 });
            const izprazni = (t) => {
                if (!t)
                    return;
                konecTeka(t);
                Object.assign(t, { ...novTek(), l: t.l, slog: t.slog });
            };
            const vKodi = () => z.kode.some((k) => !k.izid);
            const vKazalu = () => z.kode.some((k) => /^\s*(?:TOC|INDEX|TOA)\b/i.test(k.ukaz));
            const zacniIzid = (k) => {
                var _a;
                k.izid = true;
                k.vrsta = svet.vrstaPolja("docx", k.ukaz);
                if (k.zaklenjeno && k.vrsta === "samodejni datum")
                    k.vrsta = "datum";
                else if (k.vrsta === "drugje" && /\\p\b/i.test(k.ukaz))
                    k.vrsta = "smer";
                k.ulov = undefined;
                if (k.vrsta === "*" && k.prikaz === undefined)
                    return;
                const [o, t] = [z.odstavki[z.odstavki.length - 1], z.teki[z.teki.length - 1]];
                if (o && !o.ostevilcen && !vKodi() && vidnostVerige((_a = t === null || t === void 0 ? void 0 : t.l) !== null && _a !== void 0 ? _a : {}, t === null || t === void 0 ? void 0 : t.slog).v !== "skrito")
                    ostevilci(o);
                k.ulov = [];
            };
            const zavrziKodo = (k) => {
                var _a;
                if ((_a = k.ulov) === null || _a === void 0 ? void 0 : _a.join("").trim())
                    z.oznake.skrito = true;
                k.ulov = undefined;
            };
            const konecPolja = (k, t) => {
                var _a, _b, _c, _d;
                if (k.prikaz !== undefined) {
                    if (![undefined, "", k.prikaz].includes((_a = k.ulov) === null || _a === void 0 ? void 0 : _a.join("").trim()))
                        z.oznake.skrito = true;
                    return void (t === null || t === void 0 ? void 0 : t.deli.push(k.prikaz));
                }
                if (!k.izid) {
                    zavrziKodo(k);
                    if (svet.vrstaPolja("docx", k.ukaz) === "koda")
                        return void (t === null || t === void 0 ? void 0 : t.deli.push((_c = (_b = /^\s*\S+\s+\S+\s+(.*?)\s*$/s.exec(k.ukaz)) === null || _b === void 0 ? void 0 : _b[1]) !== null && _c !== void 0 ? _c : ""));
                    if (!POLJA_BREZ_VSEBINE.test(k.ukaz))
                        t ? (t.neprebrano = true) : (z.oznake.neprebrano = true);
                    return;
                }
                if (!k.ulov)
                    return;
                const s = k.ulov.join("");
                const izid = svet.presodiPolje(k.vrsta, s, { lastnost: sled.lastnost, datoteka: sled.ime, polja: sled.polja, stevec: k.vrsta === "stevec" ? stevecSeq(k.ukaz) : undefined });
                if (izid === "skrito")
                    return void (z.oznake.skrito = true);
                if (izid === "dvom")
                    z.oznake.pregled = true;
                else if (izid === "drugje")
                    sled.polja.sklici.push({ besedilo: s, cilj: (_d = /^\s*REF\s+"?([^\s"\\]+)"?(?![^]*\\[nrwtfd]\b)/i.exec(k.ukaz)) === null || _d === void 0 ? void 0 : _d[1].toLowerCase() });
                izhod(izid === "datum" ? `${s.trimEnd()} [samodejni datum]${s.slice(s.trimEnd().length)}` : s);
            };
            const stevecSeq = (ukaz) => {
                var _a, _b;
                const [, ime = "", ostalo = ""] = (_a = /^\s*SEQ\s+("[^"]*"|[^\s\\]+)([^]*)$/i.exec(ukaz)) !== null && _a !== void 0 ? _a : [];
                const [znova, zaznamek] = [(_b = /\\r\s*"?(\d+)/i.exec(ostalo)) === null || _b === void 0 ? void 0 : _b[1], /^\s*"?[^\s"\\]/.test(ostalo)];
                return stevecPolja(ime.toLowerCase(), (prej) => (znova !== undefined ? [Number(znova), Number(znova)] : /\\c\b/i.test(ostalo) ? [prej, prej] : [/\\s\b/i.test(ostalo) || zaznamek ? 1 : prej + 1, prej + 1]));
            };
            const koncajPolja = () => {
                while (z.kode.length) {
                    const k = z.kode.pop();
                    z.oznake.pregled = true;
                    if (k.ulov)
                        izhod(k.ulov.join(""));
                }
            };
            const konecVezave = ({ vrednost, kontrola }, ulov) => {
                var _a, _b, _c;
                const cisto = (s) => s.replace(/\s+/g, " ").trim();
                const [shranjeno, vezano] = [cisto(ulov), cisto(vrednost !== null && vrednost !== void 0 ? vrednost : "")];
                const prikaz = cisto((_a = kontrola.izbire.get(vezano)) !== null && _a !== void 0 ? _a : vezano);
                const datum = kontrola.datum && /^\d{4}-\d\d-\d\d/.test(vezano) ? vezano.slice(0, 10).split("-").map(Number) : undefined;
                const mesto = shranjeno.indexOf(prikaz);
                const enako = datum
                    ? svet.jeDatum(shranjeno) && [datum[2], datum[0] % 100].every((n) => { var _a; return ((_a = shranjeno.match(/\d+/g)) !== null && _a !== void 0 ? _a : []).some((d) => Number(d) % 100 === n); })
                    : vrednost !== null && (kontrola.potrditev || (mesto >= 0 && /^[\s|\u2022]*(?:[\divxlc]+[.)]\s*)*$/i.test(shranjeno.slice(0, mesto)) && /^[\s|]*$/.test(shranjeno.slice(mesto + prikaz.length))));
                if (enako || !vezano)
                    return izhod(ulov);
                z.oznake.pregled = true;
                izhod(vrednost === null ? ulov : prikaz + ((_c = (_b = /\s*$/.exec(ulov)) === null || _b === void 0 ? void 0 : _b[0]) !== null && _c !== void 0 ? _c : ""));
            };
            const oznaciNeprebrano = () => {
                const t = z.teki[z.teki.length - 1];
                if (t)
                    t.neprebrano = true;
                else
                    z.oznake.neprebrano = true;
            };
            const konecOdseka = () => {
                sled.polja.prelomov++;
                const s = { ...post.A4, ...stran };
                const vrsta = Math.max(1, s.visina - Math.abs(s.zgoraj) - Math.abs(s.spodaj));
                if ((rob.vrstice.length || rob.liki.length) && (s.levo < 0 || s.desno < 0 || post.presodiStran(rob, s)))
                    sled.pregled = true;
                const { stevilo, razmik, sirine } = stolpci;
                const polje = s.sirina - s.levo - s.desno;
                const stolpec = sirine.length ? post.najozjiStolpec(polje, sirine.map(([w, r], i) => { var _a, _b, _c, _d; return [w + (((_b = (_a = sirine[i - 1]) === null || _a === void 0 ? void 0 : _a[1]) !== null && _b !== void 0 ? _b : 0) + (sirine[i + 1] ? r : 0)) / 2, (((_d = (_c = sirine[i - 1]) === null || _c === void 0 ? void 0 : _c[1]) !== null && _d !== void 0 ? _d : 0) + (sirine[i + 1] ? r : 0)) / 2]; })) : (polje - (stevilo - 1) * razmik) / stevilo;
                if (rob.vrstice.length && (sirine.length > 1 || stevilo > 1) && (stolpec < post.OZEK || Math.max(rob.zacetek, rob.tab, rob.konec - 9) > stolpec - 3 || post.cezRob(rob, stolpec, 12, -3)))
                    sled.pregled = true;
                const nova = !odsekov++ || !/^(?:continuous|nextColumn)$/.test(vrstaOdseka);
                const strani = [...visine, zgodbe[0].prostor.y].reduce((n, y) => n + Math.floor((0.9 * y * Math.min(1, 480 / Math.max(480, s.sirina - s.levo - s.desno))) / vrsta), visine.length + (nova ? 1 : 0));
                const lihaPrva = odsekov === 1 || vrstaOdseka === "oddPage";
                for (const g of odsek) {
                    velja.set(`${g.tip}:${g.vrsta}`, g.id);
                    if (!sled.glave.has(g.id))
                        sled.glave.set(g.id, { tip: g.tip, vidna: "skrito", stran: s });
                }
                const potrebno = sled.sodeStrani ? (prvaStran ? 3 : lihaPrva ? 1 : 2) : prvaStran ? 2 : 1;
                for (const [k, id] of velja) {
                    const g = sled.glave.get(id);
                    const v = k.endsWith(":first") ? (!prvaStran ? "skrito" : nova ? "vidno" : "dvom") : k.endsWith(":even") ? (!sled.sodeStrani ? "skrito" : strani >= 2 ? "vidno" : "dvom") : strani >= potrebno ? "vidno" : "dvom";
                    if (v === "vidno" || g.vidna === "skrito")
                        (g.vidna = v), (g.stran = s);
                }
                (odsek = []), (prvaStran = false), (vrstaOdseka = "nextPage"), (stran = { ...stran }), (stolpci = { stevilo: 1, razmik: 36, sirine: [] }), (rob = post.novRob()), (visine = []), (zgodbe[0].prostor.y = zgodbe[0].prostor.po = 0);
            };
            const slogVml = (o) => { var _a; return new Map(((_a = atribut(o.notr, "style")) !== null && _a !== void 0 ? _a : "").split(";").flatMap((d) => (d.includes(":") ? [[d.slice(0, d.indexOf(":")).trim().toLowerCase(), d.slice(d.indexOf(":") + 1).trim().toLowerCase()]] : []))); };
            const odpriLik = (y, lik = {}) => {
                const t = z.tabele[z.tabele.length - 1];
                z.liki.push({ vrstici: false, brezOvijanja: false, spredaj: true, neprosojen: false, neznan: false, os: "x", mere: {}, polja: [], skupine: [], otroci: [], skrcen: { sirina: 1, visina: 1 }, ...y, lik: { x: (t && zacetekCelice(t)) || 0, xOd: "rob", y: 0, yOd: "odstavek", sirina: 0, visina: 0, sidro: z.prostor.y, stran: visine.length, besedilo: false, pokriva: false, z: ++likov, ...lik } });
            };
            const zapriLik = () => {
                var _a, _b, _c, _d;
                const l = z.liki.pop();
                if (!l)
                    return;
                for (const [i, a] of l.otroci.entries()) {
                    const zunaj = a.x + a.sirina < 6 || a.y + a.visina < 6 || a.x > l.lik.sirina - 6 || a.y > l.lik.visina - 6;
                    const pokrit = l.otroci.slice(i + 1).some((b) => b.neprosojen && Math.min(a.x + a.sirina, b.x + b.sirina) - Math.max(a.x, b.x) > 0.3 * a.sirina && Math.min(a.y + a.visina, b.y + b.visina) - Math.max(a.y, b.y) > 0.3 * a.visina);
                    if (a.besedilo && (zunaj || pokrit))
                        l.neznan = true;
                }
                const { skrcen } = l;
                for (const { polje, prostor: p, visina, robX, robY, raste, navpicno, brezPreloma, stolpcev = 1, razmik = 0 } of l.polja) {
                    if (!polje.besedilo)
                        continue;
                    l.lik.besedilo = true;
                    const mere = [p.sirina === undefined ? undefined : (p.sirina + 14.4) * skrcen.sirina - robX, visina === undefined ? undefined : visina * skrcen.visina - robY];
                    const [w, h] = navpicno ? mere.reverse() : mere;
                    const stolpec = w === undefined ? undefined : (w - (stolpcev - 1) * razmik) / stolpcev;
                    l.lik.vsebina = Math.max((_a = l.lik.vsebina) !== null && _a !== void 0 ? _a : 0, (_b = p.vsebina) !== null && _b !== void 0 ? _b : 0);
                    const tesno = (visina) => post.pretesno(post.naSirino(p, brezPreloma ? 1e5 : stolpec), visina * stolpcev) || (navpicno && w !== undefined && post.navpicnoTesno({ ...p, sirina: visina }, w));
                    if (l.neznan || (stolpec !== undefined && stolpec < 5) || (!raste && h !== undefined && tesno(h)))
                        polje.oznake.pregled = true;
                }
                if (l.vrstici) {
                    const m = (_c = z.odstavki[z.odstavki.length - 1]) === null || _c === void 0 ? void 0 : _c.mera;
                    if (m)
                        m.visoko = Math.max((_d = m.visoko) !== null && _d !== void 0 ? _d : 0, l.lik.visina + (l.ucinek || 0));
                    return;
                }
                if (l.spredaj && (l.neprosojen || l.neznan) && l.lik.sirina > 12 && l.lik.visina > 4)
                    l.lik.pokriva = l.brezOvijanja || "like";
                if (z.vrsta !== "polje" && (l.lik.besedilo || l.lik.pokriva))
                    rob.liki.push(l.lik);
            };
            const vSkupiniNad = (g, x, y, sirina, visina) => ({ x: g.x + (x - g.odX) * g.mx, y: g.y + (y - g.odY) * g.my, sirina: sirina * g.mx, visina: visina * g.my, besedilo: false, neprosojen: false });
            const vSkupini = (l, x, y, sirina, visina) => { var _a; return vSkupiniNad((_a = l.skupine[l.skupine.length - 1]) !== null && _a !== void 0 ? _a : { odX: 0, odY: 0, x: 0, y: 0, mx: 1, my: 1 }, x, y, sirina, visina); };
            const oznaciNeznano = (o, sklad) => {
                var _a;
                var _b;
                if (jeStara(sklad))
                    return;
                const koren = zona ? sklad[zona - 1] : o.ime;
                const [stars, tek, odst, t, lik] = [sklad[(zona || sklad.length + 1) - 2], z.teki[z.teki.length - 1], z.odstavki[z.odstavki.length - 1], z.tabele[z.tabele.length - 1], z.liki[z.liki.length - 1]];
                if (DRUGJE.has(koren) || koren === "w:del" || koren === "w:moveFrom")
                    return;
                if (koren === "w:rPr" && (stars === "w:r" || stars === "m:r") && tek)
                    tek.l.dvom = true;
                else if (koren === "w:pPr" && odst && !sklad.includes("w:sectPr"))
                    (sklad.includes("w:rPr") ? odst.konec : odst.lastno).dvom = true;
                else if ((koren === "w:tblPr" || koren === "w:tblGrid") && t)
                    t.dvom = true;
                else if ((koren === "w:trPr" || koren === "w:tblPrEx") && t)
                    t.vrsticaDvom = true;
                else if (koren === "w:tcPr" && (t === null || t === void 0 ? void 0 : t.celica))
                    (_a = (_b = t.celica).skrita) !== null && _a !== void 0 ? _a : (_b.skrita = "dvom");
                else if (lik) {
                    lik.neznan = true;
                    if (o.ime === "wp:extent" || o.ime === "wp:effectExtent")
                        z.oznake.pregled = true;
                }
                else
                    z.oznake.pregled = true;
            };
            const samostojni = (o, stars) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _s, _t, _u, _v, _w;
                const tek = z.teki[z.teki.length - 1];
                if (DRUGJE.has(o.ime))
                    return sled.polja.prelomov++, oznaciNeprebrano();
                if (o.ime === "w:bookmarkStart")
                    return zaznamki.zacni((_a = atribut(o.notr, "w:id")) !== null && _a !== void 0 ? _a : "", ((_b = atribut(o.notr, "w:name")) !== null && _b !== void 0 ? _b : "").toLowerCase(), zgodbe.length * 1000 + lovec());
                if (o.ime === "w:bookmarkEnd")
                    return zaznamki.koncaj((_c = atribut(o.notr, "w:id")) !== null && _c !== void 0 ? _c : "");
                const lik = z.liki[z.liki.length - 1];
                if (o.ime === "pic:pic" || o.ime === "v:imagedata") {
                    sled.slika = true;
                    sled.polja.prelomov++;
                    if (lik && !lik.skupine.length)
                        lik.neprosojen = true;
                }
                if (stars === "w:r" && tek) {
                    if (o.ime === "w:tab" || o.ime === "w:ptab")
                        tek.deli.push("\t");
                    else if (o.ime === "w:br" || o.ime === "w:cr")
                        tek.deli.push(prelom()), atribut(o.notr, "w:type") === "page" ? tek.strani++ : tek.prelomov++;
                    else if (o.ime === "w:noBreakHyphen")
                        tek.deli.push("-");
                    else if (o.ime === "w:sym") {
                        const k = parseInt((_d = atribut(o.notr, "w:char")) !== null && _d !== void 0 ? _d : "", 16);
                        const znak = k > 0x1f && k <= 0x10ffff && !(k >= 0xd800 && k <= 0xdfff) ? izSimbolov(String.fromCodePoint(k), ((_e = atribut(o.notr, "w:font")) !== null && _e !== void 0 ? _e : "").toLowerCase()) : { besedilo: "", neprebrano: true };
                        tek.deli.push(znak.besedilo);
                        if (znak.neprebrano)
                            tek.neprebrano = true;
                    }
                    else if (o.ime === "w:footnoteReference" || o.ime === "w:endnoteReference")
                        tek.deli.push({ opomba: `${o.ime.slice(0, -9)}:${atribut(o.notr, "w:id")}` });
                    else if (o.ime === "w:fldChar") {
                        izprazni(tek);
                        const vrsta = atribut(o.notr, "w:fldCharType");
                        const k = z.kode[z.kode.length - 1];
                        if (vrsta === "begin")
                            z.kode.push({ ukaz: "", izid: false, zaklenjeno: atribut(o.notr, "w:fldLock") !== undefined && vklopljeno(o.notr, "w:fldLock"), vrsta: "", ulov: [] });
                        else if (vrsta === "separate" && k && !k.izid)
                            zavrziKodo(k), zacniIzid(k);
                        else if (vrsta === "end" && k && !k.vezava)
                            z.kode.pop(), konecPolja(k, tek);
                    }
                }
                else if (o.ime === "w:fldSimple")
                    !POLJA_BREZ_VSEBINE.test((_f = atribut(o.notr, "w:instr")) !== null && _f !== void 0 ? _f : "") && oznaciNeprebrano();
                else if (o.ime === "w:background" && sled.prikaziOzadje) {
                    const b = o.prazna ? barvaZnaka(o, "w:color", tema) : "?";
                    zgodbe[0].spodaj = sled.ozadje = [b.replace("auto", "ffffff")];
                }
                else if ((o.ime === "wp:docPr" || o.ime === "wps:cNvPr") && /^(1|true)$/.test((_g = atribut(o.notr, "hidden")) !== null && _g !== void 0 ? _g : ""))
                    risba.skrita = "dvom";
                else if (o.ime === "wp:extent" && lik) {
                    [lik.lik.sirina, lik.lik.visina] = [Number(atribut(o.notr, "cx")) / EMU, Number(atribut(o.notr, "cy")) / EMU];
                    if (!(lik.lik.sirina >= 2 && lik.lik.visina >= 2))
                        lik.neznan = true;
                }
                else if (o.ime === "wp:effectExtent" && lik)
                    lik.ucinek = (Number(atribut(o.notr, "t")) + Number(atribut(o.notr, "b"))) / EMU;
                else if ((o.ime === "wp14:sizeRelH" || o.ime === "wp14:sizeRelV") && lik)
                    (lik.os = o.ime.endsWith("H") ? "x" : "y"), (lik.odDeleza = atribut(o.notr, "relativeFrom"));
                else if (o.ime === "wp:wrapNone" && lik)
                    lik.brezOvijanja = true;
                else if (o.ime === "w10:wrap" && lik)
                    lik.brezOvijanja = ((_h = atribut(o.notr, "type")) !== null && _h !== void 0 ? _h : "none") === "none";
                else if ((o.ime === "wp:positionH" || o.ime === "wp:positionV") && lik) {
                    const od = (_j = atribut(o.notr, "relativeFrom")) !== null && _j !== void 0 ? _j : "";
                    lik.os = o.ime === "wp:positionH" ? "x" : "y";
                    lik.lik[lik.os === "x" ? "xOd" : "yOd"] = izhodisce(od, lik.os);
                }
                else if (o.ime === "wps:bodyPr" && lik && lik.polja.length > ((_k = lik.prejPolj) !== null && _k !== void 0 ? _k : 0)) {
                    const [polje, tocke] = [lik.polja[lik.polja.length - 1], (a, privzeto) => (atribut(o.notr, a) === undefined ? privzeto : Number(atribut(o.notr, a)) / EMU)];
                    (polje.robX = tocke("lIns", 7.2) + tocke("rIns", 7.2)), (polje.robY = tocke("tIns", 3.6) + tocke("bIns", 3.6));
                    (polje.navpicno = /vert/i.test((_l = atribut(o.notr, "vert")) !== null && _l !== void 0 ? _l : "")), (polje.brezPreloma = atribut(o.notr, "wrap") === "none");
                    (polje.stolpcev = Math.max(1, Number((_m = atribut(o.notr, "numCol")) !== null && _m !== void 0 ? _m : 1) || 1)), (polje.razmik = tocke("spcCol", 0));
                }
                else if (o.ime === "v:fill" && oblike.length) {
                    const ob = oblike[oblike.length - 1];
                    if (jeNe(o, "on"))
                        ob.polnilo = "brez";
                    else if (((_o = atribut(o.notr, "type")) !== null && _o !== void 0 ? _o : "solid") !== "solid" || !NEPROSOJNO.test((_p = atribut(o.notr, "opacity")) !== null && _p !== void 0 ? _p : ""))
                        ob.polnilo = "?";
                    else if (atribut(o.notr, "color") !== undefined)
                        ob.polnilo = barvaVml(atribut(o.notr, "color"));
                }
                else if (o.ime === "v:shapetype") {
                    const vrsta = (_q = atribut(o.notr, "id")) !== null && _q !== void 0 ? _q : "";
                    potiVml.set(vrsta, jeNe(o, "filled") ? "" : ((_s = atribut(o.notr, "path")) !== null && _s !== void 0 ? _s : ""));
                    if (VRSTA_NAPISA.test((_t = atribut(o.notr, "o:spt")) !== null && _t !== void 0 ? _t : ""))
                        vrsteNapisov.add(vrsta);
                }
                else if (o.ime === "v:path" && jeNe(o, "fillok") && oblike.length)
                    oblike[oblike.length - 1].prazna = true;
                else if (o.ime === "v:textpath" && atribut(o.notr, "string") && tek) {
                    const v = presodi([{ barva: (_v = (_u = oblike[oblike.length - 1]) === null || _u === void 0 ? void 0 : _u.polnilo) !== null && _v !== void 0 ? _v : "?" }], podlaga());
                    const polje = { besedilo: v === "skrito" ? "" : atribut(o.notr, "string"), oznake: { skrito: v === "skrito", pregled: v === "dvom" || !((_w = oblike[oblike.length - 1]) === null || _w === void 0 ? void 0 : _w.napis) } };
                    tek.polja.push(polje);
                    lik === null || lik === void 0 ? void 0 : lik.polja.push({ polje, prostor: { y: 0, sirina: meraLika(lik, "sirina") - 14.4 }, visina: meraLika(lik, "visina"), robX: 0, robY: 0, raste: false });
                }
            };
            const izhodisce = (od, os) => /^(?:page|(?:left|top|inside)-?margin(?:-area)?|outside-?margin(?:-area)?)$/i.test(od) ? "stran" : /^(?:right|bottom)-?margin(?:-area)?$/i.test(od) ? "daljniRob" : os === "x" || /^margin$/i.test(od) ? "rob" : "odstavek";
            const mereVml = (o, vSkupiniVml) => {
                const slog = slogVml(o);
                const n = (ime) => { var _a, _b, _c; return (vSkupiniVml ? Number.parseFloat((_a = slog.get(ime)) !== null && _a !== void 0 ? _a : "0") || 0 : ((_b = svet.dolzina(slog.get(ime))) !== null && _b !== void 0 ? _b : (Number.parseFloat((_c = slog.get(ime)) !== null && _c !== void 0 ? _c : "0") || 0) * 0.75)); };
                return { slog, x: n("left") + n("margin-left"), y: n("top") + n("margin-top"), sirina: n("width"), visina: n("height") };
            };
            const par = (v, privzeto) => {
                const [a, b] = (v !== null && v !== void 0 ? v : "").split(/[,\s]+/).map(Number);
                return [a || (v ? 0 : privzeto), b || (v ? 0 : privzeto)];
            };
            const odpriVml = (o) => {
                var _a, _b, _c, _d;
                const [zunanji, skupina] = [z.liki[z.liki.length - 1], o.ime === "v:group"];
                const m = mereVml(o, !!zunanji);
                const [ox, oy] = par(atribut(o.notr, "coordorigin"), 0);
                const [w, h] = par(atribut(o.notr, "coordsize"), 1000);
                if (zunanji) {
                    const r = vSkupini(zunanji, m.x, m.y, m.sirina, m.visina);
                    if (skupina)
                        zunanji.skupine.push({ odX: ox, odY: oy, x: r.x, y: r.y, mx: r.sirina / (w || 1000), my: r.visina / (h || 1000) });
                    else
                        zunanji.otrok = r;
                    return;
                }
                const poravnava = (v) => (v === undefined || v === "absolute" ? undefined : v === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(v) ? "konec" : "zacetek");
                const v = (ime) => m.slog.get(`mso-position-${ime}`);
                odpriLik({ vrstici: m.slog.get("position") !== "absolute", brezOvijanja: true, spredaj: !(Number(m.slog.get("z-index")) < 0) }, { x: (_a = poravnava(v("horizontal"))) !== null && _a !== void 0 ? _a : m.x, y: (_b = poravnava(v("vertical"))) !== null && _b !== void 0 ? _b : m.y, xOd: izhodisce((_c = v("horizontal-relative")) !== null && _c !== void 0 ? _c : "text", "x"), yOd: izhodisce((_d = v("vertical-relative")) !== null && _d !== void 0 ? _d : "text", "y"), sirina: m.sirina, visina: m.visina });
                if (skupina)
                    z.liki[z.liki.length - 1].skupine.push({ odX: ox, odY: oy, x: 0, y: 0, mx: m.sirina / (w || 1000), my: m.visina / (h || 1000) });
            };
            const barvaVml = (v) => {
                var _a, _b;
                const b = v.trim().split(/\s/)[0].toLowerCase();
                const kratka = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(b);
                return kratka ? [1, 2, 3].map((i) => kratka[i].repeat(2)).join("") : ((_b = (_a = hex(b)) !== null && _a !== void 0 ? _a : POUDARKI.get(b)) !== null && _b !== void 0 ? _b : (b === "silver" ? "c0c0c0" : b === "window" ? "ffffff" : "?"));
            };
            const lastnosti = (o, sklad) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8, _9, _10, _11, _12, _13, _14, _15, _16, _17, _18, _19, _20;
                const n = sklad.length;
                const [stars, dedek, pra] = [sklad[n - 1], sklad[n - 2], sklad[n - 3]];
                const tek = z.teki[z.teki.length - 1];
                const odst = z.odstavki[z.odstavki.length - 1];
                const t = z.tabele[z.tabele.length - 1];
                const val = () => atribut(o.notr, "w:val");
                if (o.zapira) {
                    if (o.ime === "w:sectPr" && dedek === "w:p" && odst)
                        odst.odsek = true;
                    else if (o.ime === "a:xfrm")
                        konecMer(stars !== null && stars !== void 0 ? stars : "");
                    else if (o.ime === "w:ddList" && seznamPolja) {
                        const izbran = seznamPolja.vnosi[(_b = (_a = seznamPolja.izbran) !== null && _a !== void 0 ? _a : seznamPolja.privzet) !== null && _b !== void 0 ? _b : 0];
                        const k = z.kode[z.kode.length - 1];
                        if (izbran === undefined || !k)
                            oznaciNeprebrano();
                        else
                            k.prikaz = izbran;
                        seznamPolja = null;
                    }
                    else if (o.ime === "w:checkBox" && potrditev) {
                        const k = z.kode[z.kode.length - 1];
                        if (k)
                            k.prikaz = ((_c = potrditev.izbrana) !== null && _c !== void 0 ? _c : potrditev.privzeta) ? "\u2612" : "\u2610";
                        potrditev = null;
                    }
                    return;
                }
                switch (stars) {
                    case "w:rPr":
                        if ((dedek === "w:r" || dedek === "m:r") && tek) {
                            if (o.ime === "w:rStyle")
                                tek.slog = val();
                            else
                                lastnostTeka(tek.l, o, tema);
                        }
                        else if (dedek === "w:pPr" && pra === "w:p" && odst) {
                            if (o.ime === "w:del" || o.ime === "w:moveFrom")
                                odst.brisan = true;
                            else
                                lastnostTeka(odst.konec, o, tema);
                        }
                        break;
                    case "w:pPr":
                        if (dedek !== "w:p" || !odst)
                            break;
                        if (o.ime === "w:pStyle") {
                            odst.slog = val();
                            if (slogi.brezOpisa(odst.slog))
                                for (const y of z.tabele) {
                                    if (!y.brezSenc)
                                        (y.brezSenc = true), (y.spodaj = [...y.spodaj, ...z.spodaj]);
                                    if (y.celica && !y.celica.brezSloga)
                                        (y.celica.brezSloga = true), (y.celica.razlicice = undefined);
                                }
                        }
                        else if (o.ime === "w:shd")
                            odst.senca = senca(o, tema);
                        else if (o.ime === "w:pageBreakBefore")
                            odst.novaStran = vklopljeno(o.notr);
                        else if (o.ime === "w:framePr" && (((_d = atribut(o.notr, "w:dropCap")) !== null && _d !== void 0 ? _d : "none") === "none" || atribut(o.notr, "w:hRule") === "exact")) {
                            const a = (ime) => atribut(o.notr, `w:${ime}`);
                            const lega = (l, poravnava) => { var _a; return (poravnava === undefined || poravnava === "inline" ? ((_a = mera(l)) !== null && _a !== void 0 ? _a : 0) : poravnava === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(poravnava) ? "konec" : "zacetek"); };
                            odst.okvir = { kljuc: o.notr, sirina: mera(a("w")), visina: (_e = mera(a("h"))) !== null && _e !== void 0 ? _e : 0, tocna: a("hRule") === "exact", lik: { x: lega(a("x"), a("xAlign")), y: lega(a("y"), a("yAlign")), xOd: izhodisce((_f = a("hAnchor")) !== null && _f !== void 0 ? _f : "text", "x"), yOd: izhodisce((_g = a("vAnchor")) !== null && _g !== void 0 ? _g : "text", "y"), sirina: 0, visina: 0, sidro: 0, stran: 0, besedilo: true, pokriva: false, z: 0 } };
                        }
                        else
                            lastnostOdstavka(odst.zamik, odst.lastno, o, stars);
                        break;
                    case "w:tabs":
                        if (dedek === "w:pPr" && pra === "w:p" && odst)
                            lastnostOdstavka(odst.zamik, odst.lastno, o, stars);
                        break;
                    case "w:tblGrid":
                        if (dedek === "w:tbl" && t && o.ime === "w:gridCol")
                            t.stolpci.push((_h = mera(atribut(o.notr, "w:w"))) !== null && _h !== void 0 ? _h : 0);
                        break;
                    case "w:sdtPr": {
                        const k = z.kontrole[z.kontrole.length - 1];
                        if (!k || dedek !== "w:sdt")
                            break;
                        const a = (ime) => { var _a, _b; return (_b = (_a = atribut(o.notr, `w:${ime}`)) !== null && _a !== void 0 ? _a : atribut(o.notr, `w15:${ime}`)) !== null && _b !== void 0 ? _b : ""; };
                        if (/^w(?:15)?:dataBinding$/.test(o.ime))
                            k.vezava = { id: a("storeItemID"), pot: a("xpath") };
                        else if (o.ime === "w:date")
                            k.datum = true;
                        else if (o.ime === "w14:checkbox")
                            k.potrditev = true;
                        break;
                    }
                    case "w:dropDownList":
                    case "w:comboBox":
                        if (o.ime === "w:listItem")
                            (_j = z.kontrole[z.kontrole.length - 1]) === null || _j === void 0 ? void 0 : _j.izbire.set((_k = atribut(o.notr, "w:value")) !== null && _k !== void 0 ? _k : "", (_m = (_l = atribut(o.notr, "w:displayText")) !== null && _l !== void 0 ? _l : atribut(o.notr, "w:value")) !== null && _m !== void 0 ? _m : "");
                        break;
                    case "a:xfrm": {
                        const m = (_o = z.liki[z.liki.length - 1]) === null || _o === void 0 ? void 0 : _o.mere;
                        for (const a of ["x", "y", "cx", "cy"])
                            if (m && atribut(o.notr, a) !== undefined)
                                m[`${o.ime.slice(2)}.${a}`] = Number(atribut(o.notr, a));
                        break;
                    }
                    case "wps:bodyPr": {
                        const lik = z.liki[z.liki.length - 1];
                        if (o.ime === "a:spAutoFit" && lik && lik.polja.length > ((_p = lik.prejPolj) !== null && _p !== void 0 ? _p : 0))
                            lik.polja[lik.polja.length - 1].raste = true;
                        break;
                    }
                    case "w:numPr":
                        if (dedek === "w:pPr" && pra === "w:p" && odst && (o.ime === "w:numId" || o.ime === "w:ilvl"))
                            odst[o.ime === "w:numId" ? "numId" : "ilvl"] = val();
                        break;
                    case "w:tblPr":
                        if (dedek !== "w:tbl" || !t)
                            break;
                        if (o.ime === "w:tblStyle")
                            t.slog = val();
                        else if (o.ime === "w:shd")
                            t.senca = senca(o, tema);
                        else if (o.ime === "w:tblInd")
                            t.zamik = (_q = mera(atribut(o.notr, "w:w"))) !== null && _q !== void 0 ? _q : 0;
                        else if (o.ime === "w:tblW") {
                            const [vrsta, w] = [(_s = atribut(o.notr, "w:type")) !== null && _s !== void 0 ? _s : "dxa", (_t = atribut(o.notr, "w:w")) !== null && _t !== void 0 ? _t : ""];
                            const delez = /%$/.test(w) ? Number.parseFloat(w) / 100 : vrsta === "pct" ? Number(w) / 5000 : undefined;
                            t.delez = delez;
                            t.samodejna = delez === undefined && vrsta !== "dxa";
                            t.sirina = delez !== undefined ? delez * ((_x = (_w = (_v = (_u = z.tabele[z.tabele.length - 2]) === null || _u === void 0 ? void 0 : _u.celica) === null || _v === void 0 ? void 0 : _v.prostor.sirina) !== null && _w !== void 0 ? _w : z.prostor.sirina) !== null && _x !== void 0 ? _x : SIRINA_POLJA) : vrsta === "dxa" ? mera(w) : undefined;
                        }
                        else if (o.ime === "w:jc")
                            t.poravnava = /^(?:left|start)$/.test((_y = val()) !== null && _y !== void 0 ? _y : "left") ? 0 : val() === "center" ? 0.5 : 1;
                        else if (o.ime === "w:bidiVisual")
                            t.odDesne = vklopljeno(o.notr);
                        else if (o.ime === "w:tblLayout")
                            t.stalna = atribut(o.notr, "w:type") === "fixed";
                        else if (o.ime === "w:tblpPr") {
                            const a = (ime) => atribut(o.notr, `w:${ime}`);
                            t.plavajoca = { x: a("tblpXSpec") !== undefined ? "sredina" : ((_z = mera(a("tblpX"))) !== null && _z !== void 0 ? _z : 0), y: a("tblpYSpec") !== undefined ? "sredina" : ((_0 = mera(a("tblpY"))) !== null && _0 !== void 0 ? _0 : 0), xOd: izhodisce((_1 = a("horzAnchor")) !== null && _1 !== void 0 ? _1 : "text", "x"), yOd: izhodisce((_2 = a("vertAnchor")) !== null && _2 !== void 0 ? _2 : "margin", "y"), sirina: 0, visina: 0, sidro: z.prostor.y, stran: visine.length, besedilo: true, pokriva: false, z: ++likov };
                        }
                        else if (o.ime === "w:tblLook") {
                            const biti = [["w:firstRow", 0x20], ["w:lastRow", 0x40], ["w:firstColumn", 0x80], ["w:lastColumn", 0x100], ["w:noHBand", 0x200], ["w:noVBand", 0x400]];
                            const osnovni = parseInt((_3 = val()) !== null && _3 !== void 0 ? _3 : "", 16);
                            const izAtributov = biti.reduce((b, [ime, bit]) => (atribut(o.notr, ime) === undefined ? b : vklopljeno(o.notr, ime) ? b | bit : b & ~bit), osnovni || 0);
                            const drugi = Number.isNaN(osnovni) ? 0x4a0 : osnovni;
                            t.videzi = drugi === izAtributov ? [drugi] : [izAtributov, drugi];
                        }
                        break;
                    case "w:tblCellMar":
                        if (t && dedek === "w:tblPr" && pra === "w:tbl")
                            t.robovi = robCelice(t.robovi, o);
                        else if (t && dedek === "w:tblPrEx")
                            t.robovi = robCelice(t.robovi, o, true);
                        break;
                    case "w:tcMar":
                        if ((t === null || t === void 0 ? void 0 : t.celica) && dedek === "w:tcPr" && pra === "w:tc")
                            t.celica.robovi = robCelice(t.celica.robovi, o);
                        break;
                    case "w:tblPrEx":
                        if (dedek === "w:tr" && t && o.ime === "w:shd")
                            t.vrsticaSenca = senca(o, tema);
                        break;
                    case "w:trPr":
                        if (dedek !== "w:tr" || !t)
                            break;
                        if (o.ime === "w:gridBefore") {
                            t.mreza = Number(val()) || 0;
                            if (t.stolpci.length && t.mreza > t.stolpci.length)
                                t.vrsticaDvom = true;
                            else if (!t.stolpci.length && t.mreza > 4)
                                z.oznake.pregled = true;
                        }
                        else if (o.ime === "w:gridAfter") {
                            if (Number(val()) > Math.max(t.stolpci.length, 2))
                                t.vrsticaDvom = true;
                        }
                        else if (o.ime === "w:trHeight")
                            atribut(o.notr, "w:hRule") === "exact" ? (t.tocna = (_4 = mera(val())) !== null && _4 !== void 0 ? _4 : 0) : (t.visina = (_5 = mera(val())) !== null && _5 !== void 0 ? _5 : 0);
                        break;
                    case "w:tcPr":
                        if (dedek !== "w:tc" || !(t === null || t === void 0 ? void 0 : t.celica))
                            break;
                        if (o.ime === "w:shd")
                            t.celica.senca = senca(o, tema);
                        else if (o.ime === "w:gridSpan") {
                            if (Number(val()) < 0)
                                z.oznake.pregled = true;
                            (t.celica.razpon = Math.max(1, Number(val()) || 1)), sirinaCelice(t);
                        }
                        else if (o.ime === "w:tcW")
                            (t.celica.zelena = /^(?:dxa)?$/.test((_6 = atribut(o.notr, "w:type")) !== null && _6 !== void 0 ? _6 : "") ? mera(atribut(o.notr, "w:w")) : undefined), sirinaCelice(t);
                        else if (o.ime === "w:noWrap")
                            t.celica.brezPreloma = vklopljeno(o.notr);
                        else if (o.ime === "w:textDirection" && !/^(?:lr)?tbV?$/i.test((_7 = val()) !== null && _7 !== void 0 ? _7 : ""))
                            (t.celica.navpicno = true), (t.celica.prostor.koraki = []);
                        else if (o.ime === "w:vMerge") {
                            t.celica.zdruzena = val() === "restart" ? "zacetek" : "nadaljevanje";
                            if (t.celica.zdruzena === "nadaljevanje")
                                t.celica.skrita = t.zdruzeni.has(t.mreza) ? "skrito" : "dvom";
                        }
                        else if (o.ime === "w:hMerge" && val() !== "restart")
                            t.celica.skrita = "dvom";
                        break;
                    case "w:sectPr":
                        if (dedek !== "w:body" && !(dedek === "w:pPr" && pra === "w:p") && dedek !== "w:sdtContent")
                            break;
                        if (o.ime === "w:titlePg")
                            prvaStran = vklopljeno(o.notr);
                        else if (o.ime === "w:type")
                            vrstaOdseka = (_8 = val()) !== null && _8 !== void 0 ? _8 : "nextPage";
                        else if (o.ime === "w:pgSz")
                            (stran.sirina = (_9 = mera(atribut(o.notr, "w:w"))) !== null && _9 !== void 0 ? _9 : 595), (stran.visina = (_10 = mera(atribut(o.notr, "w:h"))) !== null && _10 !== void 0 ? _10 : 842);
                        else if (o.ime === "w:pgMar") {
                            for (const [k, a] of [["levo", "left"], ["desno", "right"], ["zgoraj", "top"], ["spodaj", "bottom"]])
                                stran[k] = (_11 = mera(atribut(o.notr, `w:${a}`))) !== null && _11 !== void 0 ? _11 : 72;
                            stran.levo += (_12 = mera(atribut(o.notr, "w:gutter"))) !== null && _12 !== void 0 ? _12 : 0;
                        }
                        else if (o.ime === "w:cols")
                            stolpci = { stevilo: Math.max(1, Number((_13 = atribut(o.notr, "w:num")) !== null && _13 !== void 0 ? _13 : 1) || 1), razmik: (_14 = mera(atribut(o.notr, "w:space"))) !== null && _14 !== void 0 ? _14 : 36, sirine: [], enaki: atribut(o.notr, "w:equalWidth") !== undefined && vklopljeno(o.notr, "w:equalWidth") };
                        else if (o.ime === "w:pgNumType")
                            sled.polja.prelomov += Number(atribut(o.notr, "w:start")) || 0;
                        else if (o.ime === "w:headerReference" || o.ime === "w:footerReference")
                            odsek.push({ tip: o.ime === "w:headerReference" ? "header" : "footer", vrsta: (_15 = atribut(o.notr, "w:type")) !== null && _15 !== void 0 ? _15 : "default", id: (_16 = atribut(o.notr, "r:id")) !== null && _16 !== void 0 ? _16 : "" });
                        break;
                    case "w:cols":
                        if (dedek === "w:sectPr" && pra !== "w:sectPrChange" && o.ime === "w:col" && !stolpci.enaki)
                            stolpci.sirine.push([(_17 = mera(atribut(o.notr, "w:w"))) !== null && _17 !== void 0 ? _17 : 0, (_18 = mera(atribut(o.notr, "w:space"))) !== null && _18 !== void 0 ? _18 : 0]);
                        break;
                    case "w:ffData":
                        if (o.ime === "w:ddList" && !o.prazna)
                            seznamPolja = { vnosi: [] };
                        else if (o.ime === "w:checkBox" && !o.prazna)
                            potrditev = {};
                        break;
                    case "w:ddList":
                        if (o.ime === "w:listEntry")
                            seznamPolja === null || seznamPolja === void 0 ? void 0 : seznamPolja.vnosi.push((_19 = val()) !== null && _19 !== void 0 ? _19 : "");
                        else if (seznamPolja && (o.ime === "w:result" || o.ime === "w:default"))
                            seznamPolja[o.ime === "w:result" ? "izbran" : "privzet"] = Number(val());
                        break;
                    case "w:checkBox":
                        if (potrditev && (o.ime === "w:checked" || o.ime === "w:default"))
                            potrditev[o.ime === "w:checked" ? "izbrana" : "privzeta"] = vklopljeno(o.notr);
                        break;
                    case "m:dPr":
                        if (oklepaji.length && (o.ime === "m:begChr" || o.ime === "m:endChr" || o.ime === "m:sepChr"))
                            oklepaji[oklepaji.length - 1][o.ime === "m:begChr" ? 0 : o.ime === "m:endChr" ? 1 : 2] = (_20 = atribut(o.notr, "m:val")) !== null && _20 !== void 0 ? _20 : "";
                        break;
                    default:
                        if (o.ime.startsWith("w14:"))
                            lastnost14(o, sklad, tema);
                        else
                            polniloLika(o, stars !== null && stars !== void 0 ? stars : "", dedek !== null && dedek !== void 0 ? dedek : "", pra !== null && pra !== void 0 ? pra : "");
                }
            };
            const polniloLika = (o, stars, dedek, pra) => {
                var _a, _b, _c, _d, _e, _f;
                const ob = oblike[oblike.length - 1];
                if (!ob)
                    return;
                if (stars === "wps:spPr") {
                    if (o.ime === "a:noFill")
                        ob.polnilo = "brez";
                    else if (/^a:(solidFill|gradFill|pattFill|blipFill|grpFill)$/.test(o.ime))
                        ob.polnilo = "?";
                    else if (o.ime === "a:custGeom")
                        ob.prazna = true;
                    else if (o.ime === "a:prstGeom") {
                        const [ime, lik] = [(_a = atribut(o.notr, "prst")) !== null && _a !== void 0 ? _a : "", z.liki[z.liki.length - 1]];
                        (ob.prazna = svet.oblika(ime) !== "polna"), (ob.delez = (_b = OBMOCJA.find(([vzorec]) => vzorec.test(ime))) === null || _b === void 0 ? void 0 : _b[1]);
                        if (lik && svet.oblika(ime) === "neznana")
                            lik.neznan = true;
                    }
                }
                else if (stars === "a:solidFill" && dedek === "wps:spPr")
                    ob.polnilo = barvaElementa(o, tema);
                else if (dedek === "a:solidFill" && pra === "wps:spPr")
                    ob.polnilo = spremenjena((_c = ob.polnilo) !== null && _c !== void 0 ? _c : "?", o);
                else if (stars === "wps:style" && o.ime === "a:fillRef")
                    (ob.idx = Number((_d = atribut(o.notr, "idx")) !== null && _d !== void 0 ? _d : 0)), (ob.slogovno = ob.idx === 0 ? "brez" : "?");
                else if (stars === "a:fillRef" && ob.idx === 1 && tema.get("polnilo") === "enobarvno")
                    ob.slogovno = barvaElementa(o, tema);
                else if (dedek === "a:fillRef" && ob.idx === 1)
                    ob.slogovno = spremenjena((_e = ob.slogovno) !== null && _e !== void 0 ? _e : "?", o);
                else if (stars === "a:fontRef")
                    ob.pisava = barvaElementa(o, tema);
                else if (dedek === "a:fontRef")
                    ob.pisava = spremenjena((_f = ob.pisava) !== null && _f !== void 0 ? _f : "?", o);
            };
            const konecMer = (stars) => {
                const l = z.liki[z.liki.length - 1];
                if (!l)
                    return;
                const m = (ime) => { var _a; return (_a = l.mere[ime]) !== null && _a !== void 0 ? _a : 0; };
                if (stars === "wpg:grpSpPr") {
                    const nad = l.skupine[l.skupine.length - 2];
                    const r = nad ? vSkupiniNad(nad, m("off.x"), m("off.y"), m("ext.cx"), m("ext.cy")) : { x: 0, y: 0, sirina: l.lik.sirina, visina: l.lik.visina };
                    l.skupine[l.skupine.length - 1] = { odX: m("chOff.x"), odY: m("chOff.y"), x: r.x, y: r.y, mx: r.sirina / (m("chExt.cx") || m("ext.cx") || 1), my: r.visina / (m("chExt.cy") || m("ext.cy") || 1) };
                }
                else if (l.skupine.length) {
                    l.otrok = vSkupini(l, m("off.x"), m("off.y"), m("ext.cx"), m("ext.cy"));
                    if (stars === "pic:spPr")
                        l.otroci.push({ ...l.otrok, neprosojen: true }), (l.otrok = undefined);
                }
                l.mere = {};
            };
            const konecVrste = (t) => {
                var _a, _b, _c, _d, _e, _f, _g;
                const nad = (_a = z.tabele[z.tabele.length - 2]) === null || _a === void 0 ? void 0 : _a.celica;
                const zunaj = nad !== null && nad !== void 0 ? nad : (z.vrsta === "polje" ? z : undefined);
                const [meje, pasovi] = [(_b = zunaj === null || zunaj === void 0 ? void 0 : zunaj.meje) !== null && _b !== void 0 ? _b : rob.meje, nad ? nad.pasovi : z.vrsta === "polje" || t.plavajoca ? undefined : rob.vrstice];
                const predpona = [0];
                for (const w of t.stolpci)
                    predpona.push(predpona[predpona.length - 1] + w);
                const mreza = predpona[t.stolpci.length];
                const izMreze = mreza > 0 && t.mreza <= t.stolpci.length;
                const stisnjena = !!nad && izMreze && !t.sirina && t.delez === undefined && !t.samodejna;
                let zelene = izMreze ? 0 : t.celice.reduce((a, c) => a + (c.zelena || NaN), 0);
                const sirine = [t.delez !== undefined ? [0, t.delez] : t.sirina ? [t.sirina, 0] : izMreze ? [mreza, 0] : [0, 1]];
                if ((stisnjena || zelene > 0) && z.tabele.length > 6)
                    (z.oznake.pregled = true), (zelene = 0);
                else if (stisnjena)
                    sirine.push([0, 1]);
                t.potisnjena = !izMreze && !t.stalna && t.delez !== undefined && t.celice.some((c) => c.razpon > 1) && t.celice.some((c) => c.zelena);
                for (const [w, dw] of sirine)
                    for (const poZelenih of zelene > 0 ? [false, true] : [false]) {
                        let konec = 0;
                        for (const c of t.celice) {
                            const od = izMreze ? predpona[c.od] / mreza : poZelenih ? konec : c.od / t.mreza;
                            konec = izMreze ? predpona[Math.min(c.od + c.razpon, t.stolpci.length)] / mreza : poZelenih ? od + c.zelena / zelene : od + c.razpon / t.mreza;
                            if (!c.meje[0] && c.meje[1] === Infinity)
                                continue;
                            const [p, dp] = [(konec - od) * w - c.robova, (konec - od) * dw];
                            post.zahtevaj(meje, p - c.meje[0], dp);
                            if (c.meje[1] < Infinity)
                                post.zahtevaj(meje, c.meje[1] - p, -dp);
                            const lega = (t.odDesne ? 1 - konec : od) - t.poravnava;
                            const [x, dx] = [(t.poravnava ? 0 : t.zamik) + lega * w, t.poravnava + lega * dw];
                            if (zunaj && !stisnjena)
                                post.zahtevaj(meje, x + 12, dx), post.zahtevaj(meje, -x - 3, 1 - dx);
                            if (t.plavajoca)
                                (t.plavajoca.prva = Math.min((_c = t.plavajoca.prva) !== null && _c !== void 0 ? _c : Infinity, x + dx * SIRINA_POLJA)), (t.plavajoca.zadnja = Math.max((_d = t.plavajoca.zadnja) !== null && _d !== void 0 ? _d : 0, x + dx * SIRINA_POLJA));
                            const q = Math.max(0, p);
                            for (const v of c.pasovi)
                                pasovi === null || pasovi === void 0 ? void 0 : pasovi.push({ ...v, x0: x + v.x0 + ((_e = v.od) !== null && _e !== void 0 ? _e : 0) * q, x1: x + v.x1 + ((_f = v.od) !== null && _f !== void 0 ? _f : 0) * q, od: dx + ((_g = v.od) !== null && _g !== void 0 ? _g : 0) * dp });
                        }
                    }
                t.celice = [];
            };
            const merilo = (t) => (t.sirina && vsota(t.stolpci) ? t.sirina / vsota(t.stolpci) : 1);
            const robovi = (t) => { var _a, _b, _c; return ({ levo: 5.4, desno: 5.4, ...(_b = slogi.tabela((_a = t.slog) !== null && _a !== void 0 ? _a : slogi.privzetaTabela)) === null || _b === void 0 ? void 0 : _b.robovi, ...t.robovi, ...(_c = t.celica) === null || _c === void 0 ? void 0 : _c.robovi }); };
            const robova = (t) => robovi(t).levo + robovi(t).desno;
            const sirinaCelice = (t) => {
                var _a;
                const c = t.celica;
                const [mreza, zelena] = [vsota(t.stolpci.slice(t.mreza, t.mreza + c.razpon)) * merilo(t), (_a = c.zelena) !== null && _a !== void 0 ? _a : 0];
                const w = mreza > 0 && zelena > 0 ? (t.stalna ? Math.min(mreza, zelena) : Math.max(mreza, zelena)) : mreza || zelena;
                c.prostor.sirina = w > 0 && (t.stalna || w > 60) ? w : undefined;
            };
            const oklepaji = [];
            const odpri = (o, stars) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _s, _t, _u, _v, _w, _x, _y, _z;
                switch (o.ime) {
                    case "w:p": {
                        const prej = z.nadaljuj;
                        if (o.prazna)
                            return koncajNadaljevanje();
                        z.nadaljuj = null;
                        z.odstavki.push({ skritPred: (_a = z.skritPred) !== null && _a !== void 0 ? _a : undefined, konec: {}, lastno: {}, zamik: {}, mera: novaMera(), brisan: false, izpisano: !!prej, ostevilcen: false, polja: (_b = prej === null || prej === void 0 ? void 0 : prej.polja) !== null && _b !== void 0 ? _b : [], ...(prej ? { nadaljevanje: (_e = (_d = (_c = prej.nadaljevanje) !== null && _c !== void 0 ? _c : prej.numId) !== null && _d !== void 0 ? _d : slogi.odstavek(prej.slog).numId) !== null && _e !== void 0 ? _e : "" } : {}) });
                        z.skritPred = null;
                        if (!prej)
                            (z.zadnji = ""), (z.lega = 0);
                        return;
                    }
                    case "w:r":
                    case "m:r":
                        if (!o.prazna)
                            z.teki.push(novTek());
                        return;
                    case "w:tbl":
                        koncajNadaljevanje();
                        if (!o.prazna)
                            z.tabele.push({ videzi: [0x4a0, 0], vrstica: -1, stolpec: -1, mreza: 0, stolpci: [], zamik: 0, poravnava: 0, celice: [], stalna: false, visina: 0, vsebina: [], navpicne: [], y0: prostor().y, spodaj: podlaga(), zdruzeni: new Set() });
                        return;
                    case "w:tr": {
                        const t = z.tabele[z.tabele.length - 1];
                        if (t && !o.prazna)
                            t.vrstica++, (t.stolpec = -1), (t.mreza = 0), (t.tocna = undefined), (t.visina = 0), (t.vsebina = []), (t.navpicne = []), (t.vrsticaDvom = false), (t.vrsticaSenca = undefined);
                        return;
                    }
                    case "w:tc": {
                        const t = z.tabele[z.tabele.length - 1];
                        if (tabele && t && t.stolpec < 0 && t.mreza > 0)
                            izhod(" | ".repeat(Math.min(63, t.mreza)));
                        if (t)
                            t.stolpec++, (t.celica = { razpon: 1, prostor: { y: 0 }, meje: post.noveMeje(), pasovi: [] }), sirinaCelice(t);
                        if (tabele)
                            celic++;
                        if (o.prazna)
                            konecCelice();
                        return;
                    }
                    case "w:footnote":
                    case "w:endnote":
                        if (!o.prazna)
                            zgodbe.push((z = zgodba([], sled.ozadje, { skrito: false }, "opomba"))), (opomba = `${o.ime}:${atribut(o.notr, "w:id")}`), (locilo = !/^(?:normal)?$/.test((_f = atribut(o.notr, "w:type")) !== null && _f !== void 0 ? _f : ""));
                        return;
                    case "w:drawing":
                    case "w:pict":
                        risba = {};
                        return;
                    case "wp:inline":
                    case "wp:anchor": {
                        if (o.prazna)
                            return;
                        const a = (ime) => atribut(o.notr, ime);
                        if (/^(?:1|true)$/.test((_g = a("hidden")) !== null && _g !== void 0 ? _g : ""))
                            risba.skrita = "dvom";
                        return odpriLik({ vrstici: o.ime === "wp:inline", spredaj: !/^(?:1|true)$/.test((_h = a("behindDoc")) !== null && _h !== void 0 ? _h : "") }, a("relativeHeight") === undefined ? {} : { z: Number(a("relativeHeight")) });
                    }
                    case "wpg:wgp":
                    case "wpg:grpSp":
                    case "wpc:wpc":
                        if (!o.prazna)
                            (_j = z.liki[z.liki.length - 1]) === null || _j === void 0 ? void 0 : _j.skupine.push({ odX: 0, odY: 0, x: 0, y: 0, mx: 1 / EMU, my: 1 / EMU });
                        return;
                    case "v:group":
                        return o.prazna ? undefined : odpriVml(o);
                    case "w:sdt":
                        if (!o.prazna)
                            z.kontrole.push({ izbire: new Map() });
                        return;
                    case "w:sdtContent": {
                        const kontrola = z.kontrole[z.kontrole.length - 1];
                        const vrednost = !o.prazna && (kontrola === null || kontrola === void 0 ? void 0 : kontrola.vezava) ? (_k = sled.vezava) === null || _k === void 0 ? void 0 : _k.call(sled, kontrola.vezava.id, kontrola.vezava.pot) : undefined;
                        if (vrednost !== undefined)
                            izprazni(z.teki[z.teki.length - 1]), z.kode.push({ ukaz: "", izid: true, zaklenjeno: false, vrsta: "vezava", ulov: [], vezava: { vrednost, kontrola: kontrola } });
                        return;
                    }
                    case "wps:wsp": {
                        if (!o.prazna)
                            oblike.push({ skrita: risba.skrita }), (risba = { skrita: risba.skrita });
                        const lik = z.liki[z.liki.length - 1];
                        if (lik)
                            lik.prejPolj = lik.polja.length;
                        return;
                    }
                    case "w:txbxContent":
                        if (!o.prazna)
                            odpriPolje();
                        return;
                    case "w:fldSimple": {
                        if (o.prazna)
                            return samostojni(o, stars);
                        const k = { ukaz: (_l = atribut(o.notr, "w:instr")) !== null && _l !== void 0 ? _l : "", izid: true, zaklenjeno: atribut(o.notr, "w:fldLock") !== undefined && vklopljeno(o.notr, "w:fldLock"), vrsta: "" };
                        izprazni(z.teki[z.teki.length - 1]);
                        z.kode.push(k);
                        return zacniIzid(k);
                    }
                    case "m:d":
                        if (!o.prazna)
                            oklepaji.push(["(", ")", "|", 0]);
                        return;
                }
                if (o.ime === "v:textbox") {
                    const v = ((_m = atribut(o.notr, "inset")) !== null && _m !== void 0 ? _m : "").split(",").map((m) => svet.dolzina(m));
                    const slog = slogVml(o);
                    vml = { raste: /^t/.test((_o = slog.get("mso-fit-shape-to-text")) !== null && _o !== void 0 ? _o : ""), navpicno: (_p = slog.get("layout-flow")) === null || _p === void 0 ? void 0 : _p.startsWith("vertical"), robX: ((_q = v[0]) !== null && _q !== void 0 ? _q : 7.2) + ((_s = v[2]) !== null && _s !== void 0 ? _s : 7.2), robY: ((_t = v[1]) !== null && _t !== void 0 ? _t : 3.6) + ((_u = v[3]) !== null && _u !== void 0 ? _u : 3.6) };
                }
                if (/^v:(?!group|textbox|image)/.test(o.ime)) {
                    const barva = atribut(o.notr, "fillcolor");
                    const slog = slogVml(o);
                    odpriVml(o);
                    const tip = (_w = (_v = atribut(o.notr, "type")) === null || _v === void 0 ? void 0 : _v.slice(1)) !== null && _w !== void 0 ? _w : "";
                    const pot = (_y = (_x = atribut(o.notr, "path")) !== null && _x !== void 0 ? _x : potiVml.get(tip)) !== null && _y !== void 0 ? _y : "";
                    oblike.push({ prazna: o.ime === "v:shape" ? pot.replace(/\s/g, "").toLowerCase() !== RAVNA_POT : !/^v:(?:rect|roundrect|oval)$/.test(o.ime), polnilo: jeNe(o, "filled") ? "brez" : !NEPROSOJNO.test((_z = atribut(o.notr, "opacity")) !== null && _z !== void 0 ? _z : "") ? "?" : barva === undefined ? "ffffff" : barvaVml(barva), napis: vrsteNapisov.has(tip), skrita: slog.get("visibility") === "hidden" || slog.get("display") === "none" ? "dvom" : undefined });
                    if (o.prazna)
                        zapri(o, stars);
                }
                else if (o.ime.startsWith("m:") && !o.prazna)
                    enacba(o, stars);
            };
            const enacba = (o, stars) => {
                const d = oklepaji[oklepaji.length - 1];
                if (stars === "m:d" && o.ime === "m:e" && d) {
                    if (!o.zapira)
                        izpisi(d[3]++ ? d[2] : d[0]);
                    return;
                }
                if (/^m:(oMath|oMathPara|e|r|t|d)$/.test(o.ime))
                    return;
                if (/^m:(num|den|sup|sub|deg|lim|fName)$/.test(o.ime))
                    return izpisi(o.zapira ? ")" : o.ime === "m:den" ? "/(" : o.ime === "m:sup" ? "^(" : o.ime === "m:sub" ? "_(" : "(");
                if (o.zapira)
                    izpisi(" ");
                else
                    oznaciNeprebrano();
            };
            const meraLika = (lik, kaj, delez = 1) => { var _a; return Math.max(0, (((_a = ((lik === null || lik === void 0 ? void 0 : lik.skupine.length) ? lik.otrok : lik === null || lik === void 0 ? void 0 : lik.lik)) === null || _a === void 0 ? void 0 : _a[kaj]) || 0) * delez); };
            const odpriPolje = () => {
                var _a, _b, _c, _d, _e, _f, _g;
                const ob = oblike[oblike.length - 1];
                const polnilo = ob ? ((_b = (_a = ob.polnilo) !== null && _a !== void 0 ? _a : ob.slogovno) !== null && _b !== void 0 ? _b : "brez") : "?";
                const o = z.odstavki[z.odstavki.length - 1];
                const sidro = (_d = (_c = o === null || o === void 0 ? void 0 : o.senca) !== null && _c !== void 0 ? _c : slogi.odstavek(o === null || o === void 0 ? void 0 : o.slog).odstavek) !== null && _d !== void 0 ? _d : "brez";
                const podLikom = sidro !== "brez" ? [sidro, ...podlaga()] : podlaga();
                const nova = zgodba([], polnilo === "brez" ? podLikom : (ob === null || ob === void 0 ? void 0 : ob.prazna) ? [polnilo, ...podLikom] : [polnilo], { skrito: false });
                const ok = okolica();
                nova.skrita = ok === "skrito" ? ok : ((_f = (_e = ob === null || ob === void 0 ? void 0 : ob.skrita) !== null && _e !== void 0 ? _e : risba.skrita) !== null && _f !== void 0 ? _f : (ok === "dvom" ? ok : undefined));
                nova.prozorna = polnilo === "brez";
                const lik = z.liki[z.liki.length - 1];
                nova.negotova = nova.prozorna && (!!(lik === null || lik === void 0 ? void 0 : lik.skupine.length) || drugiLiki());
                nova.osnova = (ob === null || ob === void 0 ? void 0 : ob.pisava) !== undefined ? { barva: ob.pisava } : undefined;
                nova.vrsta = "polje";
                nova.prostor = { y: 0, sirina: meraLika(lik, "sirina", (_g = ob === null || ob === void 0 ? void 0 : ob.delez) === null || _g === void 0 ? void 0 : _g[0]) - 14.4, koraki: [] };
                zgodbe.push(nova);
                z = nova;
            };
            const zapriPolje = () => {
                var _a, _b, _c;
                koncajNadaljevanje();
                koncajPolja();
                const { deli, oznake, prostor: p, meje } = zgodbe.pop();
                if (post.zunajMej(meje, (_a = p.sirina) !== null && _a !== void 0 ? _a : 0))
                    oznake.pregled = true;
                z = zgodbe[zgodbe.length - 1];
                const polje = { besedilo: (deli !== null && deli !== void 0 ? deli : []).join("").trim(), oznake };
                const lik = z.liki[z.liki.length - 1];
                lik === null || lik === void 0 ? void 0 : lik.polja.push({ polje, prostor: p, visina: meraLika(lik, "visina", (_c = (_b = oblike[oblike.length - 1]) === null || _b === void 0 ? void 0 : _b.delez) === null || _c === void 0 ? void 0 : _c[1]), ...vml });
                if ((lik === null || lik === void 0 ? void 0 : lik.otrok) && polje.besedilo)
                    lik.otrok.besedilo = true;
                vml = NAVADEN_ROB;
                const tek = z.teki[z.teki.length - 1];
                if (tek)
                    tek.polja.push(polje);
                else
                    pripniPolje(polje, "vidno");
            };
            const NAVADEN_ROB = { raste: false, robX: 14.4, robY: 7.2 };
            let vml = NAVADEN_ROB;
            const zapriCelico = (t) => {
                if (!t.celica)
                    return;
                const { razpon, zelena, meje, pasovi, prostor: p } = t.celica;
                if (p.vsebina !== undefined)
                    meje[0] = Math.max(1, meje[0]);
                t.celice.push({ od: t.mreza, razpon, zelena, meje, pasovi, robova: robova(t) });
                t.mreza += razpon;
                t.celica = undefined;
            };
            const konecCelice = () => {
                var _a, _b, _c;
                const t = z.tabele[z.tabele.length - 1];
                const razpon = Math.min(63, (_b = (_a = t === null || t === void 0 ? void 0 : t.celica) === null || _a === void 0 ? void 0 : _a.razpon) !== null && _b !== void 0 ? _b : 1);
                koncajNadaljevanje();
                if (t === null || t === void 0 ? void 0 : t.celica) {
                    if (t.celica.zdruzena === "zacetek")
                        t.zdruzeni.add(t.mreza);
                    else if (!t.celica.zdruzena)
                        t.zdruzeni.delete(t.mreza);
                    if (t.celica.navpicno)
                        t.navpicne.push(t.celica.prostor);
                    else
                        t.vsebina.push([t.celica.prostor, (_c = robovi(t).zgoraj) !== null && _c !== void 0 ? _c : 0]), (t.visina = Math.max(t.visina, t.celica.prostor.y));
                    zapriCelico(t);
                }
                if (tabele)
                    (celic = Math.max(0, celic - 1)), izhod(" | ".repeat(razpon));
            };
            const zapri = (o, stars) => {
                var _a, _b, _c, _d, _e, _f;
                switch (o.ime) {
                    case "w:p": {
                        const o = z.odstavki[z.odstavki.length - 1];
                        konecOdstavka();
                        return (o === null || o === void 0 ? void 0 : o.odsek) && !zgodbe[1] ? konecOdseka() : undefined;
                    }
                    case "w:r":
                    case "m:r": {
                        const t = z.teki.pop();
                        if (t)
                            konecTeka(t);
                        return;
                    }
                    case "w:tc":
                        return konecCelice();
                    case "w:tr": {
                        const t = z.tabele[z.tabele.length - 1];
                        if (t) {
                            if (t.tocna !== undefined && t.vsebina.some(([p, vrh]) => p.vsebina && post.tesnaVrstica(p, t.tocna - vrh)))
                                z.oznake.pregled = true;
                            if (t.navpicne.some((p) => { var _a; return p.vsebina && post.navpicnoTesno(p, (_a = t.tocna) !== null && _a !== void 0 ? _a : t.visina); }))
                                z.oznake.pregled = true;
                            konecVrste(t);
                            post.dodajVisino(prostor(), (_a = t.tocna) !== null && _a !== void 0 ? _a : t.visina);
                        }
                        return tabele ? izhod(prelom()) : undefined;
                    }
                    case "w:tbl": {
                        const t = z.tabele.pop();
                        if (t === null || t === void 0 ? void 0 : t.potisnjena)
                            z.oznake.pregled = true;
                        if ((t === null || t === void 0 ? void 0 : t.plavajoca) && !z.tabele.length && z.vrsta !== "polje") {
                            rob.liki.push({ ...t.plavajoca, sirina: vsota(t.stolpci) || 100, visina: Math.max(12, prostor().y - t.y0) });
                            prostor().y = t.y0;
                        }
                        return;
                    }
                    case "wp:inline":
                    case "wp:anchor":
                        return zapriLik();
                    case "w:sdt":
                        return void z.kontrole.pop();
                    case "w:sdtContent": {
                        let i = z.kode.length - 1;
                        while (i >= 0 && !z.kode[i].vezava)
                            i--;
                        if (i < 0 || z.kode[i].vezava.kontrola !== z.kontrole[z.kontrole.length - 1])
                            return;
                        izprazni(z.teki[z.teki.length - 1]);
                        const [k] = z.kode.splice(i, 1);
                        return konecVezave(k.vezava, k.ulov.join(""));
                    }
                    case "w:fldSimple": {
                        izprazni(z.teki[z.teki.length - 1]);
                        const k = z.kode.pop();
                        return k ? konecPolja(k, undefined) : undefined;
                    }
                    case "w:txbxContent":
                        return zgodbe.length > 1 ? zapriPolje() : undefined;
                    case "w:footnote":
                    case "w:endnote": {
                        koncajNadaljevanje();
                        koncajPolja();
                        const { deli, oznake } = zgodbe.pop();
                        z = zgodbe[zgodbe.length - 1];
                        if (locilo)
                            oznake.pregled = true;
                        if (sled.opombe.has(opomba))
                            z.oznake.neprebrano = true;
                        return void sled.opombe.set(opomba, { besedilo: deli.join("").trim(), oznake });
                    }
                    case "wpg:wgp":
                    case "wpg:grpSp":
                    case "wpc:wpc":
                        return void ((_b = z.liki[z.liki.length - 1]) === null || _b === void 0 ? void 0 : _b.skupine.pop());
                    case "v:group":
                        (_c = z.liki[z.liki.length - 1]) === null || _c === void 0 ? void 0 : _c.skupine.pop();
                        return ((_d = z.liki[z.liki.length - 1]) === null || _d === void 0 ? void 0 : _d.skupine.length) ? undefined : zapriLik();
                    case "m:d": {
                        const d = oklepaji.pop();
                        return d ? izpisi(d[1]) : undefined;
                    }
                }
                if (o.ime === "wps:wsp" || /^v:(?!group|textbox|image)/.test(o.ime)) {
                    const [ob, l] = [oblike.pop(), z.liki[z.liki.length - 1]];
                    const neprosojen = !!ob && !ob.skrita && ((_f = (_e = ob.polnilo) !== null && _e !== void 0 ? _e : ob.slogovno) !== null && _f !== void 0 ? _f : "brez") !== "brez";
                    if (l === null || l === void 0 ? void 0 : l.otrok)
                        l.otroci.push({ ...l.otrok, neprosojen: l.otrok.neprosojen || neprosojen }), (l.otrok = undefined);
                    else if (l)
                        l.neprosojen || (l.neprosojen = neprosojen);
                    if (o.ime !== "wps:wsp" && !(l === null || l === void 0 ? void 0 : l.skupine.length))
                        zapriLik();
                }
                else if (o.ime.startsWith("m:"))
                    enacba(o, stars);
            };
            const neznan = presojevalec();
            const besedilo = ven.zakljuci(() => {
                prehodiXml(xml, rok, (o, sklad) => {
                    const n = sklad.length;
                    const stars = n ? sklad[n - 1] : "";
                    if (!o.zapira && neznan(o, sklad))
                        oznaciNeznano(o, sklad);
                    if (zona) {
                        if (beriLastnosti)
                            lastnosti(o, sklad);
                        if (o.zapira && zona === n + 1) {
                            zona = 0;
                            if (o.ime === "w:sectPr" && !zgodbe[1])
                                konecOdseka();
                        }
                    }
                    else if (o.zapira)
                        zapri(o, stars);
                    else if (jeNosilec(o.ime, stars)) {
                        if (/^(?:wps:wsp|v:)/.test(o.ime) && !POT_LIKA.test([...sklad.slice(-40), o.ime].join(" ")))
                            z.oznake.pregled = true;
                        odpri(o, stars);
                    }
                    else {
                        samostojni(o, stars);
                        if (o.prazna)
                            return;
                        zona = n + 1;
                        beriLastnosti = LASTNOSTI.has(o.ime);
                    }
                }, (s, stars) => {
                    var _a, _b;
                    if (!zona && (stars === "w:t" || stars === "m:t"))
                        (_a = z.teki[z.teki.length - 1]) === null || _a === void 0 ? void 0 : _a.deli.push(odkodirajXml(s).replace(/[\r\n\t]/g, " "));
                    else if (stars === "w:instrText") {
                        const k = z.kode[z.kode.length - 1];
                        if (!k || k.izid)
                            (_b = z.teki[z.teki.length - 1]) === null || _b === void 0 ? void 0 : _b.deli.push(odkodirajXml(s).replace(/[\r\n\t]/g, " "));
                        else if (k.ukaz.length < 2000)
                            k.ukaz += odkodirajXml(s);
                    }
                    else if (stars === "wp:posOffset" || stars === "wp:align") {
                        const l = z.liki[z.liki.length - 1];
                        if (l && s.trim())
                            l.lik[l.os] = stars === "wp:posOffset" ? Number(s) / EMU : s.trim() === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(s.trim()) ? "konec" : "zacetek";
                    }
                    else if (stars.startsWith("wp14:")) {
                        const l = z.liki[z.liki.length - 1];
                        if (l && neznanoBesedilo(s, stars))
                            l.neznan = true;
                        else if (l && Number(s) > 0 && stars === `wp14:pct${l.os === "x" ? "Width" : "Height"}`) {
                            const [polje, rob, stran] = l.os === "x" ? [450, 70, 595] : [700, 70, 842];
                            const mera = l.os === "x" ? "sirina" : "visina";
                            l.skrcen[mera] = Math.min(1, ((Number(s) / 1e5) * (l.odDeleza === "margin" ? polje : l.odDeleza === "page" ? stran : rob)) / (l.lik[mera] || 1));
                        }
                    }
                    else if (s.trim() && !BREZ_BESEDILA.has(stars))
                        z.oznake.neprebrano = true;
                }, () => (z.oznake.neprebrano = true), () => (z.oznake.pregled = true));
                koncajNadaljevanje();
                koncajPolja();
            });
            for (z = zgodbe[0]; z.tabele.length; z.tabele.pop())
                zapriCelico(z.tabele[z.tabele.length - 1]), konecVrste(z.tabele[z.tabele.length - 1]);
            if (sled.stran || sled.vOpombah) {
                if (post.presodiStran(rob, (_a = sled.stran) !== null && _a !== void 0 ? _a : post.A4, true))
                    sled.pregled = true;
            }
            else if (rob.vrstice.length || rob.liki.length || odsek.length)
                konecOdseka();
            return besedilo;
        }
        return { besediloDocx, novaSled };
    })(xml, vid, svet, post, slogiDocx);
    const slogiOdt = (function jedroSlogovOdt(x, vid, svet) {
        const { DOVOLJ, atribut, atributi, odkodirajXml, prehodiXml } = x;
        const { hex } = vid;
        const { dolzina } = svet;
        const { presojevalec } = svet.svet("odt");
        const mnozica = (s) => new Set(s.split(" "));
        const barva = (v) => { var _a; return (v === undefined ? undefined : v === "transparent" ? "brez" : ((_a = hex(v)) !== null && _a !== void 0 ? _a : "?")); };
        const OBLIKE = new Map([["", "none"], ["1", "decimal"], ["a", "lowerAlpha"], ["A", "upperAlpha"], ["i", "lowerRoman"], ["I", "upperRoman"]]);
        const ROBOVI = ["left", "right", "top", "bottom"];
        const DOLZINE = /^(?:fo:(?:margin-|padding-|text-indent|min-height)|svg:|style:(?:width|column-width|row-height))/;
        const MERE = mnozica("fo:margin-left fo:margin-right fo:margin-top fo:margin-bottom fo:padding-left fo:padding-right fo:padding-top fo:padding-bottom fo:text-indent fo:line-height style:line-height-at-least fo:break-before fo:break-after style:contextual-spacing loext:contextual-spacing style:run-through style:flow-with-text style:wrap svg:x svg:y svg:width svg:height " +
            "style:horizontal-pos style:horizontal-rel style:vertical-pos style:vertical-rel fo:min-height draw:auto-grow-height draw:fit-to-size text:anchor-type style:width style:rel-width table:align style:column-width style:rel-column-width style:row-height style:min-row-height style:writing-mode loext:writing-mode");
        const mereIz = (o) => {
            var _a;
            var _b;
            const m = {};
            for (const [ime, zapis] of atributi(o.notr)) {
                const v = odkodirajXml(zapis);
                if (MERE.has(ime))
                    m[ime] = v;
                else if (ime === "fo:margin" || ime === "fo:padding")
                    for (const r of ROBOVI)
                        if (((_a = m[_b = `${ime}-${r}`]) !== null && _a !== void 0 ? _a : (m[_b] = v)) !== v)
                            m.dvojno = "";
            }
            return m;
        };
        const neveljavna = (m) => Object.entries(m).some(([k, v]) => k === "dvojno" ||
            (DOLZINE.test(k) && dolzina(v) === undefined && !/^-?[\d.]+%$/.test(v)) || (/^fo:padding-(?:top|bottom)$/.test(k) && dolzina(v) > 100) || (k === "style:rel-width" && !(/^[\d.]+%$/.test(v) && Number.parseFloat(v) > 0)) || (/column-width$/.test(k) && !(Number.parseFloat(v) > 0)));
        const odmik = (m, r) => {
            const [rob, notri] = [dolzina(m[`fo:margin-${r}`]), dolzina(m[`fo:padding-${r}`])];
            return notri ? (rob !== null && rob !== void 0 ? rob : 0) + notri : rob;
        };
        const zamikIz = (m) => {
            var _a, _b;
            return ({
                levo: odmik(m, "left"),
                desno: odmik(m, "right"),
                prva: dolzina(m["fo:text-indent"]),
                pred: dolzina(m["fo:margin-top"]),
                po: dolzina(m["fo:margin-bottom"]),
                delez: /%$/.test((_a = m["fo:line-height"]) !== null && _a !== void 0 ? _a : "") ? Number.parseFloat(m["fo:line-height"]) / 100 : undefined,
                najmanj: dolzina(m["style:line-height-at-least"]),
                strnjen: ((_b = m["style:contextual-spacing"]) !== null && _b !== void 0 ? _b : m["loext:contextual-spacing"]) === "true",
                tabi: m["style:tab-stops"] ? Object.fromEntries(m["style:tab-stops"].split(" ").map((t) => { var _a; return [(_a = dolzina(t.split(":")[0])) !== null && _a !== void 0 ? _a : Infinity, /:(?:|left)$/.test(t) ? 1 : 2]; })) : undefined,
            });
        };
        function slogiOdt(slogXml, vsebina, rok = Infinity) {
            var _a, _b, _c;
            const slogi = new Map();
            const privzeti = new Map();
            const seznami = new Map();
            const poglavja = new Map();
            const strani = new Map();
            const prikazna = new Map();
            const prikazni = [];
            const postavitve = new Map();
            const stranskiSlogi = [];
            let neznano = false;
            const podlagaIz = (o) => {
                var _a;
                const fill = atribut(o.notr, "draw:fill");
                const kritje = Number.parseFloat((_a = atribut(o.notr, "draw:opacity")) !== null && _a !== void 0 ? _a : "100");
                if (fill === "none" || kritje === 0)
                    return "brez";
                const [podlaga, polnilo] = ["fo:background-color", "draw:fill-color"].map((ime) => barva(atribut(o.notr, ime)));
                const b = fill === "solid" ? (polnilo !== null && polnilo !== void 0 ? polnilo : "?") : fill !== undefined || (podlaga && polnilo && polnilo !== podlaga) ? "?" : podlaga;
                return b === undefined || b === "brez" || kritje === 100 ? b : "?";
            };
            for (const [xml, del] of [[slogXml, "slogi"], [vsebina, "vsebina"]]) {
                if (!xml)
                    continue;
                let tren = null;
                let druzina = "";
                let nivoji = null;
                let nivo;
                let postavitev;
                let stran;
                let stolpci;
                const pisave = new Map();
                const neznan = presojevalec();
                const novNivo = (o, a) => {
                    var _a, _b, _c, _d, _e, _f;
                    const oblika = (_a = a("style:num-format")) !== null && _a !== void 0 ? _a : "1";
                    const usklajene = a("style:num-letter-sync") === "true";
                    return {
                        oblika: (_c = (usklajene ? (_b = OBLIKE.get(oblika)) === null || _b === void 0 ? void 0 : _b.replace("Alpha", "Letter") : OBLIKE.get(oblika))) !== null && _c !== void 0 ? _c : "?",
                        alineja: o.ime.endsWith("bullet") || o.ime.endsWith("image"),
                        pred: (_d = a("style:num-prefix")) !== null && _d !== void 0 ? _d : "",
                        za: (_e = a("style:num-suffix")) !== null && _e !== void 0 ? _e : "",
                        prikaz: Number(a("text:display-levels")) || 1,
                        zacetek: Number((_f = a("text:start-value")) !== null && _f !== void 0 ? _f : 1),
                        zapis: a("loext:num-list-format"),
                        slog: a("text:style-name"),
                        zamik: {},
                    };
                };
                const odpri = (o, sklad) => {
                    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _s, _t, _u, _v, _w, _x;
                    const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
                    const kje = sklad.includes("office:styles") ? "" : del;
                    const a = (ime) => atribut(o.notr, ime);
                    if (o.ime === "style:style" || o.ime === "style:default-style") {
                        druzina = (_a = a("style:family")) !== null && _a !== void 0 ? _a : "";
                        tren = { stars: a("style:parent-style-name"), videz: {}, stran: a("style:master-page-name") || undefined, poglavje: Number(a("style:default-outline-level")) || undefined, mere: {}, zamik: {} };
                        if (o.ime === "style:style") {
                            const kljuc = `${kje}|${druzina}|${a("style:name")}`;
                            tren.prej = slogi.get(kljuc);
                            slogi.set(kljuc, tren);
                            if (!kje && a("style:display-name") !== undefined)
                                prikazni.push([`|${druzina}|${a("style:display-name")}`, tren]);
                        }
                        else
                            privzeti.set(druzina, tren);
                    }
                    else if ((stars === "style:style" || stars === "style:default-style") && tren)
                        lastnosti(tren, druzina, o, pisave);
                    else if (o.ime === "style:tab-stops" && dedek === "style:style" && tren)
                        tren.mere = { ...tren.mere, "style:tab-stops": "" };
                    else if (o.ime === "style:tab-stop" && tren)
                        tren.mere = { ...tren.mere, "style:tab-stops": `${(_b = tren.mere["style:tab-stops"]) !== null && _b !== void 0 ? _b : ""} ${((_c = a("style:position")) !== null && _c !== void 0 ? _c : "").replace(/\s/g, "")}:${(_d = a("style:type")) !== null && _d !== void 0 ? _d : ""}`.trim() };
                    else if (o.ime === "style:background-image" && a("xlink:href") !== undefined) {
                        if (dedek === "style:style" && tren)
                            tren.ozadje = "?";
                        else if (stars === "style:page-layout-properties" && postavitev)
                            postavitev.ozadje = "?";
                        else if (stars === "style:header-footer-properties" && postavitev)
                            postavitev[dedek === "style:header-style" ? "glava" : "noga"].barva = "?";
                    }
                    else if (o.ime === "style:columns") {
                        stolpci = { stevilo: Number(a("fo:column-count")) || 1, razmik: (_e = dolzina(a("fo:column-gap"))) !== null && _e !== void 0 ? _e : 0, delezi: [] };
                        if (stars === "style:page-layout-properties" && postavitev)
                            postavitev.stolpci = stolpci;
                        else if (dedek === "style:style" && tren)
                            tren.stolpci = stolpci;
                    }
                    else if (o.ime === "style:column")
                        stolpci === null || stolpci === void 0 ? void 0 : stolpci.delezi.push([Number.parseFloat((_f = a("style:rel-width")) !== null && _f !== void 0 ? _f : "") || 0, ((_g = dolzina(a("fo:start-indent"))) !== null && _g !== void 0 ? _g : 0) + ((_h = dolzina(a("fo:end-indent"))) !== null && _h !== void 0 ? _h : 0)]);
                    else if (o.ime === "text:list-style")
                        seznami.set(`${kje}|${a("style:name")}`, (nivoji = new Map()));
                    else if (o.ime === "text:outline-style")
                        nivoji = poglavja;
                    else if (/^text:(?:list-level-style-(?:number|bullet|image)|outline-level-style)$/.test(o.ime) && nivoji && (stars === "text:list-style" || stars === "text:outline-style"))
                        nivoji.set(Number(a("text:level")), (nivo = novNivo(o, a)));
                    else if (o.ime === "style:list-level-properties" && nivo) {
                        const [pred, sirina] = [(_j = dolzina(a("text:space-before"))) !== null && _j !== void 0 ? _j : 0, (_k = dolzina(a("text:min-label-width"))) !== null && _k !== void 0 ? _k : 0];
                        (nivo.zamik = { levo: pred + sirina, prva: -sirina }), (nivo.star = true);
                    }
                    else if (o.ime === "style:list-level-label-alignment" && nivo)
                        (nivo.zamik = { levo: dolzina(a("fo:margin-left")), prva: dolzina(a("fo:text-indent")) }), (nivo.star = false);
                    else if (o.ime === "style:font-face") {
                        const [ime, prava] = [(_l = a("style:name")) !== null && _l !== void 0 ? _l : "", ((_m = a("svg:font-family")) !== null && _m !== void 0 ? _m : "").replace(/['"]/g, "").toLowerCase()];
                        if (!vid.jeSimbolna((_o = pisave.get(ime)) !== null && _o !== void 0 ? _o : ""))
                            pisave.set(ime, prava);
                    }
                    else if (o.ime === "style:page-layout")
                        postavitve.set((_p = a("style:name")) !== null && _p !== void 0 ? _p : "", (postavitev = { mere: { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 }, glava: {}, noga: {} }));
                    else if (o.ime === "style:page-layout-properties" && postavitev) {
                        postavitev.ozadje = podlagaIz(o);
                        const [m, rob] = [postavitev.mere, mereIz(o)];
                        postavitev.dvom || (postavitev.dvom = neveljavna(rob));
                        (m.sirina = (_q = dolzina(a("fo:page-width"))) !== null && _q !== void 0 ? _q : m.sirina), (m.visina = (_s = dolzina(a("fo:page-height"))) !== null && _s !== void 0 ? _s : m.visina);
                        for (const [k, r] of [["levo", "left"], ["desno", "right"], ["zgoraj", "top"], ["spodaj", "bottom"]])
                            m[k] = ((_t = dolzina(rob[`fo:margin-${r}`])) !== null && _t !== void 0 ? _t : m[k]) + ((_u = dolzina(rob[`fo:padding-${r}`])) !== null && _u !== void 0 ? _u : 0);
                    }
                    else if (o.ime === "style:header-footer-properties" && postavitev) {
                        const rob = mereIz(o);
                        postavitev.dvom || (postavitev.dvom = neveljavna(rob));
                        const vsota = (...imena) => imena.reduce((v, ime) => { var _a; return v + ((_a = dolzina(rob[ime])) !== null && _a !== void 0 ? _a : 0); }, 0);
                        const visina = dolzina(a("svg:height"));
                        postavitev[stars === "style:header-style" ? "glava" : "noga"] = {
                            barva: podlagaIz(o),
                            visina: visina && visina - vsota("fo:padding-top", "fo:padding-bottom"),
                            najmanj: dolzina(a("fo:min-height")),
                            levo: vsota("fo:margin-left", "fo:padding-left"),
                            desno: vsota("fo:margin-right", "fo:padding-right"),
                        };
                    }
                    else if (o.ime === "style:master-page") {
                        const ime = (_v = a("style:name")) !== null && _v !== void 0 ? _v : "";
                        prikazna.set((_w = a("style:display-name")) !== null && _w !== void 0 ? _w : ime, ime);
                        strani.set(ime, (stran = { naslednja: a("style:next-style-name"), ozadje: ["ffffff"], mere: { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 }, glava: {}, noga: {} }));
                        stranskiSlogi.push([ime, (_x = a("style:page-layout-name")) !== null && _x !== void 0 ? _x : "", a("draw:style-name")]);
                    }
                    else if (stars === "style:master-page" && stran && a("style:display") !== "false") {
                        const m = /^style:(header|footer)(-first)?$/.exec(o.ime);
                        if (m)
                            stran[m[1] === "header" ? "glava" : "noga"][m[2] ? "prva" : "je"] = true;
                    }
                };
                const oznaciNeznano = (o, sklad) => {
                    const v = (ime) => o.ime === ime || sklad.includes(ime);
                    if (tren && (v("style:style") || v("style:default-style")))
                        druzina === "text" || druzina === "paragraph" ? (tren.videz.dvom = true) : (tren.dvom = true);
                    else if (nivo && (v("text:list-style") || v("text:outline-style")))
                        nivo.dvom = true;
                    else if (postavitev && v("style:page-layout"))
                        postavitev.dvom = true;
                    else if (stran && v("style:master-page"))
                        stran.dvom = true;
                    else
                        neznano = true;
                };
                const preberi = () => prehodiXml(xml, rok, (o, sklad) => {
                    if (o.zapira) {
                        if (o.ime === "text:list-style" || o.ime === "text:outline-style")
                            nivoji = null;
                        return;
                    }
                    if (o.ime === "office:body")
                        throw DOVOLJ;
                    if (sklad.some((ime) => /^style:(?:header|footer)(?:-left|-first)?$/.test(ime)))
                        return;
                    const novo = neznan(o, sklad);
                    odpri(o, sklad);
                    if (novo)
                        oznaciNeznano(o, sklad);
                }, () => undefined);
                try {
                    preberi();
                }
                catch (e) {
                    if (e !== DOVOLJ)
                        throw e;
                }
            }
            function lastnosti(s, druzina, o, pisave) {
                var _a, _b, _c, _d, _e, _f, _g, _h;
                const a = (ime) => atribut(o.notr, ime);
                if (o.ime === "style:text-properties") {
                    const v = s.videz;
                    const prikaz = a("text:display");
                    if (prikaz !== undefined)
                        prikaz === "condition" ? (v.dvom = true) : (v.skrit = prikaz === "none" || prikaz === "false");
                    const kritje = Number.parseFloat((_a = a("loext:opacity")) !== null && _a !== void 0 ? _a : "0") / 100;
                    const samodejna = a("style:use-window-font-color") === "true";
                    if (samodejna || a("fo:color") !== undefined)
                        (v.barva = samodejna ? "auto" : ((_b = hex(a("fo:color"))) !== null && _b !== void 0 ? _b : "?")), (v.kritje = 1);
                    if (kritje && (samodejna || v.barva === undefined))
                        v.barva = "?";
                    else if (kritje > 0 && kritje <= 1)
                        v.kritje = kritje;
                    const velikost = a("fo:font-size");
                    if (/^[\d.]+%$/.test(velikost !== null && velikost !== void 0 ? velikost : ""))
                        v.rel = Number.parseFloat(velikost) / 100;
                    else if (velikost !== undefined && (v.pt = dolzina(velikost)) === undefined)
                        v.dvom = true;
                    for (const [k, ime] of [["ptA", "style:font-size-asian"], ["ptC", "style:font-size-complex"]]) {
                        const w = a(ime);
                        if (/^[\d.]+%$/.test(w !== null && w !== void 0 ? w : ""))
                            v.dvom || (v.dvom = Number.parseFloat(w) < 50 || undefined);
                        else if (w !== undefined && (v[k] = dolzina(w)) === undefined)
                            v.dvom = true;
                    }
                    const lega = /^\s*(super|sub|-?[\d.]+%)(?:\s+([\d.]+)%)?/.exec((_c = a("style:text-position")) !== null && _c !== void 0 ? _c : "");
                    if (lega)
                        (v.lega = lega[1] === "super" ? 1 : lega[1] === "sub" ? -1 : Math.sign(Number.parseFloat(lega[1]))), (v.visina = Number((_d = lega[2]) !== null && _d !== void 0 ? _d : 100));
                    const sirina = Number.parseFloat((_e = a("style:text-scale")) !== null && _e !== void 0 ? _e : "");
                    if (sirina > 0 && sirina <= 200)
                        v.sirina = sirina;
                    else if (a("style:text-scale") !== undefined)
                        v.dvom = true;
                    const razmik = dolzina(a("fo:letter-spacing"));
                    if (razmik !== undefined)
                        v.razmik = razmik;
                    const senca = barva(a("fo:background-color"));
                    if (senca !== undefined)
                        v.senca = senca;
                    const okras = [a("fo:text-shadow"), a("style:font-relief"), a("style:text-outline")];
                    if (okras.some((w) => w !== undefined))
                        v.okras = okras.some((w) => w !== undefined && w !== "none" && w !== "false");
                    const pisava = (_f = a("style:font-name")) !== null && _f !== void 0 ? _f : a("fo:font-family");
                    if (pisava !== undefined)
                        v.pisava = (pisave.get(pisava) || pisava).replace(/['"]/g, "").toLowerCase();
                }
                else if (druzina === "graphic" && /:graphic-properties$/.test(o.ime)) {
                    s.polnilo = a("draw:fill");
                    s.barvaPolnila = barva(a("draw:fill-color"));
                    s.ozadje = barva(a("fo:background-color"));
                    s.mere = mereIz(o);
                    s.dvom || (s.dvom = neveljavna(s.mere));
                    const kritje = Math.min(Number.parseFloat((_g = a("draw:opacity")) !== null && _g !== void 0 ? _g : "100"), 100 - (Number.parseFloat((_h = a("style:background-transparency")) !== null && _h !== void 0 ? _h : "0") || 0));
                    if (kritje < 100)
                        s.kritje = kritje;
                }
                else if (/^(?:style|loext):(?:paragraph|graphic|table-cell|table-row|table-column|table|section|drawing-page)-properties$/.test(o.ime)) {
                    const b = podlagaIz(o);
                    if (b !== undefined)
                        s.ozadje = s.ozadje === undefined || s.ozadje === b ? b : "?";
                    if (o.ime !== "loext:graphic-properties") {
                        const m = mereIz(o);
                        s.mere = { ...m, ...s.mere };
                        if (neveljavna(m))
                            druzina === "paragraph" ? (s.videz.dvom = true) : (s.dvom = true);
                    }
                    if (o.ime === "style:paragraph-properties" && s.mere["fo:line-height"] !== undefined) {
                        const v = dolzina(s.mere["fo:line-height"]);
                        s.videz.vrstica = v === undefined ? 0 : Math.max(0.1, v);
                    }
                }
            }
            const PRAZEN = { videz: {}, mere: {}, zamik: {} };
            const razreseni = { slogi: new Map(), vsebina: new Map(), "": new Map() };
            const najdi = (del, druzina, ime) => { var _a; return (_a = slogi.get(`${del}|${druzina}|${ime}`)) !== null && _a !== void 0 ? _a : slogi.get(`|${druzina}|${ime}`); };
            const mereCez = (svoje, stars) => {
                var _a;
                const m = { ...stars, ...svoje };
                for (const k of Object.keys(svoje))
                    if (k.startsWith("fo:margin") && svoje[k].endsWith("%") && stars[k] !== undefined)
                        m[k] = `${(((_a = dolzina(stars[k])) !== null && _a !== void 0 ? _a : 0) * Number.parseFloat(svoje[k])) / 100}pt`;
                return m;
            };
            const razlicen = ({ prej, ...y }) => prej !== undefined && (JSON.stringify({ ...prej, prej: undefined }) !== JSON.stringify(y) || razlicen(prej));
            const slog = (del, druzina, ime) => {
                var _a, _b, _c;
                const kes = (_a = razreseni[del].get(druzina)) !== null && _a !== void 0 ? _a : new Map();
                if (!kes.size)
                    razreseni[del].set(druzina, kes);
                const ze = kes.get(ime);
                if (ze)
                    return ze;
                let s = ime === undefined ? undefined : najdi(del, druzina, ime);
                if (!s && druzina === "paragraph")
                    s = najdi("", druzina, "Standard");
                const r = { ...PRAZEN, videz: {} };
                const dodaj = (y) => {
                    var _a, _b, _c, _d, _e, _f, _g;
                    const v = r.videz;
                    const pt = (_a = v.pt) !== null && _a !== void 0 ? _a : (y.videz.pt !== undefined && v.rel !== undefined ? y.videz.pt * v.rel : y.videz.pt);
                    const rel = v.pt !== undefined || pt !== undefined ? undefined : v.rel !== undefined && y.videz.rel !== undefined ? v.rel * y.videz.rel : ((_b = v.rel) !== null && _b !== void 0 ? _b : y.videz.rel);
                    const lastne = Object.fromEntries(Object.entries(v).filter(([, w]) => w !== undefined));
                    r.videz = { ...y.videz, ...lastne };
                    delete r.videz.rel;
                    if (pt !== undefined)
                        r.videz.pt = pt;
                    else if (rel !== undefined)
                        r.videz.rel = rel;
                    if (r.ozadje === undefined)
                        r.ozadje = y.ozadje;
                    if (r.polnilo === undefined)
                        (r.polnilo = y.polnilo), ((_c = r.kritje) !== null && _c !== void 0 ? _c : (r.kritje = y.kritje));
                    (_d = r.barvaPolnila) !== null && _d !== void 0 ? _d : (r.barvaPolnila = y.barvaPolnila);
                    (_e = r.stolpci) !== null && _e !== void 0 ? _e : (r.stolpci = y.stolpci);
                    (_f = r.stran) !== null && _f !== void 0 ? _f : (r.stran = y.stran);
                    (_g = r.poglavje) !== null && _g !== void 0 ? _g : (r.poglavje = y.poglavje);
                    r.dvom || (r.dvom = y.dvom);
                    r.mere = mereCez(r.mere, y.mere);
                };
                const videni = new Set();
                const skupni = (n) => (n === undefined ? undefined : slogi.get(`|${druzina}|${n}`));
                const samodejen = druzina === "paragraph" && s !== undefined && s !== skupni(ime);
                for (let y = s; y && !videni.has(y) && videni.size < 32; y = (_b = skupni(y.stars)) !== null && _b !== void 0 ? _b : (samodejen && y === s ? skupni("Standard") : undefined)) {
                    videni.add(y);
                    dodaj(y);
                    if (razlicen(y))
                        r.dvom = r.videz.dvom = true;
                    const samodejni = y.stars !== undefined && !slogi.has(`|${druzina}|${y.stars}`) ? slogi.get(`${del}|${druzina}|${y.stars}`) : undefined;
                    if (samodejni && (Object.keys(samodejni.videz).length || samodejni.ozadje !== undefined || samodejni.stars !== undefined))
                        r.videz.dvom = true;
                }
                const p = druzina === "paragraph" ? privzeti.get(druzina) : undefined;
                if (p) {
                    const { skrit, ...videz } = p.videz;
                    const nejasno = (skrit && r.videz.skrit === undefined) || (r.videz.senca === undefined && ((_c = videz.senca) !== null && _c !== void 0 ? _c : "brez") !== "brez");
                    dodaj({ ...p, videz: nejasno ? { ...videz, dvom: true } : videz });
                }
                const q = druzina === "paragraph" ? undefined : privzeti.get(druzina);
                if (q)
                    (r.mere = mereCez(r.mere, q.mere)), (r.dvom || (r.dvom = q.dvom));
                r.zamik = zamikIz(r.mere);
                kes.set(ime, r);
                return r;
            };
            const jeOkvir = (del, ime) => {
                const samodejen = slogi.get(`${del}|graphic|${ime}`);
                return !samodejen || samodejen.stars !== undefined;
            };
            const cezBesedilo = (del, ime) => {
                const s = slogi.get(`${del}|graphic|${ime}`);
                return jeOkvir(del, ime) && slog("", "graphic", s ? s.stars : ime).mere["style:flow-with-text"] === "true";
            };
            const polnilo = (del, ime, lik) => {
                var _a, _b, _c, _d, _e;
                const s = ime === undefined ? undefined : najdi(del, "graphic", ime);
                const r = s ? slog(del, "graphic", ime) : PRAZEN;
                const privzeta = (_b = (_a = privzeti.get("graphic")) === null || _a === void 0 ? void 0 : _a.barvaPolnila) !== null && _b !== void 0 ? _b : "729fcf";
                if (r.polnilo === "none" || r.kritje === 0 || (r.polnilo === undefined && r.ozadje === "brez"))
                    return ["brez"];
                if (r.kritje !== undefined || (r.polnilo !== undefined && r.polnilo !== "solid"))
                    return ["?"];
                if (r.polnilo === "solid")
                    return [(_c = r.barvaPolnila) !== null && _c !== void 0 ? _c : privzeta];
                return [(_d = r.ozadje) !== null && _d !== void 0 ? _d : (lik ? ((_e = r.barvaPolnila) !== null && _e !== void 0 ? _e : privzeta) : "brez")];
            };
            for (const [kljuc, s] of prikazni)
                if (!slogi.has(kljuc))
                    slogi.set(kljuc, s);
            const obstojeca = (ime) => (ime === undefined || strani.has(ime) ? ime : prikazna.get(ime));
            for (const s of [...slogi.values(), ...privzeti.values()])
                s.stran = obstojeca(s.stran);
            for (const s of strani.values())
                s.naslednja = obstojeca(s.naslednja);
            for (const [ime, postavitev, risba] of stranskiSlogi) {
                const p = postavitve.get(postavitev);
                const izRisbe = risba === undefined ? undefined : slog("slogi", "drawing-page", risba).ozadje;
                const barve = [p === null || p === void 0 ? void 0 : p.ozadje, izRisbe].filter((b) => b !== undefined && b !== "brez");
                const stran = strani.get(ime);
                if (barve.length)
                    stran.ozadje = [...new Set(barve)];
                if (!p)
                    continue;
                stran.mere = { ...p.mere };
                stran.stolpci = p.stolpci;
                stran.dvom || (stran.dvom = p.dvom);
                for (const [k, rob] of [["glava", "zgoraj"], ["noga", "spodaj"]]) {
                    stran[k] = { ...stran[k], ...p[k], barva: p[k].barva === "brez" ? undefined : p[k].barva };
                    if (stran[k].je)
                        stran.mere[rob] += (_b = (_a = p[k].visina) !== null && _a !== void 0 ? _a : p[k].najmanj) !== null && _b !== void 0 ? _b : 0;
                }
            }
            let prvaStran = prikazna.get("Standard");
            if (prvaStran === undefined) {
                const [ime, prva] = (_c = [...strani][0]) !== null && _c !== void 0 ? _c : ["Standard"];
                prvaStran = ime;
                if (prva && (prva.glava.je || prva.noga.je || prva.ozadje.some((b) => b !== "ffffff")))
                    prva.dvom = true;
            }
            return {
                slog,
                samodejni: (del, druzina, ime) => { var _a, _b; return (_b = (_a = slogi.get(`${del}|${druzina}|${ime}`)) === null || _a === void 0 ? void 0 : _a.videz) !== null && _b !== void 0 ? _b : PRAZEN.videz; },
                polnilo,
                jeOkvir,
                cezBesedilo,
                seznam: (del, ime, raven) => { var _a, _b; return (ime === undefined ? undefined : (_b = ((_a = seznami.get(`${del}|${ime}`)) !== null && _a !== void 0 ? _a : seznami.get(`|${ime}`))) === null || _b === void 0 ? void 0 : _b.get(raven)); },
                poglavje: (raven) => poglavja.get(raven),
                strani,
                prvaStran,
                neznano,
            };
        }
        return { slogiOdt };
    })(xml, vid, svet);
    const odt = (function jedroOdt(x, vid, svet, post, slogiPisarne) {
        const { atribut, atributi, odkodirajXml, prehodiXml, zbiralnik } = x;
        const { presodi, zdruzi, poPisavi, izSimbolov, stevilkaSeznama } = vid;
        const { dolzina, strni } = svet;
        const { slogiOdt } = slogiPisarne;
        const { presojevalec } = svet.svet("odt");
        const mnozica = (s) => new Set(s.split(" "));
        const NAVPICNO = /^(?:tb-|bt-|tb$)/;
        const smerPisave = (mere) => { var _a, _b; return (_b = (_a = mere["loext:writing-mode"]) !== null && _a !== void 0 ? _a : mere["style:writing-mode"]) !== null && _b !== void 0 ? _b : ""; };
        const novaSledOdt = () => ({ skrito: false, uporabljene: new Map(), glave: [], polja: svet.novaSledPolj(), vrednosti: new Map() });
        const BLOK = mnozica("office:text text:section text:list-item text:list-header text:numbered-paragraph table:table-cell draw:text-box draw:custom-shape draw:rect draw:ellipse draw:circle draw:line draw:polyline draw:polygon draw:regular-polygon draw:path " +
            "draw:connector draw:caption draw:measure text:note-body text:index-body text:index-title style:header style:footer style:header-left style:footer-left style:header-first style:footer-first");
        const VRSTICNI = mnozica("text:p text:h text:span text:a text:ruby-base text:ruby-text loext:content-control");
        const poImenu = (f) => {
            const kes = new Map();
            return (ime) => {
                let v = kes.get(ime);
                if (v === undefined)
                    kes.set(ime, (v = f(ime)));
                return v;
            };
        };
        const jeVrsticni = poImenu((ime) => VRSTICNI.has(ime) || svet.jePolje(ime));
        const ODSEK = /^text:(?:section|table-of-content|illustration-index|table-index|object-index|user-index|alphabetical-index|bibliography|index-title)$/;
        const LIK = /^draw:(?:custom-shape|rect|ellipse|circle|line|polyline|polygon|regular-polygon|path|connector|caption|measure)$/;
        const OSTALI_NOSILCI = mnozica("text:ruby text:note text:table-of-content text:illustration-index text:table-index text:object-index text:user-index text:alphabetical-index text:bibliography table:table-header-rows table:table-rows table:table-row-group table:table-columns table:table-header-columns table:table-column-group draw:frame draw:g draw:a");
        const STARSI = new Map([
            ["table:table-row", mnozica("table:table table:table-rows table:table-header-rows table:table-row-group")],
            ["table:table-cell", mnozica("table:table-row")],
            ["text:list-item", mnozica("text:list")],
            ["text:list-header", mnozica("text:list")],
            ["draw:text-box", mnozica("draw:frame")],
            ["text:note-body", mnozica("text:note")],
            ["text:ruby-base", mnozica("text:ruby")],
            ["text:ruby-text", mnozica("text:ruby")],
        ]);
        const vrstaNosilca = poImenu((ime) => (/^(?:text:(?:p|h|list|section|index-body|index-title|numbered-paragraph)|table:table)$/.test(ime) ? "blok" : jeVrsticni(ime) ? "vrsticni" : OSTALI_NOSILCI.has(ime) || LIK.test(ime) || BLOK.has(ime) ? "drug" : ""));
        const jeNosilec = (ime, stars) => {
            const [starsi, vrsta] = [STARSI.get(ime), vrstaNosilca(ime)];
            return starsi ? starsi.has(stars) : vrsta === "blok" ? !jeVrsticni(stars) : vrsta === "vrsticni" ? jeVrsticni(stars) : vrsta !== "";
        };
        const OPIS = mnozica("svg:title svg:desc table:title table:desc");
        const NEVIDNO = mnozica("table:covered-table-cell text:hidden-paragraph text:hidden-text");
        const DRUGJE = mnozica("draw:object draw:object-ole draw:control draw:applet draw:plugin draw:floating-frame");
        const brezBesedila = (stars) => /^(?:dc|meta|config):|^(?:text:(?:note-citation|number|index-title-template|index-entry-span)|office:binary-data)$/.test(stars);
        function pogojOdt(v, predpone) {
            const m = /^([\w-]+):=?\s*(-?[\d.]+|true|false)\s*(?:(==|=|EQ|!=|<>|NEQ|<=|LEQ|>=|GEQ|<|L|>|G)\s*(-?[\d.]+))?\s*$/i.exec(v !== null && v !== void 0 ? v : "");
            if (!m || !predpone.has(m.splice(1, 1)[0]))
                return undefined;
            if (!m[2])
                return /^true$/i.test(m[1]) || Number(m[1]) !== 0 && !/^false$/i.test(m[1]);
            const [a, b, op] = [Number(m[1]), Number(m[3]), m[2].toUpperCase()];
            if (op === "==" || op === "=" || op === "EQ")
                return a === b;
            if (op === "!=" || op === "<>" || op === "NEQ")
                return a !== b;
            return op === "<" || op === "L" ? a < b : op === ">" || op === "G" ? a > b : op === "<=" || op === "LEQ" ? a <= b : a >= b;
        }
        function besediloOdt(xml, rok = Infinity, znakov = Infinity, slogi = slogiOdt("", xml, rok), sled = novaSledOdt(), glave, tabele = false) {
            const del = glave ? "slogi" : "vsebina";
            const ven = zbiralnik(znakov);
            const novaZgodba = (vrsta, deli, spodaj, skrita) => {
                const n = { vrsta, prostor: { y: 0 }, tabele: [], celice: [], deli, osnova: {}, podlage: [spodaj], ravni: [], odstavki: [], seznami: [], skrita, negotova: false };
                n.poglavja = { pot: [], zgodba: n };
                return n;
            };
            let aktivno = 0;
            let glavna = "";
            let glava = null;
            let stran = slogi.prvaStran;
            let prviOdstavek = true;
            let zona = 0;
            let vrstaZone = "";
            let celic = 0;
            const zgodbe = [novaZgodba("telo", null, ["ffffff"], "vidno")];
            let z = zgodbe[0];
            const poId = new Map();
            let zadnjiSeznam;
            const slogiSeznamov = new Set();
            const liki = [];
            const odseki = [];
            const celice = [];
            const polja = [];
            const skupine = [];
            let [likNo, rob] = [0, post.novRob()];
            let visine = [];
            const [zaznamki, stevecPolja] = [svet.zbirnikZaznamkov(sled.polja.cilji), svet.stevciPolj()];
            const raven = () => zgodbe.length * 1000 + polja.filter((p) => p.vrsta !== "*").length;
            let predpone = new Set();
            const POGOJNA = mnozica("text:conditional-text text:hidden-text");
            const pogojnaBesedila = [];
            let likov;
            const drugihLikov = () => {
                if (likov === undefined) {
                    let n = 0;
                    prehodiXml(xml, rok, (o) => void (!o.zapira && /^draw:(?:image|custom-shape|rect|ellipse|circle|polygon|path)$/.test(o.ime) && n++), () => undefined);
                    likov = n;
                }
                return likov;
            };
            const prelom = () => (celic ? " " : "\n");
            const huje = (a, b) => (a === "skrito" || b === "skrito" ? "skrito" : a === "dvom" || b === "dvom" ? "dvom" : "vidno");
            const izhod = (s) => {
                if (z.deli)
                    z.deli.push(s);
                else
                    ven.dodaj(s);
            };
            const ozadjeStrani = (ime) => {
                var _a, _b, _c;
                const barve = new Set();
                const videne = new Set();
                for (let i = ime; i !== undefined && !videne.has(i); i = (_a = slogi.strani.get(i)) === null || _a === void 0 ? void 0 : _a.naslednja) {
                    videne.add(i);
                    for (const b of (_c = (_b = slogi.strani.get(i)) === null || _b === void 0 ? void 0 : _b.ozadje) !== null && _c !== void 0 ? _c : ["ffffff"])
                        barve.add(b);
                }
                return [...barve];
            };
            const zadnjiCez = new Map();
            const cez = (zgornji, spodnji) => {
                var _a;
                const prej = zadnjiCez.get(zgornji);
                if ((prej === null || prej === void 0 ? void 0 : prej.spodnji) === spodnji)
                    return prej.izid;
                const { rel, ...v } = zgornji;
                const izid = { ...spodnji, ...v };
                if (rel !== undefined && v.pt === undefined)
                    izid.pt = ((_a = spodnji.pt) !== null && _a !== void 0 ? _a : 12) * rel;
                zadnjiCez.set(zgornji, { spodnji, izid });
                return izid;
            };
            const vrh = () => { var _a, _b; return (_b = (_a = z.ravni[z.ravni.length - 1]) === null || _a === void 0 ? void 0 : _a.videz) !== null && _b !== void 0 ? _b : z.osnova; };
            const podlaga = () => z.podlage[z.podlage.length - 1];
            const naPodlago = (b) => z.podlage.push(b === undefined || b === "brez" ? podlaga() : [b]);
            const dodajVozel = ({ pot, koren }, r, zac, slog, steje, znova = false, zacetek, navidezen = false) => {
                for (let l = 0; l < r; l++)
                    if (!pot[l])
                        dodajVozel({ pot, koren, zgodba: z }, l, zac, l ? pot[l - 1].slog : koren, false, false, undefined, true);
                const [prej, pod, stars] = [pot[r], pot[r + 1], pot[r - 1]];
                const nadaljuj = prej || znova || !stars || stars.steje ? undefined : stars.podPrej;
                const od = prej && !(znova && steje) ? prej.n : (nadaljuj !== null && nadaljuj !== void 0 ? nadaljuj : zac(slog, r) - 1);
                if (steje)
                    for (let l = 0; l < r; l++) {
                        const v = pot[l];
                        if (v.prazen)
                            (v.n++, (v.prazen = false));
                        if (v.navidezen)
                            v.steje = true;
                    }
                pot.length = r;
                pot.push({ n: steje ? (zacetek !== null && zacetek !== void 0 ? zacetek : od + 1) : od, slog, steje, navidezen, prazen: !steje && !prej && nadaljuj === undefined, podPrej: prej && (pod ? pod.n : prej.steje ? undefined : prej.podPrej) });
            };
            const oznaka = (s, r, nivo, negotov) => {
                const c = s.pot.map((v) => v.n);
                const v = nivo(r);
                if (!v)
                    return (sled.neprebrano = true), "";
                if (v.alineja)
                    return "•";
                let znano = true;
                const zapis = (l) => {
                    const u = nivo(l);
                    if (l > r || !u)
                        return (znano = false), "?";
                    const t = u.alineja ? null : stevilkaSeznama(c[l], u.oblika);
                    if (t === null)
                        znano = false;
                    return t !== null && t !== void 0 ? t : "?";
                };
                const sestavi = (pisi) => {
                    const brez = (l) => { var _a; return ((_a = nivo(l)) === null || _a === void 0 ? void 0 : _a.oblika) === "none"; };
                    if (brez(r))
                        return v.zapis !== undefined ? v.zapis.replace(/%[^]*%/, "") : v.pred + v.za;
                    if (v.zapis !== undefined)
                        return v.zapis.replace(/%(\d+)%([^%]*)/g, (_, k, za) => (brez(Number(k) - 1) ? "" : pisi(Number(k) - 1) + za));
                    const deli = [];
                    for (let l = Math.max(0, r - v.prikaz + 1); l <= r; l++)
                        deli.push(pisi(l));
                    return v.pred + deli.filter(Boolean).join(".") + v.za;
                };
                const besedilo = sestavi(zapis);
                if ((znano && !negotov) || v.oblika === "none")
                    return besedilo;
                sled.neprebrano = true;
                return negotov ? sestavi((l) => { var _a; return (((_a = nivo(l)) === null || _a === void 0 ? void 0 : _a.oblika) === "none" ? "" : "?"); }) : besedilo;
            };
            const nivoSeznama = (s) => (l) => slogi.seznam(del, s.slog, l + 1);
            const ostevilci = (o, slog) => {
                var _a, _b, _c;
                var _d;
                const s = z.seznami[z.seznami.length - 1];
                if (s) {
                    const r = z.seznami.length - 1;
                    const prvi = s.prvi;
                    (_a = (_d = s.s).koren) !== null && _a !== void 0 ? _a : (_d.koren = s.slog);
                    dodajVozel(s.s, r, (slog, l) => { var _a, _b; return (_b = (_a = slogi.seznam(del, slog, l + 1)) === null || _a === void 0 ? void 0 : _a.zacetek) !== null && _b !== void 0 ? _b : 1; }, s.slog, prvi, s.znova, s.zacetek);
                    s.prvi = s.znova = false;
                    if (!prvi)
                        return { besedilo: "" };
                    const besedilo = oznaka(s.s, r, nivoSeznama(s), s.negotov || z.vrsta === "lik" || z.vrsta === "opomba");
                    return { besedilo, slog: (_b = slogi.seznam(del, s.slog, r + 1)) === null || _b === void 0 ? void 0 : _b.slog };
                }
                const raven = o.ime === "text:h" ? Number((_c = atribut(o.notr, "text:outline-level")) !== null && _c !== void 0 ? _c : 1) : slog.poglavje;
                if (!raven || !slogi.poglavje(raven) || atribut(o.notr, "text:is-list-header") === "true")
                    return { besedilo: "" };
                const zacetek = atribut(o.notr, "text:start-value");
                const znova = atribut(o.notr, "text:restart-numbering") === "true";
                dodajVozel(z.poglavja, raven - 1, (_, l) => { var _a, _b; return (_b = (_a = slogi.poglavje(l + 1)) === null || _a === void 0 ? void 0 : _a.zacetek) !== null && _b !== void 0 ? _b : 1; }, undefined, true, znova, znova && zacetek !== undefined ? Number(zacetek) : undefined);
                return { besedilo: oznaka(z.poglavja, raven - 1, (l) => slogi.poglavje(l + 1), z.vrsta === "lik"), slog: slogi.poglavje(raven).slog };
            };
            const PRIVZETA_STRAN = { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 };
            const mereStrani = (ime) => { var _a, _b; return (_b = (_a = slogi.strani.get(ime)) === null || _a === void 0 ? void 0 : _a.mere) !== null && _b !== void 0 ? _b : PRIVZETA_STRAN; };
            const novaStran = () => {
                sled.polja.prelomov++;
                visine.push(z.prostor.y);
                z.prostor.y = z.prostor.po = 0;
            };
            const konecOdseka = () => {
                var _a, _b, _c;
                const [p, m] = [zgodbe[0].prostor, mereStrani(stran)];
                sled.polja.prelomov++;
                if ((rob.vrstice.length || rob.liki.length) && (((_a = slogi.strani.get(stran)) === null || _a === void 0 ? void 0 : _a.dvom) || post.presodiStran(rob, m)))
                    sled.pregled = true;
                let n = [...visine, p.y].reduce((v, y) => v + Math.floor((0.9 * y) / Math.max(1, m.visina - m.zgoraj - m.spodaj)), visine.length + 1);
                const videne = new Set();
                for (let ime = stran; ime !== undefined && !videne.has(ime); n = Math.max(0, n - 1)) {
                    videne.add(ime);
                    const naslednja = (_b = slogi.strani.get(ime)) === null || _b === void 0 ? void 0 : _b.naslednja;
                    sled.uporabljene.set(ime, Math.max((_c = sled.uporabljene.get(ime)) !== null && _c !== void 0 ? _c : 0, naslednja === undefined || naslednja === ime ? n : Math.min(n, 1)));
                    ime = naslednja;
                }
                (visine = []), (rob = post.novRob()), (p.y = p.po = 0);
            };
            let prelomZa = false;
            const naStran = (slog) => {
                var _a, _b;
                if (z.tabele.length || z.skrita === "skrito")
                    return;
                if (prviOdstavek || slog.stran !== undefined) {
                    if (!prviOdstavek)
                        konecOdseka();
                    prviOdstavek = false;
                    stran = (_a = slog.stran) !== null && _a !== void 0 ? _a : stran;
                    const m = mereStrani(stran);
                    z.prostor.sirina = m.sirina - m.levo - m.desno;
                    z.stolpec = stolpecOd((_b = slogi.strani.get(stran)) === null || _b === void 0 ? void 0 : _b.stolpci, z.prostor.sirina);
                    const [prej, zdaj] = [z.podlage[0], ozadjeStrani(stran)];
                    z.podlage = z.podlage.map((p) => (p === prej ? zdaj : p));
                }
                else if (prelomZa || (slog.mere["fo:break-before"] === "page" && !slog.mere["fo:break-after"]))
                    novaStran();
                prelomZa = slog.mere["fo:break-after"] === "page";
            };
            const prostor = () => { var _a; return (_a = z.celice[z.celice.length - 1]) !== null && _a !== void 0 ? _a : z.prostor; };
            const vsota = (y) => y.reduce((a, b) => a + b, 0);
            const stolpecOd = (s, polje) => {
                if (!s || s.stevilo < 2)
                    return undefined;
                const vseh = vsota(s.delezi.map(([d]) => d));
                return vseh ? post.najozjiStolpec(polje, s.delezi.map(([d, r]) => [(d / vseh) * polje, r])) : (polje - (s.stevilo - 1) * s.razmik) / s.stevilo;
            };
            const zunanja = (t) => { var _a, _b, _c, _d; return (_d = (_c = (_b = (_a = z.celice[z.tabele.indexOf(t) - 1]) === null || _a === void 0 ? void 0 : _a.sirina) !== null && _b !== void 0 ? _b : z.polje) !== null && _c !== void 0 ? _c : z.prostor.sirina) !== null && _d !== void 0 ? _d : 480; };
            const sirinaTabele = (t) => {
                var _a, _b, _c, _d;
                const { mere, zamik } = t.slog;
                const [w, delez] = [dolzina(mere["style:width"]), Number.parseFloat((_a = mere["style:rel-width"]) !== null && _a !== void 0 ? _a : "") / 100];
                const polna = ((_b = mere["table:align"]) !== null && _b !== void 0 ? _b : "margins") === "margins" || (w === undefined && !(delez > 0));
                return { sirina: polna ? zunanja(t) - ((_c = zamik.levo) !== null && _c !== void 0 ? _c : 0) - ((_d = zamik.desno) !== null && _d !== void 0 ? _d : 0) : delez > 0 ? zunanja(t) * delez : w, polna, delez: delez > 0 };
            };
            const sirine = (t) => {
                if (t.sirine)
                    return t.sirine;
                const { sirina, polna, delez } = sirinaTabele(t);
                const st = t.stolpci.map((y) => { var _a; return (y.delez !== undefined || y.sirina === undefined ? { delez: Math.max(23, (_a = y.delez) !== null && _a !== void 0 ? _a : 0), w: 0 } : { delez: 0, w: Math.max(1.15, y.sirina) }); });
                const [delezi, zapisane] = [st.flatMap((y) => (y.delez ? [y.delez] : [])), st.flatMap((y) => (y.w ? [y.w] : []))];
                const ostane = Math.max(1.15 * delezi.length, sirina - vsota(zapisane));
                const w = polna || delez ? st.map((y) => y.delez || (y.w * (delezi.length ? Math.min(...delezi) : 1)) / Math.min(...zapisane)) : st.map((y) => y.w || Math.max(1.15, (ostane * y.delez) / vsota(delezi)));
                return (t.sirine = w.map((y) => (y * sirina) / vsota(w)));
            };
            const zacetekCelice = (t) => {
                var _a;
                const [{ sirina, polna }, poravnava] = [sirinaTabele(t), t.slog.mere["table:align"]];
                return (polna || !/^(?:center|right)$/.test(poravnava) ? ((_a = t.slog.zamik.levo) !== null && _a !== void 0 ? _a : 0) : (zunanja(t) - sirina) / (poravnava === "center" ? 2 : 1)) + vsota(sirine(t).slice(0, t.mreza));
            };
            const robova = (m, a, b) => { var _a, _b; return ((_a = dolzina(m[`fo:padding-${a}`])) !== null && _a !== void 0 ? _a : 0) + ((_b = dolzina(m[`fo:padding-${b}`])) !== null && _b !== void 0 ? _b : 0); };
            const zamikiOdstavka = (o, slog) => {
                var _a, _b;
                const s = z.seznami[z.seznami.length - 1];
                const poglavje = o.ime === "text:h" ? Number((_a = atribut(o.notr, "text:outline-level")) !== null && _a !== void 0 ? _a : 1) : slog.poglavje;
                const nivo = s ? slogi.seznam(del, s.slog, z.seznami.length) : poglavje ? slogi.poglavje(poglavje) : undefined;
                if (!nivo)
                    return [slog.zamik];
                if (nivo.dvom)
                    sled.pregled = true;
                const { levo, prva } = nivo.zamik;
                return [{ ...slog.zamik, levo: nivo.star ? ((_b = slog.zamik.levo) !== null && _b !== void 0 ? _b : 0) + (levo !== null && levo !== void 0 ? levo : 0) : (levo !== null && levo !== void 0 ? levo : slog.zamik.levo), prva: prva !== null && prva !== void 0 ? prva : slog.zamik.prva }, slog.zamik];
            };
            const postaviOdstavek = (o) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
                const [t, p, m] = [z.tabele[0], prostor(), o.mera];
                const [y0, y1] = post.dodajOdstavek(p, m, o.zamiki[0], o.videz.vrstica, o.videz.pt);
                if (!m.pt)
                    return;
                const notranja = z.tabele[z.tabele.length - 1];
                const [naStrani, x] = [!t && (z.vrsta === "telo" || z.vrsta === "opomba"), t && z.vrsta === "telo" ? vsota(z.tabele.map(zacetekCelice)) : undefined];
                if (notranja && (z.vrsta === "opomba" || ((z.tabele.length > 1 || z.vrsta !== "telo") && (zacetekCelice(notranja) < -12 || zacetekCelice(notranja) > zunanja(notranja) - 3))))
                    sled.pregled = true;
                for (const q of o.zamiki) {
                    if (naStrani)
                        post.naStran(rob, z.odsek ? { ...q, levo: ((_a = q.levo) !== null && _a !== void 0 ? _a : 0) + ((_b = z.odsek.levo) !== null && _b !== void 0 ? _b : 0), desno: ((_c = q.desno) !== null && _c !== void 0 ? _c : 0) + ((_d = z.odsek.desno) !== null && _d !== void 0 ? _d : 0) } : q, m);
                    else if (post.cezRobProstora(p, q, m))
                        sled.pregled = true;
                    if (naStrani && z.stolpec !== undefined && post.cezRobProstora({ sirina: z.stolpec }, q, m))
                        sled.pregled = true;
                    if (x !== undefined)
                        post.naStran(rob, { levo: Math.max(0, (_e = q.levo) !== null && _e !== void 0 ? _e : 0) }, undefined, x + ((_g = (_f = z.odsek) === null || _f === void 0 ? void 0 : _f.levo) !== null && _g !== void 0 ? _g : 0));
                    if (post.nenavaden(q, o.videz.vrstica, o.videz.pt) || ((_h = p.sirina) !== null && _h !== void 0 ? _h : 480) - Math.max(0, (_j = q.levo) !== null && _j !== void 0 ? _j : 0) - Math.max(0, (_k = q.desno) !== null && _k !== void 0 ? _k : 0) < Math.min(10, ((_l = p.sirina) !== null && _l !== void 0 ? _l : 480) - 1))
                        sled.pregled = true;
                    if (z.stolpec !== undefined && (z.stolpec < post.OZEK || (x !== null && x !== void 0 ? x : 0) + Math.max(0, (_m = q.levo) !== null && _m !== void 0 ? _m : 0) > z.stolpec - 3))
                        sled.pregled = true;
                }
                if (t && ((_o = celice[celice.length - 1]) === null || _o === void 0 ? void 0 : _o.brezProstora))
                    sled.pregled = true;
                if (z.vrsta !== "telo" || (t && x === undefined))
                    return;
                const [x0, vrh] = [(x !== null && x !== void 0 ? x : 0) + Math.max(0, (_p = o.zamiki[0].levo) !== null && _p !== void 0 ? _p : 0), t ? vsota(z.celice.slice(0, -1).map((c) => c.y)) + z.prostor.y : 0];
                rob.vrstice.push({ stran: visine.length, y0: vrh + y0, y1: vrh + y1, x0, x1: x0 + m.sirina });
            };
            const slogGrafike = (o) => slogi.slog(del, "graphic", atribut(o.notr, "draw:style-name"));
            const novLik = (o, okvir) => {
                var _a, _b, _c;
                const [slog, zunanji] = [slogGrafike(o), skupine[0]];
                const g = zunanji ? slogGrafike(zunanji) : slog;
                const a = (ime) => { var _a; return (_a = atribut((zunanji !== null && zunanji !== void 0 ? zunanji : o).notr, ime)) !== null && _a !== void 0 ? _a : g.mere[ime]; };
                const m = (ime) => { var _a, _b; return (_b = dolzina((_a = atribut(o.notr, ime)) !== null && _a !== void 0 ? _a : slog.mere[ime])) !== null && _b !== void 0 ? _b : 0; };
                const [sidro, t] = [a("text:anchor-type"), z.vrsta === "telo" ? z.tabele[0] : undefined];
                const izhodisce = (od, os) => od === undefined ? (sidro === "page" ? "stran" : os === "x" ? "rob" : "odstavek") : /^page(?:-start-margin)?$/.test(od) ? "stran" : od === "page-end-margin" ? "daljniRob" : os === "x" || od === "page-content" ? "rob" : "odstavek";
                const odmik = (p, v) => (zunanji || p === undefined || p.startsWith("from") ? v : /^(?:center|middle)$/.test(p) ? "sredina" : /^(?:right|bottom|outside)$/.test(p) ? "konec" : "zacetek");
                const [xOd, x] = [izhodisce(a("style:horizontal-rel"), "x"), odmik(a("style:horizontal-pos"), m("svg:x"))];
                const plast = a("style:run-through");
                const prikazan = [zunanji !== null && zunanji !== void 0 ? zunanji : o, o].every((y) => { var _a; return ((_a = atribut(y.notr, "draw:display")) !== null && _a !== void 0 ? _a : "always") === "always"; });
                const cez = sidro === "as-char" ? false : a("style:wrap") === "run-through" && (plast === undefined ? okvir : plast !== "background") ? true : "like";
                if (slog.dvom || g.dvom)
                    sled.pregled = true;
                const delez = (ime) => { var _a; return (/%$/.test((_a = atribut(o.notr, ime)) !== null && _a !== void 0 ? _a : "") ? Number.parseFloat(atribut(o.notr, ime)) / 100 : undefined); };
                const [dw, dh, str] = [delez("style:rel-width"), delez("style:rel-height"), mereStrani(stran)];
                const manjsa = (mera, d, polje) => (d === undefined ? mera : Math.min(mera || Infinity, d * polje));
                const [svoje, izSloga, navpicno] = [atribut((zunanji !== null && zunanji !== void 0 ? zunanji : o).notr, "text:anchor-type"), g.mere["text:anchor-type"], a("style:vertical-pos")];
                const tuje = (izSloga === "page" && (z.prostor.y > 0 || visine.length > 0) && !(svoje === izSloga && atribut((zunanji !== null && zunanji !== void 0 ? zunanji : o).notr, "text:anchor-page-number"))) ||
                    (izSloga === "as-char" && svoje !== izSloga && !(okvir && !svoje)) ||
                    (sidro === "as-char" && !okvir && (navpicno === "bottom" || (navpicno === "from-top" && ((_a = dolzina(a("svg:y"))) !== null && _a !== void 0 ? _a : 0) >= 0)));
                const nicelna = ["svg:width", "svg:height"].some((ime) => { var _a, _b; return ((_b = dolzina((_a = atribut(o.notr, ime)) !== null && _a !== void 0 ? _a : slog.mere[ime])) !== null && _b !== void 0 ? _b : 9) < 2; });
                return {
                    sirina: manjsa(m("svg:width"), dw, (_b = z.prostor.sirina) !== null && _b !== void 0 ? _b : 480),
                    dvom: nicelna || tuje || (dw !== null && dw !== void 0 ? dw : 0) > (okvir ? 1 : 0.99) || (dh !== null && dh !== void 0 ? dh : 0) > 1 || (!okvir && /^bt/.test(smerPisave(slog.mere))),
                    lik: { x: t && xOd === "rob" && typeof x === "number" ? x + zacetekCelice(t) : x, xOd, y: odmik(a("style:vertical-pos"), m("svg:y")), yOd: izhodisce(a("style:vertical-rel"), "y"), sirina: m("svg:width"), visina: manjsa(m("svg:height"), dh, str.visina - str.zgoraj - str.spodaj), sidro: z.prostor.y, stran: visine.length, besedilo: false, pokriva: false, z: Number((_c = atribut(o.notr, "draw:z-index")) !== null && _c !== void 0 ? _c : ++likNo) },
                    slog: atribut(o.notr, "draw:style-name"),
                    skrit: prikazan ? "vidno" : "dvom",
                    vsebin: 0,
                    brezPoti: o.ime === "draw:custom-shape",
                    vrstici: sidro === "as-char",
                    potisne: sidro !== "as-char" && !zunanji && a("style:wrap") === "none",
                    neprosojen: !slogi.polnilo(del, atribut(o.notr, "draw:style-name"), !okvir).includes("brez"),
                    cez,
                };
            };
            const zapriLik = () => {
                var _a;
                const l = liki.pop();
                if (!l)
                    return;
                const o = z.odstavki[z.odstavki.length - 1];
                if (l.vrstici && o)
                    o.mera.visoko = Math.max((_a = o.mera.visoko) !== null && _a !== void 0 ? _a : 0, l.lik.visina);
                if (l.potisne && l.lik.yOd === "odstavek" && typeof l.lik.y === "number" && Math.abs(l.lik.y) < 12)
                    post.dodajVisino(prostor(), l.lik.visina);
                if (l.neprosojen)
                    l.lik.pokriva = l.cez;
                if (z.vrsta === "telo")
                    (l.lik.besedilo || l.lik.pokriva) && rob.liki.push(l.lik);
                else if (l.lik.pokriva === true && l.lik.sirina > 12 && l.lik.visina > 4)
                    sled.pregled = true;
            };
            const zacniOdstavek = (o) => {
                const slog = slogi.slog(del, "paragraph", atribut(o.notr, "text:style-name"));
                if (z.vrsta === "telo" && !glave)
                    naStran(slog);
                const ozadje = slog.ozadje !== undefined && slog.ozadje !== "brez" ? [slog.ozadje, ...(z.vrsta === "lik" ? podlaga() : [])] : podlaga();
                const videz = cez(slog.videz, z.osnova);
                const odst = { ozadje, deli: [], dolzina: 0, polja: [], stevilka: { besedilo: "" }, videz, skrito: false, zadnji: "", lega: 0, mera: { sirina: 0, pt: 0, prelomov: 0 }, zamiki: zamikiOdstavka(o, slog) };
                z.ravni.push({ videz, vLiku: z.vrsta === "lik" ? cez(slogi.samodejni(del, "paragraph", atribut(o.notr, "text:style-name")), z.osnova) : undefined });
                z.odstavki.push(odst);
                odst.stevilka = ostevilci(o, slog);
            };
            const zapisStevilke = (o) => {
                const besedilo = o.stevilka.besedilo.trim();
                if (!besedilo)
                    return "";
                const slog = slogi.slog("", "text", o.stevilka.slog).videz;
                const vidnost = (v) => presodiOdt(v.skrit ? { ...v, skrit: false } : v, o.ozadje);
                const a = vidnost(cez(slog, o.videz));
                const b = o.prvi === undefined || o.prvi === o.videz ? a : vidnost(cez(slog, o.prvi));
                const stevilka = /[\p{L}\p{N}]/u.test(besedilo);
                if (a === "skrito" && b === "skrito")
                    return stevilka && (sled.skrito = true), "";
                if (stevilka && zdruzi(a, b) === "dvom")
                    sled.pregled = true;
                return `${besedilo} `;
            };
            const zadnjaPresoja = new WeakMap();
            const presodiOdt = (v, ozadja, velikost = "pt") => {
                const prej = velikost === "pt" ? zadnjaPresoja.get(v) : undefined;
                if ((prej === null || prej === void 0 ? void 0 : prej.ozadja) === ozadja)
                    return prej.izid;
                const izid = v.barva !== undefined ? presodi([v], ozadja, velikost) : zdruzi(presodi([v], ozadja, velikost), presodi([{ barva: "000000" }, v], ozadja, velikost));
                if (velikost === "pt")
                    zadnjaPresoja.set(v, { ozadja, izid });
                return izid;
            };
            const koncajOdstavek = () => {
                var _a;
                const o = z.odstavki.pop();
                z.ravni.pop();
                if (!o)
                    return;
                const okolje = huje(z.skrita, (_a = o.prikrit) !== null && _a !== void 0 ? _a : "vidno");
                const besedilo = o.deli.join("");
                if (okolje === "skrito") {
                    if (besedilo.trim() || o.polja.length || o.skrito)
                        sled.skrito = true;
                    return;
                }
                if (okolje === "dvom" && (besedilo.trim() || o.polja.length))
                    sled.pregled = true;
                if (besedilo || !o.skrito)
                    postaviOdstavek(o), izhod(zapisStevilke(o) + besedilo + prelom());
                zaznamki.dodaj(" ", raven());
                for (const p of o.polja)
                    izhod(celic ? `${p.replace(/\s*\n\s*/g, " ")} ` : `${p}\n`);
                const c = celice[celice.length - 1];
                if (c && besedilo.trim())
                    (c.besedilo = true), c.vrednost && c.deli.push(besedilo);
            };
            const vidnostTu = (velikost = "pt") => {
                const r = z.ravni[z.ravni.length - 1];
                const o = z.odstavki[z.odstavki.length - 1];
                if (!r || !o)
                    return "vidno";
                if (r.izid !== undefined && velikost === "pt")
                    return r.izid;
                let v = presodiOdt(r.videz, o.ozadje, velikost);
                if (r.videz.skrit && z.vrsta === "lik")
                    v = zdruzi("skrito", presodiOdt({ ...r.videz, skrit: false }, o.ozadje, velikost));
                if (r.vLiku)
                    v = zdruzi(v, presodi([{ ...r.vLiku, skrit: r.videz.skrit }], o.ozadje, velikost));
                if (v === "skrito" && z.negotova && o.ozadje === z.podlage[0])
                    v = presodi([r.videz], ["?"], velikost);
                if (velikost === "pt")
                    r.izid = v;
                if (v === "vidno" && z.podLikom && !z.naPolnilu && presodiOdt(r.videz, z.podLikom, velikost) !== "vidno")
                    z.naPolnilu = true;
                return v;
            };
            const pisi = (s, v) => {
                for (const [kos, pisava] of poPisavi(s))
                    pisiKos(kos, false, v !== null && v !== void 0 ? v : vidnostTu(pisava));
            };
            const pisiKos = (s, locilo, v) => {
                var _a, _b, _c;
                const o = z.odstavki[z.odstavki.length - 1];
                if (!o || !s)
                    return;
                if (!locilo && s.trim())
                    (_a = o.prvi) !== null && _a !== void 0 ? _a : (o.prvi = vrh());
                if (v === "skrito") {
                    if (s.trim())
                        o.skrito = sled.skrito = true;
                    return;
                }
                if (!locilo) {
                    const t = izSimbolov(s, (_b = vrh().pisava) !== null && _b !== void 0 ? _b : "");
                    s = t.besedilo;
                    if (t.neprebrano)
                        sled.neprebrano = true;
                    if (v === "dvom" && s.trim() && z.skrita !== "skrito")
                        sled.pregled = true;
                    const { lega = 0 } = vrh();
                    if (/^\d/.test(s) && /\d/.test(o.zadnji) && lega !== o.lega)
                        s = `${lega > 0 ? "^" : lega < 0 ? "_" : " "}${s}`;
                    if (s)
                        o.lega = lega;
                    post.dodajBesedilo(o.mera, s, vrh());
                }
                else if (/^[\t\n]$/.test(s))
                    post.dodajBesedilo(o.mera, s, {});
                if (!s)
                    return;
                zaznamki.dodaj(s, raven());
                o.zadnji = s[s.length - 1];
                o.deli.push(s);
                if ((o.dolzina += s.length) <= znakov || z.deli)
                    return;
                if (huje(z.skrita, (_c = o.prikrit) !== null && _c !== void 0 ? _c : "vidno") !== "skrito")
                    izhod(zapisStevilke(o) + o.deli.join(""));
                (o.deli = []), (o.dolzina = 0), (o.skrito = true);
            };
            const odpriZgodbo = (vrsta, barve, skrita) => {
                var _a, _b, _c, _d;
                const spodaj = (_b = (_a = z.odstavki[z.odstavki.length - 1]) === null || _a === void 0 ? void 0 : _a.ozadje) !== null && _b !== void 0 ? _b : podlaga();
                const nova = novaZgodba(vrsta, [], [...new Set(barve.flatMap((b) => (b === "brez" ? spodaj : [b])))], huje(huje(z.skrita, vrh().skrit ? "skrito" : "vidno"), skrita));
                if (vrsta === "lik" && !barve.includes("brez"))
                    nova.podLikom = spodaj;
                nova.negotova = barve.includes("brez") && vrsta !== "opomba" && (skupine.length > 0 || drugihLikov() > (vrsta === "lik" ? 1 : 0));
                const { lik, sirina = 0, slog, navpicno } = (_c = liki[liki.length - 1]) !== null && _c !== void 0 ? _c : {};
                const { mere, stolpci } = slogi.slog(del, "graphic", slog);
                nova.prostor.sirina = vrsta === "opomba" ? zgodbe[0].prostor.sirina : lik && sirina > 0 ? sirina - robova(mere, "left", "right") : undefined;
                if (navpicno !== undefined && vrsta === "okvir")
                    nova.prostor.koraki = [];
                if (vrsta === "okvir")
                    nova.stolpec = stolpecOd(stolpci, (_d = nova.prostor.sirina) !== null && _d !== void 0 ? _d : 480);
                zgodbe.push(nova);
                z = nova;
            };
            const zapriZgodbo = () => {
                var _a, _b, _c, _d, _e;
                if (zgodbe.length < 2)
                    return;
                const { vrsta, deli, prostor: p, naPolnilu } = zgodbe.pop();
                z = zgodbe[zgodbe.length - 1];
                const besedilo = deli.join("").trim();
                if (!besedilo)
                    return;
                const [o, l] = [z.odstavki[z.odstavki.length - 1], vrsta === "opomba" ? undefined : liki[liki.length - 1]];
                if (l) {
                    l.lik.besedilo = true;
                    l.lik.vsebina = Math.max((_a = l.lik.vsebina) !== null && _a !== void 0 ? _a : 0, (_b = p.vsebina) !== null && _b !== void 0 ? _b : 0);
                    const cez = vrsta === "lik" && l.neprosojen && l.lik.visina > 0 && !/^true$/.test((_c = slogi.slog(del, "graphic", l.slog).mere["draw:auto-grow-height"]) !== null && _c !== void 0 ? _c : "") && post.pretesno(p, l.lik.visina);
                    const ozko = p.sirina !== undefined && p.sirina < 12 && ((_d = p.vsebina) !== null && _d !== void 0 ? _d : 0) > 3 * ((_e = p.vrstica) !== null && _e !== void 0 ? _e : 12);
                    if (l.navpicno !== undefined && vrsta === "okvir" && post.navpicnoTesno(p, l.navpicno))
                        sled.pregled = true;
                    if (l.dvom || cez || ozko || (l.brezPoti && naPolnilu) || (l.visina !== undefined && post.pretesno(p, l.visina)) || (vrsta === "okvir" && p.sirina !== undefined && p.sirina < 5))
                        sled.pregled = true;
                }
                if (vrsta === "opomba" && o)
                    pisiKos(` [opomba: ${besedilo.replace(/\s*\n\s*/g, " ")}]`, true, "vidno");
                else if (o)
                    o.polja.push(besedilo);
                else
                    izhod(`${besedilo}${prelom()}`);
            };
            const kljucPolja = (o) => { var _a; return `${o.ime.startsWith("text:user-field") ? "u" : "s"}:${(_a = atribut(o.notr, "text:name")) !== null && _a !== void 0 ? _a : ""}`; };
            const izFormule = (f) => {
                const m = /^(?:[\w-]+:)?\s*(?:(-?[\d.]+)|"([^"]*)")\s*$/.exec(f);
                return m ? (m[1] !== undefined ? { tip: "float", vrednost: m[1] } : { tip: "string", vrednost: m[2] }) : { tip: "formula" };
            };
            const vrednostIz = (o) => {
                var _a;
                const a = (ime) => atribut(o.notr, `office:${ime}`);
                const tip = (_a = a("value-type")) !== null && _a !== void 0 ? _a : "string";
                return { tip, vrednost: tip === "string" ? a("string-value") : /^(?:float|percentage|currency)$/.test(tip) ? a("value") : a(`${tip}-value`) };
            };
            const ustreza = (s, { tip, vrednost, besedilo }) => {
                if (besedilo !== undefined && strni(besedilo) === strni(s))
                    return true;
                if (vrednost === undefined)
                    return false;
                return tip === "string" ? strni(vrednost) === strni(s) : tip === "date" || tip === "time" ? svet.jeDatum(s) && svet.enakDatum(s, vrednost) : tip !== "boolean" && svet.enakoStevilo(s, Number(vrednost));
            };
            const zacniPolje = (o) => {
                var _a, _b;
                const a = (ime) => atribut(o.notr, `text:${ime}`);
                let vrsta = svet.vrstaPolja("odt", o.ime);
                if ((svet.stalno(o.ime) && a("fixed") === "true") || (/^text:(?:sequence|expression)$/.test(o.ime) && a("formula") === undefined))
                    vrsta = "*";
                else if (vrsta === "drugje") {
                    const oblika = a("reference-format");
                    if (oblika === "page" || /^text:(?:note|footnote|endnote)-ref$/.test(o.ime))
                        vrsta = "stran";
                    else if (oblika === "direction")
                        vrsta = "smer";
                }
                polja.push({ o, vrsta, od: (_b = (_a = z.odstavki[z.odstavki.length - 1]) === null || _a === void 0 ? void 0 : _a.deli.length) !== null && _b !== void 0 ? _b : 0, izbire: [] });
            };
            const izidPolja = ({ o, vrsta, izbire, izbrana }, s) => {
                var _a, _b, _c, _d, _e, _f, _g, _h;
                const a = (ime) => atribut(o.notr, `text:${ime}`);
                const primerjaj = (v) => { var _a; return ({ izid: v === undefined ? "skrito" : ustreza(s, v) ? "vidno" : "dvom", vrednost: (_a = v === null || v === void 0 ? void 0 : v.besedilo) !== null && _a !== void 0 ? _a : v === null || v === void 0 ? void 0 : v.vrednost }); };
                const [formula, ime] = [a("formula"), (_a = a("name")) !== null && _a !== void 0 ? _a : ""];
                if (o.ime === "text:drop-down") {
                    const v = (_b = izbrana !== null && izbrana !== void 0 ? izbrana : izbire[0]) !== null && _b !== void 0 ? _b : "";
                    return { izid: strni(v) === strni(s) ? "vidno" : "skrito", vrednost: v };
                }
                if (/^text:(?:user-field-(?:get|input)|variable-get)$/.test(o.ime))
                    return primerjaj(sled.vrednosti.get(kljucPolja(o)));
                if (o.ime === "text:expression")
                    return primerjaj(izFormule(formula));
                if (o.ime === "text:variable-set") {
                    const v = vrednostIz(o);
                    const izid = formula !== undefined && v.tip !== "string" ? primerjaj(izFormule(formula)) : v.tip === "string" && v.vrednost !== undefined ? primerjaj(v) : { izid: "vidno" };
                    sled.vrednosti.set(kljucPolja(o), { ...(formula !== undefined && v.tip !== "string" ? izFormule(formula) : v), ...(v.vrednost === undefined || ustreza(s, v) ? { besedilo: s } : {}) });
                    return izid;
                }
                if (o.ime === "text:bibliography-mark")
                    return { izid: strni(s).replace(/^\[|\]$/g, "") === ((_c = a("identifier")) !== null && _c !== void 0 ? _c : "") ? "vidno" : "dvom", vrednost: `[${(_d = a("identifier")) !== null && _d !== void 0 ? _d : ""}]` };
                if (o.ime === "text:user-defined") {
                    const v = (_e = sled.lastnost) === null || _e === void 0 ? void 0 : _e.call(sled, `user-defined:${ime}`);
                    return { izid: v !== undefined && ["string", "float", "date"].some((tip) => ustreza(s, { tip, vrednost: v })) ? "vidno" : "dvom", vrednost: v };
                }
                const lastnost = (_f = /^(?:lastnost|datum) (.+)$/.exec(vrsta)) === null || _f === void 0 ? void 0 : _f[1];
                const stevec = vrsta !== "stevec" ? undefined : stevecPolja(ime, (prej) => {
                    var _a, _b;
                    if (((_a = /^(?:[\w-]+:)?(.+?)\s*\+\s*1$/.exec(formula)) === null || _a === void 0 ? void 0 : _a[1]) === ime)
                        return [prej + 1, prej + 1];
                    const n = Number((_b = izFormule(formula).vrednost) !== null && _b !== void 0 ? _b : NaN);
                    return Number.isNaN(n) ? [1, 0] : [n, n];
                });
                return {
                    izid: svet.presodiPolje(vrsta, s, { lastnost: sled.lastnost, datoteka: sled.ime, datum: a("fixed") === "true" ? ((_g = a("date-value")) !== null && _g !== void 0 ? _g : a("time-value")) : undefined, polja: sled.polja, stevec }),
                    vrednost: lastnost === undefined ? undefined : (_h = sled.lastnost) === null || _h === void 0 ? void 0 : _h.call(sled, lastnost),
                };
            };
            const koncajPolje = () => {
                var _a;
                const [p, o] = [polja.pop(), z.odstavki[z.odstavki.length - 1]];
                if (!p || !o || p.vrsta === "*")
                    return;
                const s = o.deli.splice(p.od).join("");
                const { izid, vrednost } = izidPolja(p, s);
                const a = (ime) => atribut(p.o.notr, `text:${ime}`);
                let prikaz = s;
                if (!s.trim()) {
                    if (vidnostTu() === "skrito")
                        return void (sled.skrito || (sled.skrito = !!(vrednost === null || vrednost === void 0 ? void 0 : vrednost.trim())));
                    prikaz = vrednost !== null && vrednost !== void 0 ? vrednost : s;
                    if (vrednost === undefined && (izid === "dvom" || /^(?:samodejni datum|drugje|stevec)$/.test(p.vrsta)))
                        sled.neprebrano = true;
                }
                else if (izid === "skrito")
                    (sled.skrito = true), (prikaz = vrednost !== null && vrednost !== void 0 ? vrednost : "");
                else if (izid === "dvom")
                    sled.pregled = true;
                else if (izid === "datum")
                    prikaz = `${s.trimEnd()} [samodejni datum]${s.slice(s.trimEnd().length)}`;
                else if (izid === "drugje") {
                    const vrsta = a("reference-format") === "text" ? ({ "text:bookmark-ref": "b", "text:reference-ref": "r" })[p.o.ime] : a("reference-format") === "value" ? "q" : undefined;
                    sled.polja.sklici.push({ besedilo: s, cilj: vrsta && `${vrsta}:${(_a = a("ref-name")) !== null && _a !== void 0 ? _a : ""}` });
                }
                if (p.o.ime === "text:sequence" && a("ref-name") !== undefined)
                    sled.polja.cilji.set(`q:${a("ref-name")}`, strni(prikaz));
                if (!prikaz)
                    return;
                o.deli.push(prikaz);
                zaznamki.dodaj(prikaz, raven());
            };
            const neujemanjeCelice = (o, s) => {
                if (atribut(o.notr, "table:formula") !== undefined)
                    return true;
                const v = vrednostIz(o);
                return v.tip === "boolean" ? s.trim() !== "" : v.vrednost !== undefined && !ustreza(s, v);
            };
            const zacniZono = (o, vrsta, globina) => {
                if (!o.prazna)
                    (zona = globina + 1), (vrstaZone = vrsta);
            };
            const pogojna = (o, globina) => {
                const a = (ime) => atribut(o.notr, ime);
                if (o.ime === "text:hidden-paragraph") {
                    const p = pogojOdt(a("text:condition"), predpone);
                    const odst = z.odstavki[z.odstavki.length - 1];
                    if (odst && p !== false)
                        odst.prikrit = p === true ? "skrito" : "dvom";
                    return zacniZono(o, "skrito", globina), true;
                }
                if (POGOJNA.has(o.ime)) {
                    const p = pogojOdt(a("text:condition"), predpone);
                    const vrednost = a(o.ime === "text:hidden-text" ? "text:string-value" : p === undefined ? "" : `text:string-value-if-${p}`);
                    if (o.ime === "text:hidden-text" && p === true) {
                        if ((vrednost !== null && vrednost !== void 0 ? vrednost : "").trim())
                            sled.skrito = true;
                        return zacniZono(o, "skrito", globina), true;
                    }
                    if (vrednost !== undefined)
                        return pisi(vrednost, p === undefined ? huje(vidnostTu(), "dvom") : undefined), zacniZono(o, "", globina), true;
                    if (o.prazna)
                        return (sled.neprebrano = true);
                    z.ravni.push({ videz: p === undefined ? { ...vrh(), dvom: true } : vrh() });
                    return pogojnaBesedila.push(globina + 1), true;
                }
                if (svet.jePolje(o.ime) && a("text:display") === "none") {
                    if (o.ime === "text:variable-set")
                        sled.vrednosti.set(kljucPolja(o), a("text:formula") !== undefined ? izFormule(a("text:formula")) : vrednostIz(o));
                    return zacniZono(o, "skrito", globina), true;
                }
                return false;
            };
            const stevila = (v) => { var _a; return ((_a = v === null || v === void 0 ? void 0 : v.match(/-?[\d.]+/g)) !== null && _a !== void 0 ? _a : []).map(Number); };
            const polnaGeometrija = (o) => {
                var _a, _b, _c;
                const [pot, okno] = [atribut(o.notr, "draw:enhanced-path"), stevila(atribut(o.notr, "svg:viewBox"))];
                if (svet.oblika((_a = atribut(o.notr, "draw:type")) !== null && _a !== void 0 ? _a : "") !== "polna")
                    return false;
                if (pot === undefined)
                    return true;
                return !pot.includes("F") && /[LCTUABWVXYQG]/.test(pot) && (/[?$]/.test(pot) || Math.max(...stevila(pot)) >= 0.45 * Math.max((_b = okno[2]) !== null && _b !== void 0 ? _b : 0, (_c = okno[3]) !== null && _c !== void 0 ? _c : 0));
            };
            const obmocjeVLiku = (o) => {
                const [obmocje, okno] = [atribut(o.notr, "draw:text-areas"), stevila(atribut(o.notr, "svg:viewBox"))];
                if (!obmocje || /[^-\d.\s]/.test(obmocje))
                    return true;
                const [[x0 = 0, y0 = 0, x1 = 0, y1 = 0], [ox = 0, oy = 0, w = 0, h = 0]] = [stevila(obmocje), okno];
                return !w || (x0 >= ox && y0 >= oy && x1 <= ox + w && y1 <= oy + h && x1 - x0 >= w / 10);
            };
            const samostojni = (o, stars) => {
                var _a, _b, _c, _d, _e, _f, _g, _h;
                const zaznamek = /^text:(bookmark|reference-mark)(-start|-end)?$/.exec(o.ime);
                if (o.ime === "text:s")
                    pisiKos(" ".repeat(Math.min(200, Math.max(1, Number((_a = atribut(o.notr, "text:c")) !== null && _a !== void 0 ? _a : 1) || 1))), true, vidnostTu());
                else if (o.ime === "text:tab")
                    pisiKos("\t", true, vidnostTu());
                else if (o.ime === "text:line-break") {
                    pisiKos(prelom(), true, vidnostTu());
                    const odst = z.odstavki[z.odstavki.length - 1];
                    if (odst)
                        odst.mera.prelomov++;
                }
                else if (o.ime === "draw:enhanced-geometry" && z.vrsta === "lik") {
                    liki[liki.length - 1].brezPoti = false;
                    if ((svet.oblika((_b = atribut(o.notr, "draw:type")) !== null && _b !== void 0 ? _b : "non-primitive") === "neznana" || (z.naPolnilu && !polnaGeometrija(o)) || !obmocjeVLiku(o)) && z.deli.some((d) => d.trim()))
                        sled.pregled = true;
                }
                else if (zaznamek) {
                    const ime = `${zaznamek[1][0]}:${(_c = atribut(o.notr, "text:name")) !== null && _c !== void 0 ? _c : ""}`;
                    if (zaznamek[2] === "-start")
                        zaznamki.zacni(ime, ime, raven());
                    else if (zaznamek[2] === "-end")
                        zaznamki.koncaj(ime);
                    else
                        sled.polja.cilji.set(ime, "");
                }
                else if (o.ime === "text:label") {
                    const p = polja[polja.length - 1];
                    p === null || p === void 0 ? void 0 : p.izbire.push((_d = atribut(o.notr, "text:value")) !== null && _d !== void 0 ? _d : "");
                    if (p && atribut(o.notr, "text:current-selected") === "true")
                        (_e = p.izbrana) !== null && _e !== void 0 ? _e : (p.izbrana = (_f = atribut(o.notr, "text:value")) !== null && _f !== void 0 ? _f : "");
                }
                else if (o.ime === "table:table-column") {
                    const [t, { mere }] = [z.tabele[z.tabele.length - 1], uporabi("table-column", o)];
                    const stolpec = { sirina: dolzina(mere["style:column-width"]), delez: /^\d+\*$/.test((_g = mere["style:rel-column-width"]) !== null && _g !== void 0 ? _g : "") ? Number.parseInt(mere["style:rel-column-width"]) : undefined };
                    if (t)
                        t.sirine = undefined;
                    for (let i = Math.min(1000 - ((_h = t === null || t === void 0 ? void 0 : t.stolpci.length) !== null && _h !== void 0 ? _h : 0), ponovitev(o, "columns")); t && i > 0; i--)
                        t.stolpci.push(stolpec), t.privzeti.push(atribut(o.notr, "table:default-cell-style-name"));
                }
                else if (DRUGJE.has(o.ime) || o.ime === "draw:image") {
                    const l = liki[liki.length - 1];
                    if (stars === "draw:frame" && l)
                        l.vsebin++, (l.neprosojen = true);
                    sled.polja.prelomov++;
                    if (o.ime !== "draw:image")
                        sled.neprebrano = true;
                    else if (!glave)
                        sled.slika = true;
                }
            };
            const uporabi = (druzina, o) => {
                var _a;
                const t = druzina === "table-cell" ? z.tabele[z.tabele.length - 1] : undefined;
                const s = slogi.slog(del, druzina, (_a = atribut(o.notr, druzina === "section" ? "text:style-name" : "table:style-name")) !== null && _a !== void 0 ? _a : t === null || t === void 0 ? void 0 : t.privzeti[t.mreza]);
                if (s.dvom)
                    sled.pregled = true;
                return s;
            };
            const ponovitev = (o, kaj) => { var _a; return Math.max(1, Number((_a = atribut(o.notr, `table:number-${kaj}-repeated`)) !== null && _a !== void 0 ? _a : 1) || 1); };
            const odpriSeznam = (o) => {
                var _a, _b, _c;
                const zunanji = z.seznami[z.seznami.length - 1];
                const slog = (_a = atribut(o.notr, "text:style-name")) !== null && _a !== void 0 ? _a : zunanji === null || zunanji === void 0 ? void 0 : zunanji.slog;
                let s = zunanji === null || zunanji === void 0 ? void 0 : zunanji.s;
                let negotov = (_b = zunanji === null || zunanji === void 0 ? void 0 : zunanji.negotov) !== null && _b !== void 0 ? _b : false;
                const nadaljuj = atribut(o.notr, "text:continue-numbering");
                let znova = false;
                if (s && zunanji) {
                    zunanji.podseznamov = ((_c = zunanji.podseznamov) !== null && _c !== void 0 ? _c : 0) + 1;
                    znova = nadaljuj !== undefined ? nadaljuj !== "true" : zunanji.podseznamov > 1 || !!zunanji.znova;
                    zunanji.prvi = zunanji.znova = false;
                }
                else {
                    const id = atribut(o.notr, "text:continue-list");
                    const prej = id !== undefined ? poId.get(id) : nadaljuj === "true" && (zadnjiSeznam === null || zadnjiSeznam === void 0 ? void 0 : zadnjiSeznam.slog) === slog ? zadnjiSeznam : undefined;
                    negotov = prej ? prej.zgodba !== z : id !== undefined;
                    s = prej && !negotov ? prej : { pot: [], slog, koren: slogiSeznamov.has(slog) ? undefined : slog, zgodba: z };
                    slogiSeznamov.add(slog);
                    zadnjiSeznam = s;
                }
                for (const ime of ["xml:id", "text:id"]) {
                    const id = atribut(o.notr, ime);
                    if (id !== undefined)
                        poId.set(id, s);
                }
                z.seznami.push({ s, slog, prvi: false, negotov, znova });
            };
            const odpri = (o) => {
                var _a, _b, _c, _d, _e, _f, _g, _h;
                const a = (ime) => atribut(o.notr, ime);
                switch (o.ime) {
                    case "text:p":
                    case "text:h":
                        zacniOdstavek(o);
                        return o.prazna ? koncajOdstavek() : undefined;
                    case "text:list":
                        return o.prazna ? undefined : odpriSeznam(o);
                    case "text:numbered-paragraph": {
                        if (o.prazna)
                            return;
                        const id = `np:${(_a = a("text:list-id")) !== null && _a !== void 0 ? _a : ""}`;
                        const s = (_b = poId.get(id)) !== null && _b !== void 0 ? _b : { pot: [], slog: a("text:style-name"), zgodba: z };
                        poId.set(id, s);
                        for (let l = 1; l < (Number(a("text:level")) || 1); l++)
                            z.seznami.push({ s, slog: a("text:style-name"), prvi: false, negotov: false });
                        z.seznami.push({ s, slog: a("text:style-name"), prvi: true, zacetek: a("text:start-value") === undefined ? undefined : Number(a("text:start-value")), negotov: s.zgodba !== z });
                        return;
                    }
                    case "text:list-item":
                    case "text:list-header": {
                        const s = z.seznami[z.seznami.length - 1];
                        if (s)
                            (s.prvi = o.ime === "text:list-item"), (s.podseznamov = 0), (s.zacetek = a("text:start-value") === undefined ? undefined : Number(a("text:start-value")));
                        return;
                    }
                    case "text:section": {
                        if (o.prazna)
                            return;
                        const prikaz = a("text:display");
                        const pogoj = pogojOdt(a("text:condition"), predpone);
                        const skrita = prikaz === "none" ? "skrito" : prikaz !== "condition" ? "vidno" : a("text:condition") === undefined || pogoj === true ? "skrito" : pogoj === false ? "vidno" : "dvom";
                        odseki.push({ skrita: z.skrita, stolpec: z.stolpec, odsek: z.odsek, polje: z.polje });
                        z.skrita = huje(z.skrita, skrita);
                        odpriOdsek(uporabi("section", o));
                        return;
                    }
                    case "table:table": {
                        if (o.prazna)
                            return;
                        const slog = uporabi("table", o);
                        if (z.vrsta === "telo" && !glave)
                            naStran(slog);
                        z.tabele.push({ slog, stolpci: [], privzeti: [], mreza: 0, visina: 0, navpicne: [], zasedeni: [], vrst: 0 });
                        return void naPodlago(slog.ozadje);
                    }
                    case "table:table-row": {
                        if (o.prazna)
                            return;
                        const [t, vrstica] = [z.tabele[z.tabele.length - 1], uporabi("table-row", o)];
                        if (t)
                            (t.vrstica = vrstica), (t.mreza = 0), (t.visina = 0), (t.navpicne = []), t.vrst++;
                        celice.push({ ponovljena: ponovitev(o, "rows") > 1, besedilo: false, deli: [] });
                        return void naPodlago(vrstica.ozadje);
                    }
                    case "table:table-cell": {
                        const t = z.tabele[z.tabele.length - 1];
                        if (t)
                            while (((_c = t.zasedeni[t.mreza]) !== null && _c !== void 0 ? _c : 0) >= t.vrst)
                                t.mreza++;
                        const slog = uporabi("table-cell", o);
                        const smer = smerPisave(slog.mere);
                        const [desno, dol] = ["columns", "rows"].map((kaj) => Number(a(`table:number-${kaj}-spanned`)) || 1);
                        const sirina = (t ? vsota(sirine(t).slice(t.mreza, t.mreza + desno)) : 480) - robova(slog.mere, "left", "right");
                        if (t && (desno > 1 || dol > 1))
                            for (let i = 0; i < Math.min(desno, 1000); i++)
                                t.zasedeni[t.mreza + i] = t.vrst + dol - 1;
                        const brezProstora = !!t && t.mreza > 0 && t.mreza >= t.stolpci.length ? true : !!(t === null || t === void 0 ? void 0 : t.stolpci.length) && sirina < 1;
                        celice.push({ ponovljena: ponovitev(o, "columns") > 1, besedilo: false, vrednost: /office:|table:formula/.test(o.notr) ? o : undefined, deli: [], brezProstora, vrh: dolzina(slog.mere["fo:padding-top"]), navpicno: NAVPICNO.test(smer) });
                        if (/^rl/.test(smer))
                            sled.pregled = true;
                        z.celice.push({ y: 0, sirina: Math.max(0.01, sirina), koraki: NAVPICNO.test(smer) ? [] : undefined });
                        if (tabele)
                            celic++;
                        naPodlago(slog.ozadje);
                        if (o.prazna)
                            for (let i = Math.min(100, ponovitev(o, "columns")); i > 0; i--)
                                i === 1 ? zapri(o) : tabele && izhod(" | ");
                        return;
                    }
                    case "draw:frame":
                        return void (!o.prazna && liki.push(novLik(o, slogi.jeOkvir(del, a("draw:style-name")))));
                    case "draw:text-box": {
                        const f = liki[liki.length - 1];
                        const vrsta = slogi.jeOkvir(del, f === null || f === void 0 ? void 0 : f.slog) ? "okvir" : "lik";
                        if (o.prazna)
                            return;
                        const drugi = !!f && f.vsebin++ > 0;
                        if (f && vrsta === "okvir") {
                            const { mere } = slogi.slog(del, "graphic", f.slog);
                            const [notri, najmanj] = [f.lik.visina ? f.lik.visina - robova(mere, "top", "bottom") : undefined, dolzina(a("fo:min-height"))];
                            f.visina = najmanj === undefined ? notri : dolzina(a("fo:max-height"));
                            if (NAVPICNO.test(smerPisave(mere)))
                                (f.visina = undefined), (f.navpicno = (_d = najmanj !== null && najmanj !== void 0 ? najmanj : notri) !== null && _d !== void 0 ? _d : 0);
                        }
                        else if (f)
                            f.visina = skrceno(f);
                        if (f && !f.sirina && (vrsta === "lik" || a("fo:min-width") === undefined))
                            f.dvom = true;
                        return odpriZgodbo(vrsta, slogi.polnilo(del, f === null || f === void 0 ? void 0 : f.slog, vrsta === "lik"), drugi ? "skrito" : ((_e = f === null || f === void 0 ? void 0 : f.skrit) !== null && _e !== void 0 ? _e : "vidno"));
                    }
                    case "text:note-body":
                        return o.prazna ? undefined : odpriZgodbo("opomba", zgodbe[0].podlage[0], "vidno");
                }
                if (ODSEK.test(o.ime)) {
                    if (o.prazna)
                        return;
                    odseki.push({ skrita: z.skrita, stolpec: z.stolpec, odsek: z.odsek, polje: z.polje });
                    return odpriOdsek(uporabi("section", o));
                }
                if (LIK.test(o.ime)) {
                    const l = novLik(o, false);
                    liki.push(l);
                    if (o.prazna)
                        return zapriLik();
                    const { mere } = slogi.slog(del, "graphic", l.slog);
                    const stalen = slogi.jeOkvir(del, l.slog) && mere["draw:auto-grow-height"] === "false" && l.lik.visina > 0 ? l.lik.visina - robova(mere, "top", "bottom") : undefined;
                    l.visina = (_f = skrceno(l)) !== null && _f !== void 0 ? _f : (/%$/.test((_g = a("style:rel-height")) !== null && _g !== void 0 ? _g : "") ? l.lik.visina : stalen);
                    if (stalen !== undefined && l.neprosojen && slogi.cezBesedilo(del, l.slog))
                        l.dvom = true;
                    const izOdstavka = slogi.slog(del, "paragraph", a("draw:text-style-name")).ozadje;
                    const barve = [...slogi.polnilo(del, l.slog, true), ...(izOdstavka === undefined ? [] : [izOdstavka]), ...(/^draw:(?:custom-shape|rect|ellipse|circle|caption)$/.test(o.ime) ? [] : ["brez"])];
                    return odpriZgodbo("lik", [...new Set(barve)], l.skrit);
                }
                if (o.ime === "draw:g")
                    return void (!o.prazna && skupine.push(o));
                if (!jeVrsticni(o.ime))
                    return;
                if (svet.jePolje(o.ime)) {
                    zacniPolje(o);
                    if (o.prazna)
                        return koncajPolje();
                }
                if (o.prazna)
                    return;
                const stil = o.ime === "text:span" ? del : /^text:(?:a|ruby-text)$/.test(o.ime) ? "" : undefined;
                const { vLiku } = (_h = z.ravni[z.ravni.length - 1]) !== null && _h !== void 0 ? _h : {};
                z.ravni.push({ videz: stil === undefined ? vrh() : cez(slogi.slog(stil, "text", a("text:style-name")).videz, vrh()), vLiku: vLiku && (stil ? cez(slogi.samodejni(stil, "text", a("text:style-name")), vLiku) : vLiku) });
            };
            const odpriOdsek = (slog) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
                const polje = ((_a = prostor().sirina) !== null && _a !== void 0 ? _a : 480) - ((_b = slog.zamik.levo) !== null && _b !== void 0 ? _b : 0) - ((_c = slog.zamik.desno) !== null && _c !== void 0 ? _c : 0);
                if (Math.min((_d = slog.zamik.levo) !== null && _d !== void 0 ? _d : 0, (_e = slog.zamik.desno) !== null && _e !== void 0 ? _e : 0) < -12)
                    sled.pregled = true;
                if (((_g = (_f = slog.stolpci) === null || _f === void 0 ? void 0 : _f.stevilo) !== null && _g !== void 0 ? _g : 1) > 1 && ((_k = (_j = (_h = slogi.strani.get(stran)) === null || _h === void 0 ? void 0 : _h.stolpci) === null || _j === void 0 ? void 0 : _j.stevilo) !== null && _k !== void 0 ? _k : 1) > 1)
                    sled.pregled = true;
                (z.odsek = slog.zamik), (z.stolpec = (_l = stolpecOd(slog.stolpci, polje)) !== null && _l !== void 0 ? _l : (polje < post.OZEK ? polje : z.stolpec)), (z.polje = Math.max(1, Math.min(polje, (_m = z.stolpec) !== null && _m !== void 0 ? _m : polje)));
                naPodlago(slog.ozadje);
            };
            const skrceno = (l) => {
                var _a;
                const { mere } = slogi.slog(del, "graphic", l.slog);
                return /^(?:true|all|shrink-to-fit)$/.test((_a = mere["draw:fit-to-size"]) !== null && _a !== void 0 ? _a : "") && l.lik.visina > 0 ? 6 * l.lik.visina : undefined;
            };
            const zapri = (o) => {
                var _a, _b, _c, _d, _e;
                switch (o.ime) {
                    case "text:p":
                    case "text:h":
                        return koncajOdstavek();
                    case "text:list":
                        return void z.seznami.pop();
                    case "text:numbered-paragraph":
                        return void (z.seznami = []);
                    case "text:list-item":
                    case "text:list-header": {
                        const s = z.seznami[z.seznami.length - 1];
                        if (s)
                            s.prvi = false;
                        return;
                    }
                    case "text:section":
                        z.podlage.pop();
                        Object.assign(z, odseki.pop());
                        return;
                    case "table:table":
                        z.tabele.pop();
                        return void z.podlage.pop();
                    case "table:table-row":
                    case "table:table-cell": {
                        z.podlage.pop();
                        const [c, t] = [celice.pop(), z.tabele[z.tabele.length - 1]];
                        const stalna = dolzina((_a = t === null || t === void 0 ? void 0 : t.vrstica) === null || _a === void 0 ? void 0 : _a.mere["style:row-height"]);
                        if (o.ime === "table:table-cell") {
                            const p = z.celice.pop();
                            if ((c === null || c === void 0 ? void 0 : c.vrednost) && neujemanjeCelice(c.vrednost, c.deli.join(" ")))
                                sled.pregled = true;
                            if ((p === null || p === void 0 ? void 0 : p.vsebina) && (c === null || c === void 0 ? void 0 : c.navpicno))
                                t === null || t === void 0 ? void 0 : t.navpicne.push(p);
                            else if ((p === null || p === void 0 ? void 0 : p.vsebina) && stalna !== undefined && post.tesnaVrstica(p, stalna - ((_b = c === null || c === void 0 ? void 0 : c.vrh) !== null && _b !== void 0 ? _b : 0)))
                                sled.pregled = true;
                            if (t)
                                (t.mreza += ponovitev(o, "columns")), (t.visina = Math.max(t.visina, (c === null || c === void 0 ? void 0 : c.navpicno) ? 0 : ((_c = p === null || p === void 0 ? void 0 : p.y) !== null && _c !== void 0 ? _c : 0)));
                        }
                        else if (t) {
                            const visina = stalna !== null && stalna !== void 0 ? stalna : Math.max(t.visina, (_e = dolzina((_d = t.vrstica) === null || _d === void 0 ? void 0 : _d.mere["style:min-row-height"])) !== null && _e !== void 0 ? _e : 0);
                            if (t.navpicne.some((p) => post.navpicnoTesno(p, visina)))
                                sled.pregled = true;
                            post.dodajVisino(prostor(), visina);
                        }
                        if ((c === null || c === void 0 ? void 0 : c.besedilo) && c.ponovljena)
                            sled.neprebrano = true;
                        if ((c === null || c === void 0 ? void 0 : c.besedilo) && celice.length)
                            celice[celice.length - 1].besedilo = true;
                        if (!tabele)
                            return;
                        if (o.ime === "table:table-cell")
                            celic = Math.max(0, celic - 1);
                        return izhod(o.ime === "table:table-cell" ? " | " : prelom());
                    }
                    case "draw:frame":
                        return zapriLik();
                    case "draw:text-box":
                    case "text:note-body":
                        return zapriZgodbo();
                }
                if (ODSEK.test(o.ime))
                    return z.podlage.pop(), void Object.assign(z, odseki.pop());
                if (LIK.test(o.ime))
                    return zapriZgodbo(), zapriLik();
                if (o.ime === "draw:g")
                    return void skupine.pop();
                if (!jeVrsticni(o.ime))
                    return;
                if (svet.jePolje(o.ime))
                    koncajPolje();
                z.ravni.pop();
            };
            const odpriGlavo = (o, vrsta, posebna) => {
                var _a, _b, _c;
                const [s, m] = [slogi.strani.get(glavna), mereStrani(glavna)];
                const podrocje = vrsta === "header" ? s === null || s === void 0 ? void 0 : s.glava : s === null || s === void 0 ? void 0 : s.noga;
                z = zgodbe[0] = novaZgodba("telo", [], (podrocje === null || podrocje === void 0 ? void 0 : podrocje.barva) ? [podrocje.barva] : ((_a = s === null || s === void 0 ? void 0 : s.ozadje) !== null && _a !== void 0 ? _a : ["ffffff"]), atribut(o.notr, "style:display") === "false" ? "skrito" : "vidno");
                z.prostor.sirina = m.sirina - m.levo - m.desno - ((_b = podrocje === null || podrocje === void 0 ? void 0 : podrocje.levo) !== null && _b !== void 0 ? _b : 0) - ((_c = podrocje === null || podrocje === void 0 ? void 0 : podrocje.desno) !== null && _c !== void 0 ? _c : 0);
                z.odsek = podrocje && { levo: podrocje.levo, desno: podrocje.desno };
                glava = { dvom: glave.get(glavna) < (posebna === "-left" || (posebna === undefined && (podrocje === null || podrocje === void 0 ? void 0 : podrocje.prva)) ? 2 : 1), visina: podrocje === null || podrocje === void 0 ? void 0 : podrocje.visina };
                rob = post.novRob();
            };
            const koncajGlavo = ({ dvom, visina }) => {
                var _a;
                const besedilo = z.deli.join("").trim();
                if (!besedilo)
                    return;
                if (((_a = slogi.strani.get(glavna)) === null || _a === void 0 ? void 0 : _a.dvom) || (visina !== undefined && post.pretesno(z.prostor, visina)) || z.prostor.sirina < 10 || post.presodiStran(rob, mereStrani(glavna), true))
                    sled.pregled = true;
                sled.glave.push({ besedilo, dvom });
                ven.dodaj(`${besedilo}\n`);
            };
            const neznan = presojevalec();
            const izid = ven.zakljuci(() => {
                prehodiXml(xml, rok, (o, sklad) => {
                    var _a, _b;
                    const n = sklad.length;
                    if (!n && !o.zapira)
                        predpone = o.notr.includes("xmlns") ? new Set(atributi(o.notr).flatMap(([ime, v]) => (ime.startsWith("xmlns:") && v === "http://openoffice.org/2004/writer" ? [ime.slice(6)] : []))) : new Set(["ooow"]);
                    if (!aktivno) {
                        if (o.zapira || o.prazna)
                            return;
                        if (o.ime === "style:master-page")
                            glavna = (_a = atribut(o.notr, "style:name")) !== null && _a !== void 0 ? _a : "";
                        if (!glave) {
                            if (o.ime === "office:text" || o.ime === "office:body")
                                aktivno = n + 1;
                            return;
                        }
                        const m = /^style:(header|footer)(-left|-first)?$/.exec(o.ime);
                        if (!m || !glave.has(glavna))
                            return;
                        aktivno = n + 1;
                        return odpriGlavo(o, m[1], m[2]);
                    }
                    if (o.zapira) {
                        if (aktivno === n + 1)
                            return (aktivno = zona = 0), glava ? koncajGlavo(glava) : undefined;
                        if (zona)
                            return void (zona === n + 1 && (zona = 0));
                        if (pogojnaBesedila[pogojnaBesedila.length - 1] === n + 1)
                            return pogojnaBesedila.pop(), void z.ravni.pop();
                        return zapri(o);
                    }
                    if (o.ime === "text:user-field-decl")
                        sled.vrednosti.set(kljucPolja(o), atribut(o.notr, "text:formula") !== undefined ? izFormule(atribut(o.notr, "text:formula")) : vrednostIz(o));
                    if (zona)
                        return;
                    const stars = (_b = sklad[n - 1]) !== null && _b !== void 0 ? _b : "";
                    if (neznan(o, sklad))
                        sled.pregled = true;
                    if (pogojna(o, n))
                        return;
                    if (jeNosilec(o.ime, stars))
                        return odpri(o);
                    samostojni(o, stars);
                    if (o.ime === "table:covered-table-cell" && stars === "table:table-row") {
                        const t = z.tabele[z.tabele.length - 1];
                        if (t)
                            t.mreza += ponovitev(o, "columns");
                        for (let i = Math.min(100, ponovitev(o, "columns")); tabele && i > 0; i--)
                            izhod(" | ");
                    }
                    zacniZono(o, OPIS.has(o.ime) ? "" : NEVIDNO.has(o.ime) ? "skrito" : "neprebrano", n);
                }, (s, stars) => {
                    var _a;
                    if (!aktivno)
                        return;
                    if (!zona && (jeVrsticni(stars) || POGOJNA.has(stars))) {
                        let t = odkodirajXml(s);
                        if (/[\t\r\n]| {2}/.test(t))
                            t = t.replace(/[ \t\r\n]+/g, " ");
                        return pisi(((_a = z.odstavki[z.odstavki.length - 1]) === null || _a === void 0 ? void 0 : _a.dolzina) ? t : t.trimStart());
                    }
                    if (!s.trim() || brezBesedila(stars))
                        return;
                    if (zona && vrstaZone !== "neprebrano") {
                        if (vrstaZone === "skrito")
                            sled.skrito = true;
                    }
                    else
                        sled.neprebrano = true;
                }, () => aktivno && (sled.neprebrano = true));
            });
            if (!glave && !prviOdstavek)
                konecOdseka();
            return izid;
        }
        return { besediloOdt, novaSledOdt };
    })(xml, vid, svet, post, slogiOdt);
    const tabele = (function jedroTabel(x, vid) {
        const CELICA = 10000;
        const CELIC = 1000;
        const { Napaka, DOVOLJ, preveriRok, odkodirajXml, atribut, vklopljeno, prehodiXml } = x;
        const { hex, mesaj, osvetli, presodi, zdruzi } = vid;
        function tabela(znakov, rok) {
            const vrstice = [];
            let celice = [];
            let skupaj = 0;
            let skrajsano = false;
            return {
                vrstice,
                celica(c) {
                    if (c.length > CELICA)
                        throw new Napaka("bomba");
                    if (celice.length >= CELIC)
                        throw new Napaka("bomba");
                    skupaj += c.length + (celice.length ? 3 : vrstice.length ? 1 : 0);
                    celice.push(c);
                    preveriRok(rok);
                    if (skupaj > znakov) {
                        skrajsano = true;
                        throw DOVOLJ;
                    }
                },
                vrstica() {
                    if (celice.length)
                        vrstice.push(celice);
                    celice = [];
                    preveriRok(rok);
                },
                zakljuci(delo) {
                    try {
                        delo();
                        if (celice.length)
                            vrstice.push(celice);
                    }
                    catch (e) {
                        if (e !== DOVOLJ)
                            throw e;
                        if (celice.length)
                            vrstice.push(celice);
                    }
                    return { vrstice, skrajsano };
                },
            };
        }
        const odkodiraj = (s) => {
            const t = odkodirajXml(s);
            return t.includes("_x") ? t.replace(/_x([0-9A-Fa-f]{4})_/g, (_, k) => String.fromCharCode(parseInt(k, 16))) : t;
        };
        function nizXlsx(barva) {
            let deli = [];
            let tren = { t: "" };
            let dolzina = 0;
            return {
                zacni: () => void ((deli = []), (tren = { t: "" }), (dolzina = 0)),
                oznaka(o, stars) {
                    if (o.ime === "r")
                        deli.push((tren = { t: "" }));
                    else if (!o.zapira && stars === "rPr" && o.ime === "color")
                        tren.barva = barva(o);
                    else if (!o.zapira && stars === "rPr" && o.ime === "sz")
                        tren.pt = Number(atribut(o.notr, "val"));
                },
                dodaj(s) {
                    dolzina += s.length;
                    if (!deli.length || deli[deli.length - 1] !== tren)
                        deli.push(tren);
                    if (dolzina <= CELICA)
                        tren.t += odkodiraj(s);
                },
                koncaj: () => (dolzina > CELICA ? null : deli.some((d) => d.barva !== undefined || d.pt !== undefined) ? deli : deli.map((d) => d.t).join("")),
            };
        }
        function niziXlsx(xml, rok, barva) {
            const nizi = [];
            const niz = nizXlsx(barva);
            let rph = 0;
            if (!xml)
                return nizi;
            prehodiXml(xml, rok, (o, sklad) => {
                if (o.ime === "si") {
                    if (o.prazna)
                        nizi.push("");
                    else if (o.zapira)
                        nizi.push(niz.koncaj());
                    else
                        niz.zacni();
                }
                else if (o.ime === "rPh") {
                    if (!o.prazna)
                        rph = Math.max(0, rph + (o.zapira ? -1 : 1));
                }
                else if (!rph)
                    niz.oznaka(o, sklad[sklad.length - 1]);
            }, (s, stars) => void (rph || stars !== "t" || niz.dodaj(s)));
            return nizi;
        }
        const BARVE_OBLIK = { black: "000000", white: "ffffff", red: "ff0000", green: "00ff00", blue: "0000ff", yellow: "ffff00", magenta: "ff00ff", cyan: "00ffff" };
        const VGRAJENE = new Map([
            [1, "0"], [2, "0.00"], [3, "#,##0"], [4, "#,##0.00"], [9, "0%"], [10, "0.00%"], [11, "0.00E+00"], [12, "# ?/?"], [13, "# ??/??"], [37, "#,##0;-#,##0"], [38, "#,##0;-#,##0"], [39, "#,##0.00;-#,##0.00"], [40, "#,##0.00;-#,##0.00"],
            [41, "#,##0"], [43, "#,##0.00"], [46, "[h]:mm:ss"], [48, "##0.0E+0"], [49, "@"], ...[5, 6, 42].map((i) => [i, '#,##0" (valuta sistema)"']), ...[7, 8, 44].map((i) => [i, '#,##0.00" (valuta sistema)"']),
            ...[14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58].map((i) => [i, "yyyy"]),
        ]);
        const SPLOSNA = { odseki: [], vrsta: "" };
        function razcleniObliko(koda) {
            var _a, _b;
            if (!koda || /^general$/i.test(koda))
                return SPLOSNA;
            if (koda.length > 1000)
                return { odseki: [], vrsta: "", neznana: true };
            const odseki = [];
            let zetoni = [];
            let o = { zetoni };
            let trajanje = false;
            const dobesedno = (s) => void (s && zetoni.push(["l", s]));
            const koncaj = () => void (odseki.push(o), (zetoni = []), (o = { zetoni }));
            for (let i = 0; i < koda.length; i++) {
                const z = koda[i];
                if (z === '"') {
                    const k = koda.indexOf('"', i + 1);
                    dobesedno(koda.slice(i + 1, k < 0 ? koda.length : k));
                    i = k < 0 ? koda.length : k;
                }
                else if (z === "\\")
                    dobesedno((_a = koda[++i]) !== null && _a !== void 0 ? _a : "");
                else if (z === "_")
                    i++, dobesedno(" ");
                else if (z === "*")
                    i++;
                else if (z === ";")
                    koncaj();
                else if (z === "[") {
                    const k = koda.indexOf("]", i);
                    const notri = koda.slice(i + 1, k < 0 ? koda.length : k);
                    i = k < 0 ? koda.length : k;
                    const pogoj = /^(<=|>=|<>|<|>|=)\s*(-?\d+(?:\.\d+)?)$/.exec(notri);
                    const barva = /^(?:(black|white|red|green|blue|yellow|magenta|cyan)|color ?(\d+))$/i.exec(notri);
                    if (notri[0] === "$")
                        dobesedno(notri.slice(1).split("-")[0]);
                    else if (pogoj)
                        o.pogoj = { op: pogoj[1], meja: Number(pogoj[2]) };
                    else if (/^(?:h+|m+|s+)$/i.test(notri))
                        (trajanje = true), zetoni.push(["d", notri]);
                    else if (barva)
                        o.barva = barva[1] ? BARVE_OBLIK[barva[1].toLowerCase()] : PALETA.slice((Number(barva[2]) - 1) * 6).slice(0, 6) || "?";
                }
                else if (/^general/i.test(koda.slice(i, i + 7)))
                    (i += 6), zetoni.push(["G", ""]);
                else if (z === "0" || z === "#" || z === "?")
                    zetoni.push(["s", z]);
                else if (z === "." || z === "," || z === "%" || z === "/" || z === "@")
                    zetoni.push([z, z]);
                else if ((z === "E" || z === "e") && /[+-]/.test((_b = koda[i + 1]) !== null && _b !== void 0 ? _b : ""))
                    i++, zetoni.push(["E", z]);
                else if (/^(?:am\/pm|a\/p)/i.test(koda.slice(i, i + 5)))
                    (i += /^am/i.test(koda.slice(i)) ? 4 : 2), zetoni.push(["d", "a"]);
                else if (/[dmyhsbeg]/i.test(z) && !zetoni.some(([v]) => v === "s"))
                    zetoni.push(["d", z.toLowerCase()]);
                else
                    dobesedno(z);
            }
            koncaj();
            const ima = (v) => odseki.some((y) => y.zetoni.some(([w]) => w === v));
            return { odseki, vrsta: trajanje ? "trajanje" : ima("d") ? "datum" : ima("%") ? "odstotek" : "" };
        }
        function odsekStevila({ odseki }, n) {
            const zadnji = odseki.length - 1;
            const a = odseki.length > 3 || (zadnji > 0 && odseki[zadnji].zetoni.some(([v]) => v === "@")) ? odseki.slice(0, Math.min(3, zadnji)) : odseki;
            const velja = ({ pogoj }) => {
                if (!pogoj)
                    return false;
                const { op, meja } = pogoj;
                return op === "<" ? n < meja : op === ">" ? n > meja : op === "<=" ? n <= meja : op === ">=" ? n >= meja : op === "=" ? n === meja : n !== meja;
            };
            const [p, d, t] = a;
            if (!p)
                return undefined;
            if (p.pogoj || (d === null || d === void 0 ? void 0 : d.pogoj)) {
                const o = velja(p) ? p : !d ? undefined : d.pogoj ? (velja(d) ? d : p.pogoj ? t : p) : t && n >= 0 ? t : d;
                return o && { o, negativna: !!o.pogoj && ((o.pogoj.op === "<" && o.pogoj.meja <= 0) || (o.pogoj.op === "<=" && o.pogoj.meja < 0)) };
            }
            return n < 0 && d ? { o: d, negativna: true } : { o: (n === 0 && t) || p, negativna: false };
        }
        const odsekBesedila = ({ odseki }) => { var _a; return (odseki.length > 3 ? odseki[3] : ((_a = odseki[odseki.length - 1]) === null || _a === void 0 ? void 0 : _a.zetoni.some(([v]) => v === "@")) ? odseki[odseki.length - 1] : undefined); };
        const STEVILO = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
        function desetisko(surova, premik, d) {
            const celo = /^\s*[+-]?(\d+)\s*$/.exec(surova);
            const m = celo ? null : /^(\d)\.(\d+)e([+-]\d+)$/.exec(Math.abs(Number(surova)).toExponential(14));
            const k = (m ? Number(m[3]) - 14 : 0) + premik + d;
            let r = BigInt(m ? m[1] + m[2] : celo[1]);
            if (k >= 0)
                r *= BigInt(10) ** BigInt(k);
            else {
                const delitelj = BigInt(10) ** BigInt(-k);
                r = (r + delitelj / BigInt(2)) / delitelj;
            }
            const s = r.toString().padStart(d + 1, "0");
            return [s.slice(0, s.length - d), d ? s.slice(-d) : ""];
        }
        const splosno = (surova) => (/^\s*[+-]?\d+\s*$/.test(surova) ? BigInt(surova.trim().replace(/^[+-]/, "")).toString() : String(Number(Math.abs(Number(surova)).toPrecision(15))));
        function prikazStevila(surova, { o, negativna }) {
            var _a, _b;
            const n = Number(surova);
            const z = o.zetoni;
            const mesto = (v) => v === "s" || v === "G" || v === "@";
            const prvo = z.findIndex(([v]) => mesto(v));
            const besede = (a) => a.map(([v, s]) => (v === "l" || v === "%" || v === "/" || (v === "." && prvo < 0) ? s : "")).join("");
            if (prvo < 0)
                return besede(z);
            const zadnje = zadnjeMesto(z, mesto);
            const prej = z.slice(0, prvo);
            const zacetnaPika = ((_a = prej.at(-1)) === null || _a === void 0 ? void 0 : _a[0]) === ".";
            let stevilo;
            const jedro = z.slice(prvo, zadnje + 1);
            if (z[prvo][0] !== "s" || jedro.some(([v]) => v === "E" || v === "/" || v === "d"))
                stevilo = splosno(surova);
            else {
                const pika = zacetnaPika ? -1 : jedro.findIndex(([v]) => v === ".");
                const cela = zacetnaPika ? [] : pika < 0 ? jedro : jedro.slice(0, pika);
                const dec = zacetnaPika ? jedro : pika < 0 ? [] : jedro.slice(pika + 1);
                let tisocic = 0;
                for (let i = cela.length - 1; i >= 0 && cela[i][0] === ","; i--)
                    tisocic++;
                for (let i = zadnje + 1; ((_b = z[i]) === null || _b === void 0 ? void 0 : _b[0]) === ","; i++)
                    tisocic++;
                const odstotkov = z.filter(([v]) => v === "%").length;
                const mestDec = dec.filter(([v]) => v === "s").length;
                const [c, d] = desetisko(surova, 2 * odstotkov - 3 * tisocic, mestDec);
                const prvaNicla = cela.findIndex(([v, s]) => v === "s" && s === "0");
                let ostane = c === "0" && prvaNicla < 0 ? "" : c;
                let levo = "";
                const prvoMesto = cela.findIndex(([v]) => v === "s");
                for (let i = cela.length - 1; i >= 0; i--) {
                    const [v, s] = cela[i];
                    if (v !== "s")
                        levo = (v === "l" ? s : "") + levo;
                    else if (i === prvoMesto)
                        levo = (ostane || (s === "0" ? "0" : "")) + levo;
                    else
                        (levo = (ostane.slice(-1) || (prvaNicla >= 0 && i >= prvaNicla ? "0" : "")) + levo), (ostane = ostane.slice(0, -1));
                }
                if (zacetnaPika)
                    levo = c === "0" ? "" : c;
                let desno = "";
                let k = mestDec;
                for (let i = dec.length - 1; i >= 0; i--) {
                    const [v, s] = dec[i];
                    if (v === "l")
                        desno = s + desno;
                    else if (v === "s") {
                        const stevka = d[--k];
                        if (desno || s === "0" || stevka !== "0")
                            desno = stevka + desno;
                    }
                }
                stevilo = desno ? `${levo || "0"}.${desno}` : levo;
            }
            const [pred, za] = [besede(zacetnaPika ? prej.slice(0, -1) : prej), besede(z.slice(zadnje + 1))];
            let izid = pred + stevilo + za;
            if (n < 0 && /[1-9]/.test(stevilo) && !(negativna && /[-−]/.test(pred + za)))
                izid = `-${negativna ? izid.replace(/[()]/g, "").trimStart() : izid.trimStart()}`;
            return izid;
        }
        const dve = (n) => String(n).padStart(2, "0");
        const zadnjeMesto = (z, je) => z.length - 1 - [...z].reverse().findIndex(([v]) => je(v));
        function casXlsx(n, vrsta, od1904) {
            if (vrsta === "trajanje" && n >= 0) {
                const sek = Math.round(n * 86400);
                return `${Math.floor(sek / 3600)}:${dve(Math.floor(sek / 60) % 60)}${sek % 60 ? `:${dve(sek % 60)}` : ""}`;
            }
            if (vrsta !== "datum" || n < 0 || n >= 2958466)
                return undefined;
            const dan = od1904 ? n + 1462 : n < 60 ? n + 1 : n;
            const iso = new Date(Math.round((dan - 25569) * 86400) * 1000).toISOString();
            const ura = iso.slice(11, iso.slice(17, 19) === "00" ? 16 : 19);
            if (n < 1)
                return ura;
            return ura === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${ura}`;
        }
        function stevilkaXlsx(surova, vrsta, od1904) {
            var _a;
            const n = Number(surova);
            if (vrsta === "odstotek")
                return `${Number((n * 100).toPrecision(15))}%`;
            return (_a = casXlsx(n, vrsta, od1904)) !== null && _a !== void 0 ? _a : (n < 0 ? "-" : "") + splosno(surova);
        }
        const PALETA = "000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff" +
            "000080ff00ffffff0000ffff8000808000000080800000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333";
        const TEMA_XLSX = ["background1", "text1", "background2", "text2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
        const barvaXlsx = (tema, paleta = []) => (o) => {
            var _a, _b, _c, _d;
            const [rgb, t, i] = [atribut(o.notr, "rgb"), atribut(o.notr, "theme"), Number((_a = atribut(o.notr, "indexed")) !== null && _a !== void 0 ? _a : 64)];
            const osnova = rgb !== undefined ? hex(rgb.slice(-6)) : t !== undefined ? tema.get((_b = TEMA_XLSX[Number(t)]) !== null && _b !== void 0 ? _b : "") : i >= 64 ? "auto" : ((_c = paleta[i]) !== null && _c !== void 0 ? _c : PALETA.slice((i % 8 === i ? i : i - 8) * 6).slice(0, 6));
            const tint = Number((_d = atribut(o.notr, "tint")) !== null && _d !== void 0 ? _d : 0);
            return !osnova || osnova === "auto" || !tint ? osnova || "?" : tint < 0 ? osvetli(osnova, 1 + tint, 0) : osvetli(osnova, 1 - tint, tint);
        };
        const DELEZI = new Map([["none", 0], ["solid", 1], ["gray0625", 0.0625], ["gray125", 0.125], ["lightGray", 0.25]]);
        function videzOznaka(v, o, stars) {
            var _a;
            if (stars === "font" && o.ime === "color")
                v.barva = o;
            else if (stars === "font" && o.ime === "sz")
                v.pt = Number(atribut(o.notr, "val"));
            else if (stars === "fill")
                v.polnilo.vzorec = o.ime === "patternFill" ? atribut(o.notr, "patternType") : "preliv";
            else if (stars === "patternFill" && (o.ime === "fgColor" || o.ime === "bgColor"))
                v.polnilo[o.ime === "fgColor" ? "barva" : "podlaga"] = o;
            else if (o.ime === "numFmt")
                v.oblika = (_a = atribut(o.notr, "formatCode")) !== null && _a !== void 0 ? _a : "";
        }
        function polniloCelice(p, barva) {
            var _a;
            const delez = DELEZI.get((_a = p.vzorec) !== null && _a !== void 0 ? _a : "none");
            if (delez === 0)
                return undefined;
            const [a, b] = [p.barva ? barva(p.barva) : "auto", p.podlaga ? barva(p.podlaga) : "auto"].map((c, i) => (c === "auto" ? ["000000", "ffffff"][i] : c));
            return delez === undefined || a === "?" || (delez < 1 && b === "?") ? "?" : delez === 1 ? a : mesaj(a, b, delez);
        }
        function pogojni(v, barva) {
            const { vzorec, barva: a, podlaga: b } = v.polnilo;
            const polna = (b !== null && b !== void 0 ? b : a) && (vzorec === undefined || vzorec === "solid") ? barva((b !== null && b !== void 0 ? b : a)) : vzorec === undefined || vzorec === "none" ? undefined : "?";
            return { ...(v.barva ? { barva: barva(v.barva) } : {}), ...(polna !== undefined ? { polnilo: polna === "auto" ? "ffffff" : polna } : {}), ...(v.oblika !== undefined ? { oblika: razcleniObliko(v.oblika) } : {}) };
        }
        function slogiXlsx(xml, tema, rok) {
            const paleta = [];
            const barva = barvaXlsx(tema, paleta);
            if (!xml)
                return { celice: [], pogojni: [], tabel: new Map(), barva };
            const [pisave, polnila, dxf] = [[], [], []];
            const oblike = new Map();
            const celice = [];
            const tabel = new Map();
            let slogTabele = [];
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b, _c, _d;
                if (o.zapira)
                    return;
                const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
                const n = (ime) => { var _a; return Number((_a = atribut(o.notr, ime)) !== null && _a !== void 0 ? _a : 0); };
                if (stars === "numFmts" && o.ime === "numFmt")
                    oblike.set(n("numFmtId"), (_a = atribut(o.notr, "formatCode")) !== null && _a !== void 0 ? _a : "");
                else if (stars === "fonts" && o.ime === "font")
                    pisave.push({ polnilo: {} });
                else if (stars === "fills" && o.ime === "fill")
                    polnila.push({ polnilo: {} });
                else if (stars === "dxfs" && o.ime === "dxf")
                    dxf.push({ polnilo: {} });
                else if (stars === "cellXfs" && o.ime === "xf")
                    celice.push([n("fontId"), n("fillId"), n("numFmtId")]);
                else if (stars === "tableStyles" && o.ime === "tableStyle")
                    tabel.set((_b = atribut(o.notr, "name")) !== null && _b !== void 0 ? _b : "", (slogTabele = []));
                else if (stars === "tableStyle" && atribut(o.notr, "dxfId") !== undefined)
                    slogTabele.push(n("dxfId"));
                else if (stars === "indexedColors" && o.ime === "rgbColor")
                    paleta.push((_d = hex(((_c = atribut(o.notr, "rgb")) !== null && _c !== void 0 ? _c : "").slice(-6))) !== null && _d !== void 0 ? _d : "?");
                else {
                    const cilj = sklad.includes("dxfs") ? dxf : stars === "font" && dedek === "fonts" ? pisave : dedek === "fills" || sklad[sklad.length - 3] === "fills" ? polnila : undefined;
                    if (cilj === null || cilj === void 0 ? void 0 : cilj.length)
                        videzOznaka(cilj[cilj.length - 1], o, stars);
                }
            }, () => undefined);
            const razclenjene = new Map();
            const oblika = (id) => {
                var _a, _b;
                if (!razclenjene.has(id))
                    razclenjene.set(id, razcleniObliko((_b = (_a = oblike.get(id)) !== null && _a !== void 0 ? _a : VGRAJENE.get(id)) !== null && _b !== void 0 ? _b : ""));
                return razclenjene.get(id);
            };
            const vsi = dxf.map((v) => pogojni(v, barva));
            return {
                celice: celice.map(([p, f, id]) => { var _a, _b; return ({ barva: ((_a = pisave[p]) === null || _a === void 0 ? void 0 : _a.barva) ? barva(pisave[p].barva) : "auto", pt: (_b = pisave[p]) === null || _b === void 0 ? void 0 : _b.pt, polnilo: polnila[f] ? polniloCelice(polnila[f].polnilo, barva) : undefined, oblika: oblika(id) }); }),
                pogojni: vsi,
                tabel: new Map([...tabel].map(([ime, i]) => [ime, i.flatMap((k) => { var _a; return (_a = vsi[k]) !== null && _a !== void 0 ? _a : []; })])),
                barva,
            };
        }
        const stolpecIz = (s) => {
            let st = 0;
            for (let i = 0; i < s.length; i++)
                st = st * 26 + s.charCodeAt(i) - 64;
            return st;
        };
        function obseg(s) {
            const m = /^([A-Z]{0,3})(\d{0,7})(?::([A-Z]{0,3})(\d{0,7}))?$/.exec(s.replace(/\$/g, "").trim());
            if (!m || (!m[1] && !m[2]))
                return undefined;
            const [a, b, c, d] = [m[1] ? stolpecIz(m[1]) : 1, m[2] ? Number(m[2]) : 1, m[3] ? stolpecIz(m[3]) : m[1] && m[3] === undefined ? stolpecIz(m[1]) : 16384, m[4] ? Number(m[4]) : m[2] && m[4] === undefined ? Number(m[2]) : 1048576];
            return [Math.min(b, d), Math.min(a, c), Math.max(b, d), Math.max(a, c)];
        }
        const ZNANO_BESEDILO = new Set("f v t formula formula1 formula2 xm:f xm:sqref xdr:col xdr:colOff xdr:row xdr:rowOff oddHeader oddFooter evenHeader evenFooter firstHeader firstFooter".split(" "));
        const imaSvojeBesedilo = (s) => /\p{L}/u.test(odkodirajXml(s)
            .replace(/&"[^"]*"|&K(?:[\dA-Fa-f]{6}|\d\d[+-]\d{3})|&\d+|&[A-Za-z]/g, " ")
            .replace(/(?<!\p{L})(?:page|stran|str|strana|str\u00e1nka|strona|seite|blatt|oldal|pagina|p\u00e1gina|sida|side|od|of|von|van|di|de|z|ze)(?!\p{L})/giu, " "));
        function preberiList(xml, nizi, slogi, rok, znakov, stevilke, brez) {
            const l = { vrstice: [], skriteSt: new Set(), stolpci: [], zdruzeni: [], pogojni: [], brezNicel: false, zamrznjeno: [1, 1], pregled: false, neprebrano: false, skrito: false, poln: false };
            const niz = nizXlsx(slogi.barva);
            let vrstica = { st: 0, vidnost: "vidno", celice: [] };
            let [tip, v, slog, stolpec, formula, imaV, vC, rph] = ["", "", 0, 0, false, false, false, 0];
            let zbranih = 0;
            let skritihCelic = 0;
            let pravila = [];
            let videz = null;
            let [sqref, zgoraj] = ["", ""];
            const glava = { razlicnaSoda: false, razlicnaPrva: false };
            const da = (o, ime) => atribut(o.notr, ime) !== undefined && vklopljeno(o.notr, ime);
            const skritost = (o, mera, prag) => { var _a; return (da(o, "hidden") ? "skrito" : Number((_a = atribut(o.notr, mera)) !== null && _a !== void 0 ? _a : prag + 1) <= prag ? "dvom" : "vidno"); };
            const koncajPravila = (obmocja) => {
                const obsegi = obmocja.split(/\s+/).map(obseg).filter((o) => o !== undefined);
                if (obsegi.length)
                    for (const p of pravila)
                        l.pogojni.push({ obsegi, p });
                pravila = [];
            };
            const dodaj = (c) => {
                const dolzina = typeof c.niz === "string" ? c.niz.length : c.niz.reduce((a, d) => a + d.t.length, 0);
                if (dolzina > CELICA)
                    throw new Napaka("bomba");
                const skrita = vrstica.vidnost === "skrito" || l.stolpci.some(([a, b, w]) => w === "skrito" && c.st >= a && c.st <= b);
                if (skrita && brez && ++skritihCelic > 50000)
                    return void (l.skrito = true);
                if (!skrita || !brez)
                    zbranih += dolzina + 3;
                if (l.poln)
                    return;
                if (vrstica.celice.length >= CELIC)
                    throw new Napaka("bomba");
                vrstica.celice.push(c);
                if (zbranih > znakov + CELICA)
                    l.poln = true;
            };
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b, _c, _d, _e, _f, _g, _h, _j;
                const stars = sklad[sklad.length - 1];
                if (o.ime === "row" && stars === "sheetData") {
                    if (!o.zapira) {
                        vrstica = { st: Number(atribut(o.notr, "r")) || vrstica.st + 1, vidnost: skritost(o, "ht", 2), celice: [] };
                        stolpec = 0;
                        if (vrstica.vidnost === "skrito")
                            l.skriteSt.add(vrstica.st);
                    }
                    if ((o.zapira || o.prazna) && vrstica.celice.length)
                        l.vrstice.push(vrstica);
                }
                else if (o.ime === "c" && stars === "row") {
                    if (!o.zapira) {
                        tip = (_a = atribut(o.notr, "t")) !== null && _a !== void 0 ? _a : "";
                        v = "";
                        if (tip === "inlineStr")
                            niz.zacni();
                        formula = imaV = false;
                        slog = Number((_b = atribut(o.notr, "s")) !== null && _b !== void 0 ? _b : 0);
                        const naslov = /^([A-Z]{1,3})(\d{0,7})$/.exec((_c = atribut(o.notr, "r")) !== null && _c !== void 0 ? _c : "");
                        stolpec = naslov ? stolpecIz(naslov[1]) : stolpec + 1;
                        if ((naslov === null || naslov === void 0 ? void 0 : naslov[2]) && Number(naslov[2]) !== vrstica.st)
                            l.pregled = true;
                        vC = !o.prazna;
                        return;
                    }
                    vC = false;
                    const celica = (vrsta, vsebina) => dodaj({ st: stolpec, slog, vrsta, niz: vsebina });
                    if (tip === "s") {
                        const deljen = /^\d+$/.test(v.trim()) ? nizi[Number(v.trim())] : "";
                        if (deljen === null)
                            throw new Napaka("bomba");
                        if (deljen)
                            celica("b", deljen);
                    }
                    else if (tip === "inlineStr") {
                        const n = niz.koncaj();
                        if (n === null)
                            throw new Napaka("bomba");
                        if (n.length)
                            celica("b", n);
                    }
                    else if (tip === "str" && (v || imaV || !formula))
                        v && celica("b", odkodiraj(v));
                    else if (!stevilke)
                        return;
                    else if (!v.trim())
                        formula && celica("d", "[formula brez izracunane vrednosti]");
                    else if (tip === "b")
                        celica("d", v.trim() === "1" || /^true$/i.test(v.trim()) ? "DA" : "NE");
                    else if (tip === "e" || tip === "d")
                        celica("d", odkodiraj(v));
                    else if (STEVILO.test(v) && Number.isFinite(Number(v)))
                        celica("s", v.trim());
                    else
                        l.skrito = true;
                }
                else if (vC) {
                    if (o.ime === "f")
                        formula = true;
                    else if (o.ime === "v")
                        imaV = true;
                    else if (o.ime === "rPh")
                        rph += o.prazna ? 0 : o.zapira ? -1 : 1;
                    else if (tip === "inlineStr" && !rph)
                        niz.oznaka(o, stars);
                }
                else if (o.zapira) {
                    if (o.ime === "conditionalFormatting")
                        koncajPravila(sqref);
                    else if (o.ime === "x14:conditionalFormatting")
                        pravila = [];
                    else if (o.ime === "x14:dxf" && videz)
                        pravila.push(pogojni(videz, slogi.barva)), (videz = null);
                }
                else if (videz)
                    videzOznaka(videz, o, stars);
                else if (o.ime === "col" && stars === "cols") {
                    const w = skritost(o, "width", 0.38);
                    if (w !== "vidno")
                        l.stolpci.push([Number((_d = atribut(o.notr, "min")) !== null && _d !== void 0 ? _d : 0), Number((_e = atribut(o.notr, "max")) !== null && _e !== void 0 ? _e : 0), w]);
                }
                else if (o.ime === "mergeCell" && stars === "mergeCells") {
                    const m = obseg((_f = atribut(o.notr, "ref")) !== null && _f !== void 0 ? _f : "");
                    if (m)
                        l.zdruzeni.push(m);
                }
                else if (o.ime === "sheetView") {
                    l.brezNicel = !vklopljeno(o.notr, "showZeros");
                    if (da(o, "showFormulas"))
                        l.pregled = true;
                    zgoraj = (_g = atribut(o.notr, "topLeftCell")) !== null && _g !== void 0 ? _g : "";
                }
                else if (o.ime === "pane") {
                    const m = /^frozen/.test((_h = atribut(o.notr, "state")) !== null && _h !== void 0 ? _h : "") ? obseg(zgoraj) : undefined;
                    if (m)
                        l.zamrznjeno = [atribut(o.notr, "ySplit") ? m[0] : 1, atribut(o.notr, "xSplit") ? m[1] : 1];
                }
                else if (o.ime === "conditionalFormatting")
                    (sqref = (_j = atribut(o.notr, "sqref")) !== null && _j !== void 0 ? _j : ""), (pravila = []);
                else if (o.ime === "x14:conditionalFormatting")
                    pravila = [];
                else if (o.ime === "cfRule" || o.ime === "x14:cfRule") {
                    const id = atribut(o.notr, "dxfId");
                    if (id !== undefined && slogi.pogojni[Number(id)])
                        pravila.push(slogi.pogojni[Number(id)]);
                }
                else if (stars === "colorScale" && o.ime === "color")
                    pravila.push({ polnilo: slogi.barva(o) });
                else if (/^(?:x14:)?(?:dataBar|iconSet)$/.test(o.ime) && !vklopljeno(o.notr, "showValue"))
                    pravila.push({ skrije: true });
                else if (o.ime === "x14:dxf")
                    videz = { polnilo: {} };
                else if (o.ime === "headerFooter")
                    (glava.razlicnaSoda = da(o, "differentOddEven")), (glava.razlicnaPrva = da(o, "differentFirst"));
            }, (s, stars) => {
                if (vC) {
                    if (stars === "v")
                        v += s;
                    else if (stars === "t" && tip === "inlineStr" && !rph)
                        niz.dodaj(s);
                    if (v.length > CELICA)
                        throw new Napaka("bomba");
                }
                else if (stars === "xm:sqref")
                    koncajPravila(odkodirajXml(s));
                else if (/^(?:odd|even|first)(?:Header|Footer)$/.test(stars)) {
                    if ((stars.startsWith("odd") || (stars.startsWith("even") ? glava.razlicnaSoda : glava.razlicnaPrva)) && imaSvojeBesedilo(s))
                        l.neprebrano = true;
                }
                else if (s.trim() && !ZNANO_BESEDILO.has(stars))
                    l.neprebrano = true;
            }, () => (l.neprebrano = true));
            return l;
        }
        function vrsticeXlsx(listi, { nizi: deljeni, slogi: slogXml = "", tema = new Map(), rok = Infinity, znakov = Infinity, stevilke = false, od1904 = false, brez = false, prikaz = false }) {
            const slogi = slogiXlsx(slogXml, tema, rok);
            const nizi = niziXlsx(deljeni, rok, slogi.barva);
            const t = tabela(znakov, rok);
            const [zacetkiListov, skriteVrstice, stevilkeVrstic] = [[], [], []];
            const besedilneStevilke = [];
            const zdruzene = [];
            let [skrito, pregled, neprebrano, poln] = [false, false, false, false];
            const BREZ_SLOGA = { barva: "auto", oblika: SPLOSNA };
            const pisava = (s, izOblike, d, p, vTabeli) => {
                var _a, _b, _c, _d;
                const pt = (_a = d === null || d === void 0 ? void 0 : d.pt) !== null && _a !== void 0 ? _a : s.pt;
                const videz = { barva: (_c = (_b = izOblike !== null && izOblike !== void 0 ? izOblike : d === null || d === void 0 ? void 0 : d.barva) !== null && _b !== void 0 ? _b : p === null || p === void 0 ? void 0 : p.barva) !== null && _c !== void 0 ? _c : s.barva, ...(pt ? { pt } : {}) };
                const polnilo = (_d = p === null || p === void 0 ? void 0 : p.polnilo) !== null && _d !== void 0 ? _d : s.polnilo;
                const v = presodi([videz], [polnilo !== null && polnilo !== void 0 ? polnilo : "ffffff"]);
                if (v === "skrito" && polnilo === undefined && vTabeli)
                    return presodi([videz], ["?"]);
                return videz.barva === "auto" && v === "vidno" ? zdruzi(v, presodi([{ ...videz, barva: "000000" }], [polnilo !== null && polnilo !== void 0 ? polnilo : "ffffff"])) : v;
            };
            const kes = [new Map(), new Map()];
            const pisavaCelice = (s, o, vTabeli) => {
                const poSlogu = kes[vTabeli ? 1 : 0];
                let m = poSlogu.get(s);
                if (!m)
                    poSlogu.set(s, (m = new Map()));
                let v = m.get(o);
                if (v === undefined)
                    m.set(o, (v = pisava(s, o === null || o === void 0 ? void 0 : o.barva, undefined, undefined, vTabeli)));
                return v;
            };
            const izid = t.zakljuci(() => {
                var _a, _b, _c, _d;
                for (const list of listi) {
                    zacetkiListov.push(t.vrstice.length);
                    if (!list.xml)
                        continue;
                    const l = preberiList(list.xml, nizi, slogi, rok, znakov, stevilke, brez);
                    const { vrstice, skriteSt } = l;
                    neprebrano || (neprebrano = l.neprebrano || !!list.neprebrano);
                    poln || (poln = l.poln);
                    skrito || (skrito = l.skrito);
                    pregled || (pregled = l.pregled);
                    const poStevilki = (a, b) => a.st - b.st;
                    const uredi = (y) => {
                        if (y.some((v, i) => i > 0 && v.st < y[i - 1].st))
                            y.sort(poStevilki);
                        if (y.some((v, i) => i > 0 && v.st === y[i - 1].st))
                            pregled = true;
                    };
                    uredi(vrstice);
                    for (const v of vrstice)
                        uredi(v.celice);
                    if (brez && l.zdruzeni.length)
                        premakniZdruzene(l);
                    const tabele = ((_a = list.tabele) !== null && _a !== void 0 ? _a : []).map(({ obseg: ref, slog }) => ({ o: obseg(ref), slog })).filter((y) => y.o !== undefined);
                    const zdruzenaV = tekoca(l.zdruzeni.map((o) => ({ o, p: null })));
                    const pogojV = tekoca(brez ? [...l.pogojni.flatMap(({ obsegi, p }) => obsegi.map((o) => ({ o, p }))), ...tabele.flatMap(({ o, slog }) => { var _a; return ((_a = slogi.tabel.get(slog)) !== null && _a !== void 0 ? _a : []).map((p) => ({ o, p })); })] : []);
                    const tabelaV = tekoca(brez ? tabele.map(({ o }) => ({ o, p: null })) : []);
                    const zacetek = t.vrstice.length;
                    const vrzel = vrzeli(skriteSt);
                    let zIme = prikaz && list.ime !== undefined;
                    for (const vrsta of vrstice) {
                        preveriRok(rok);
                        const r = vrsta.st;
                        const [prekrivajo, pogoji, vTabelah] = [zdruzenaV(r), pogojV(r), tabelaV(r)];
                        if (brez && vrsta.vidnost === "skrito") {
                            skrito || (skrito = vrsta.celice.some((c) => prikazano(c.niz)));
                            continue;
                        }
                        const ven = [];
                        for (const c of vrsta.celice) {
                            if (!c.premaknjena && prekrivajo.some(({ o }) => c.st >= o[1] && c.st <= o[3] && !(r === o[0] && c.st === o[1]))) {
                                skrito || (skrito = prikazano(c.niz));
                                continue;
                            }
                            const s = (_b = slogi.celice[c.slog]) !== null && _b !== void 0 ? _b : BREZ_SLOGA;
                            const n = c.vrsta === "s" ? Number(c.niz) : 0;
                            const odsek = odsekCelice(s.oblika, c, n);
                            const prikazana = brez || prikaz ? pokazi(c, n, s.oblika, odsek, od1904) : c.niz;
                            const nadomesceno = c.vrsta === "b" && !!odsek && !odsek.o.zetoni.some(([v]) => v === "@");
                            const vsebina = prikaz ? prikazana : c.vrsta === "s" ? stevilkaXlsx(c.niz, s.oblika.vrsta, od1904) : brez && nadomesceno ? "" : c.niz;
                            let besedilo = typeof vsebina === "string" ? vsebina : vsebina.map((d) => d.t).join("");
                            if (brez && prikazano(c.niz)) {
                                const prazna = !prikazano(prikazana);
                                if (nadomesceno)
                                    skrito = true;
                                if (c.vrsta === "s" && n === 0 && (l.brezNicel || prazna))
                                    besedilo = "";
                                else {
                                    const vStolpcu = (y) => (y.length ? y.filter(({ o }) => c.st >= o[1] && c.st <= o[3]) : y);
                                    const [vTabeli, veljavni] = [vStolpcu(vTabelah).length > 0, vStolpcu(pogoji)];
                                    const okolje = (_d = (_c = l.stolpci.find(([a, b]) => c.st >= a && c.st <= b)) === null || _c === void 0 ? void 0 : _c[2]) !== null && _d !== void 0 ? _d : (vrsta.vidnost === "dvom" || r < l.zamrznjeno[0] || c.st < l.zamrznjeno[1] ? "dvom" : "vidno");
                                    const vidnost = (d) => {
                                        if (okolje === "skrito")
                                            return okolje;
                                        let w = prazna && !nadomesceno ? "skrito" : d ? pisava(s, odsek === null || odsek === void 0 ? void 0 : odsek.o.barva, d, undefined, vTabeli) : pisavaCelice(s, odsek === null || odsek === void 0 ? void 0 : odsek.o, vTabeli);
                                        for (const { p } of veljavni) {
                                            const y = p.oblika ? odsekCelice(p.oblika, c, n) : odsek;
                                            const prazno = p.oblika !== undefined && !prikazano(pokazi(c, n, p.oblika, y, od1904));
                                            w = zdruzi(w, (p.skrije && c.vrsta === "s") || prazno ? "skrito" : pisava(s, y === null || y === void 0 ? void 0 : y.o.barva, d, p, vTabeli));
                                        }
                                        const neznano = okolje === "dvom" || (c.vrsta === "s" && (s.oblika.neznana || (!odsek && s.oblika.odseki.length > 0) || (s.oblika.vrsta === "datum" && casXlsx(n, "datum", od1904) === undefined && odsek.o.zetoni.some(([v]) => v === "d"))));
                                        return neznano && w === "vidno" ? "dvom" : w;
                                    };
                                    const viden = (besedilo, d) => {
                                        const w = vidnost(d);
                                        if (besedilo.trim())
                                            (skrito || (skrito = w === "skrito")), (pregled || (pregled = w === "dvom"));
                                        return w !== "skrito";
                                    };
                                    if (typeof vsebina !== "string")
                                        besedilo = vsebina.filter((d) => viden(d.t, d)).map((d) => d.t).join("");
                                    else if (!viden(besedilo || " "))
                                        (besedilo = ""), (skrito = true);
                                }
                            }
                            if (!besedilo && !stevilke)
                                continue;
                            if (stevilke && c.st <= CELIC)
                                while (ven.length < c.st - 1)
                                    ven.push("");
                            if (stevilke && c.vrsta === "b" && /\d/.test(besedilo))
                                besedilneStevilke.push(`${t.vrstice.length}:${ven.length}`);
                            ven.push(besedilo);
                        }
                        if (prikaz) {
                            if (!ven.some((c) => c.trim())) {
                                if (vrsta.celice.some((c) => prikazano(c.niz)))
                                    vrzel.skrita(r);
                                continue;
                            }
                            if (zIme)
                                (zIme = false), t.celica(`[list: ${list.ime.slice(0, 100)}]`), t.vrstica();
                            const opis = vrzel.do(r);
                            if (opis)
                                t.celica(opis), t.vrstica();
                        }
                        if (!ven.length)
                            continue;
                        if (vrsta.vidnost === "skrito")
                            skriteVrstice.push(t.vrstice.length);
                        for (const c of ven)
                            t.celica(c);
                        t.vrstica();
                        stevilkeVrstic.push(r);
                    }
                    if (stevilke && !prikaz)
                        for (const [r1, c1, r2] of l.zdruzeni) {
                            const mesto = (st) => {
                                let [a, b] = [zacetek, stevilkeVrstic.length];
                                while (a < b) {
                                    const c = (a + b) >> 1;
                                    if (stevilkeVrstic[c] < st)
                                        a = c + 1;
                                    else
                                        b = c;
                                }
                                return a;
                            };
                            const [prva, zadnja] = [mesto(r1), mesto(r2 + 1) - 1];
                            if (zadnja > prva && stevilkeVrstic[prva] === r1)
                                zdruzene.push([prva, zadnja, c1 - 1]);
                        }
                    if (poln)
                        throw DOVOLJ;
                }
            });
            return {
                vrstice: izid.vrstice,
                skrajsano: izid.skrajsano || poln,
                zacetkiListov,
                ...(stevilke && !prikaz ? { besedilneStevilke, stevilkeVrstic, ...(zdruzene.length ? { zdruzene } : {}) } : {}),
                ...(skriteVrstice.length ? { skriteVrstice } : {}),
                ...(skrito ? { skrito } : {}),
                ...(pregled ? { pregled } : {}),
                ...(neprebrano ? { neprebrano } : {}),
            };
        }
        const odsekCelice = (oblika, c, n) => {
            if (c.vrsta === "s")
                return odsekStevila(oblika, n);
            const o = c.vrsta === "b" ? odsekBesedila(oblika) : undefined;
            return o && { o, negativna: false };
        };
        const dobesedno = (a) => a.map(([v, b]) => (v === "l" ? b : "")).join("");
        function pokazi(c, n, oblika, odsek, od1904) {
            if (c.vrsta === "d" || (c.vrsta === "b" && !odsek))
                return c.niz;
            if (c.vrsta === "s" && !odsek)
                return (n < 0 ? "-" : "") + splosno(c.niz);
            const z = odsek.o.zetoni;
            if (c.vrsta === "b") {
                const mesto = z.findIndex(([v]) => v === "@");
                if (mesto < 0)
                    return dobesedno(z);
                const [pred, za] = [dobesedno(z.slice(0, mesto)), dobesedno(z.slice(mesto + 1))];
                return pred || za ? [{ t: pred }, ...(typeof c.niz === "string" ? [{ t: c.niz }] : c.niz), { t: za }] : c.niz;
            }
            const prvi = z.findIndex(([v]) => v === "d");
            if (prvi < 0)
                return prikazStevila(c.niz, odsek);
            const cas = oblika.vrsta === "trajanje" && n < 0 ? `-${casXlsx(-n, "trajanje", od1904)}` : casXlsx(n, oblika.vrsta, od1904);
            if (cas === undefined)
                return (n < 0 ? "-" : "") + splosno(c.niz);
            const [pred, za] = [dobesedno(z.slice(0, prvi)), dobesedno(z.slice(zadnjeMesto(z, (v) => v === "d") + 1))].map((b) => (/\p{L}/u.test(b) ? b : ""));
            return `${pred}${cas}${za}`;
        }
        function premakniZdruzene({ vrstice, skriteSt, stolpci, zdruzeni }) {
            const poSt = new Map(vrstice.map((v) => [v.st, v]));
            for (const [r1, c1, r2, c2] of zdruzeni) {
                const vir = poSt.get(r1);
                const i = vir ? vir.celice.findIndex((c) => c.st === c1) : -1;
                if (i < 0)
                    continue;
                let [r, c] = [r1, c1];
                for (let h; (h = stolpci.find(([a, b, w]) => w === "skrito" && c >= a && c <= b));)
                    c = h[1] + 1;
                while (r <= r2 && skriteSt.has(r))
                    r++;
                if ((r === r1 && c === c1) || r > r2 || c > c2)
                    continue;
                const [celica] = vir.celice.splice(i, 1);
                let cilj = poSt.get(r);
                if (!cilj)
                    poSt.set(r, (cilj = { st: r, vidnost: "vidno", celice: [] })), vrstice.push(cilj);
                cilj.celice.push({ ...celica, st: c, premaknjena: true });
                cilj.celice.sort((a, b) => a.st - b.st);
            }
            vrstice.sort((a, b) => a.st - b.st);
        }
        function tekoca(vsa) {
            const y = vsa.sort((a, b) => a.o[0] - b.o[0]);
            let n = 0;
            let odprta = [];
            return (r) => {
                while (n < y.length && y[n].o[0] <= r)
                    odprta.push(y[n++]);
                if (odprta.some(({ o }) => o[2] < r))
                    odprta = odprta.filter(({ o }) => o[2] >= r);
                return odprta;
            };
        }
        const prikazano = (n) => (typeof n === "string" ? n : n.map((d) => d.t).join("")).trim() !== "";
        function vrzeli(skriteSt) {
            const skrite = [...skriteSt].sort((a, b) => a - b);
            let [k, zadnja, dodatnih] = [0, 0, 0];
            return {
                skrita: (_r) => void dodatnih++,
                do(r) {
                    const [od, n] = [zadnja + 1, r - zadnja - 1];
                    let skritih = dodatnih;
                    for (; k < skrite.length && skrite[k] < r; k++)
                        if (skrite[k] >= od)
                            skritih++;
                    (zadnja = r), (dodatnih = 0);
                    if (n < 1)
                        return "";
                    const [ena, dveh, vec] = skritih >= n ? ["skrita", "skriti", "skrite"] : skritih ? ["", "skriti ali prazni", "skrite ali prazne"] : ["prazna", "prazni", "prazne"];
                    return n === 1 ? `[vrstica ${od} ${ena}]` : n === 2 ? `[vrstici ${od}-${r - 1} ${dveh}]` : `[vrstice ${od}-${r - 1} ${vec}]`;
                },
            };
        }
        function delImaVsebino(tip, xml, rok) {
            let vsebina = false;
            try {
                prehodiXml(xml(), rok, (o) => {
                    if (/^(?:c:chart|cx:chart|dgm:relIds|xdr:contentPart|xdr:oleObj)$/.test(o.ime))
                        vsebina = true;
                }, (s, stars) => {
                    if (!s.trim())
                        return;
                    if (tip === "comments" ? stars === "t" : tip === "drawing" ? stars === "a:t" : !/^(?:x|o):/.test(stars))
                        vsebina = true;
                }, () => (vsebina = true));
            }
            catch (e) {
                if (tip !== "vmlDrawing" || (e).razlog === "cas")
                    throw e;
                return true;
            }
            return vsebina;
        }
        function obmocjeTabele(xml, rok) {
            let [ref, slog] = ["", ""];
            prehodiXml(xml, rok, (o, sklad) => {
                var _a, _b;
                if (o.zapira)
                    return;
                if ((o.ime === "table" && !sklad.length) || o.ime === "location")
                    ref = (_a = atribut(o.notr, "ref")) !== null && _a !== void 0 ? _a : "";
                else if (o.ime === "tableStyleInfo" || o.ime === "pivotTableStyleInfo")
                    slog = (_b = atribut(o.notr, "name")) !== null && _b !== void 0 ? _b : "";
            }, () => undefined);
            return ref && slog ? [{ obseg: ref, slog }] : [];
        }
        function lociloCsv(s) {
            const poVrsticah = [];
            let vNar = false;
            let zacetek = true;
            let vrstica = "";
            for (let i = 0; i < s.length && i < CELICA * 20 && poVrsticah.length < 50; i++) {
                const z = s[i];
                if (vNar && z === '"' && s[i + 1] === '"')
                    i++;
                else if (z === '"' && (vNar || zacetek))
                    vNar = !vNar;
                else if (vNar)
                    continue;
                else if (z !== "\n" && z !== "\r") {
                    vrstica += z;
                    zacetek = z === ";" || z === "\t" || z === "," || (zacetek && z === " ");
                    continue;
                }
                else if (vrstica)
                    poVrsticah.push(vrstica), (vrstica = "");
                zacetek = z !== '"';
                vrstica += vNar || z === '"' ? "\u0001" : "";
            }
            if (vrstica)
                poVrsticah.push(vrstica);
            const ocena = (locilo) => {
                var _a;
                const stetje = new Map();
                for (const v of poVrsticah) {
                    const n = (locilo === "," ? v.replace(/\d[\d.,:/-]*\d/g, (st) => (/^(?:\d+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(st) ? "" : st)) : v).split(locilo).length - 1;
                    if (n)
                        stetje.set(n, ((_a = stetje.get(n)) !== null && _a !== void 0 ? _a : 0) + 1);
                }
                return Math.max(0, ...stetje.values());
            };
            return [";", "\t", ","].reduce((a, c) => (ocena(c) > ocena(a) ? c : a), ";");
        }
        function besediloCsv(b) {
            try {
                return new TextDecoder("utf-8", { fatal: true }).decode(b);
            }
            catch (_a) {
                const crka = (k) => k !== undefined && ((k >= 65 && k <= 90) || (k >= 97 && k <= 122) || k >= 0xc0);
                const velika = (k) => k !== undefined && ((k >= 65 && k <= 90) || (k >= 0xc0 && k <= 0xde));
                let iso = false;
                for (let i = 0; i < b.length; i++) {
                    const k = b[i];
                    if (k >= 0x80 && k <= 0x9f)
                        return new TextDecoder("windows-1250").decode(b);
                    if (((k === 0xb9 || k === 0xbe) && (crka(b[i - 1]) || crka(b[i + 1]))) || ((k === 0xa9 || k === 0xae) && (crka(b[i + 1]) || velika(b[i - 1]))))
                        iso = true;
                }
                return new TextDecoder(iso ? "iso-8859-2" : "windows-1250").decode(b);
            }
        }
        function vrsticeCsv(b, znakov = Infinity, rok = Infinity) {
            let s = besediloCsv(b);
            if (s.includes("\u0000"))
                throw new Napaka("kodiranje");
            s = s.replace(/^﻿/, "");
            const locilo = lociloCsv(s);
            const t = tabela(znakov, rok);
            return t.zakljuci(() => {
                let celica = "";
                let narekovaj = false;
                for (let i = 0; i < s.length; i++) {
                    const z = s[i];
                    if (narekovaj) {
                        if (z === '"' && s[i + 1] === '"')
                            (celica += '"'), i++;
                        else if (z === '"')
                            narekovaj = false;
                        else
                            celica += z;
                    }
                    else if (z === '"' && !celica.trim())
                        narekovaj = true;
                    else if (z === locilo) {
                        t.celica(celica);
                        celica = "";
                        continue;
                    }
                    else if (z === "\n" || z === "\r") {
                        if (z === "\r" && s[i + 1] === "\n")
                            i++;
                        t.celica(celica);
                        t.vrstica();
                        celica = "";
                        continue;
                    }
                    else
                        celica += z;
                    if (celica.length > CELICA)
                        throw new Napaka("bomba");
                }
                if (celica)
                    t.celica(celica);
                t.vrstica();
            });
        }
        return { vrsticeXlsx, vrsticeCsv, delImaVsebino, obmocjeTabele };
    })(xml, vid);
    const jedro = (function jedroRazclembe(napihni, naloziPdf, xml_, vid, svet, slogiDocx, slogiOdt, docx, odt, tabele) {
        const STRANI_PDF = 300;
        const { Napaka, preveriRok, atribut, atributi, vklopljeno, odkodirajXml, besediloDela, prehodiXml, korenXml } = xml_;
        const zacne = (b, ...z) => z.every((v, i) => b[i] === v);
        function sifriran(b) {
            if (!zacne(b, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1))
                return false;
            const iskano = [..."EncryptedPackage"].flatMap((c) => [c.charCodeAt(0), 0]);
            for (let i = 512; i + iskano.length <= b.length; i += 2)
                if (b[i] === iskano[0] && iskano.every((v, k) => b[i + k] === v))
                    return true;
            return false;
        }
        function vrstaDokumenta(ime, b) {
            if (zacne(b, 0x25, 0x50, 0x44, 0x46, 0x2d))
                return "pdf";
            if (zacne(b, 0x50, 0x4b, 0x03, 0x04) || sifriran(b))
                return "zip";
            if (/\.csv$/i.test(ime))
                return "csv";
            if (/\.(txt|md|markdown)$/i.test(ime))
                return "txt";
            return null;
        }
        function imenikZip(b, meje) {
            if (sifriran(b))
                throw new Napaka("sifriran");
            const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
            let konec = b.length;
            while (konec > 22 && (b[konec - 1] === 0 || b[konec - 1] === 10 || b[konec - 1] === 13))
                konec--;
            let eocd = -1;
            for (let i = b.length - 22; i >= Math.max(0, konec - 22 - 0xffff); i--) {
                const doKonca = i + 22 + v.getUint16(i + 20, true);
                if (v.getUint32(i, true) === 0x06054b50 && doKonca >= konec && doKonca <= b.length) {
                    eocd = i;
                    break;
                }
            }
            if (eocd < 0)
                throw new Napaka("poskodovan");
            const stevilo = v.getUint16(eocd + 10, true);
            const zacetek = v.getUint32(eocd + 16, true);
            if (stevilo === 0xffff || zacetek === 0xffffffff)
                throw new Napaka("poskodovan");
            if (stevilo > meje.vnosov)
                throw new Napaka("bomba");
            const vnosi = new Map();
            const mala = new Set();
            let p = zacetek;
            for (let i = 0; i < stevilo; i++) {
                if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50)
                    throw new Napaka("poskodovan");
                const dIme = v.getUint16(p + 28, true);
                const dDodatno = v.getUint16(p + 30, true);
                const dKomentar = v.getUint16(p + 32, true);
                if (p + 46 + dIme > b.length)
                    throw new Napaka("poskodovan");
                const ime = new TextDecoder().decode(b.subarray(p + 46, p + 46 + dIme));
                if (mala.has(ime.toLowerCase()))
                    throw new Napaka("poskodovan");
                mala.add(ime.toLowerCase());
                vnosi.set(ime, {
                    ime,
                    zastavice: v.getUint16(p + 8, true),
                    metoda: v.getUint16(p + 10, true),
                    stisnjeno: v.getUint32(p + 20, true),
                    odmik: v.getUint32(p + 42, true),
                });
                p += 46 + dIme + dDodatno + dKomentar;
            }
            return vnosi;
        }
        function preberiVnos(st, vnos) {
            preveriRok(st.rok);
            if (vnos.zastavice & 1)
                throw new Napaka("sifriran");
            const v = new DataView(st.b.buffer, st.b.byteOffset, st.b.byteLength);
            const p = vnos.odmik;
            if (p + 30 > st.b.length || v.getUint32(p, true) !== 0x04034b50)
                throw new Napaka("poskodovan");
            const od = p + 30 + v.getUint16(p + 26, true) + v.getUint16(p + 28, true);
            const do_ = od + vnos.stisnjeno;
            if (do_ > st.b.length)
                throw new Napaka("poskodovan");
            const stisnjeno = st.b.subarray(od, do_);
            const ostane = st.meje.razpakirano - st.porabljeno;
            const najvec = Math.min(ostane, Math.max(64 * 1024, stisnjeno.length * st.meje.razmerje));
            if (najvec <= 0)
                throw new Napaka("bomba");
            let izhod;
            if (vnos.metoda === 0) {
                if (stisnjeno.length > najvec)
                    throw new Napaka("bomba");
                izhod = stisnjeno;
            }
            else if (vnos.metoda === 8) {
                try {
                    izhod = napihni(stisnjeno, { maxOutputLength: najvec });
                }
                catch (e) {
                    throw new Napaka((e).code === "ERR_BUFFER_TOO_LARGE" ? "bomba" : "poskodovan");
                }
            }
            else
                throw new Napaka("poskodovan");
            st.porabljeno += izhod.length;
            preveriRok(st.rok);
            return besediloDela(izhod);
        }
        function besediloTxt(b, znakov) {
            let s;
            try {
                s = new TextDecoder("utf-8", { fatal: true }).decode(b);
            }
            catch (_a) {
                throw new Napaka("kodiranje");
            }
            if (s.includes("\u0000"))
                throw new Napaka("kodiranje");
            return s.length > znakov ? s.slice(0, znakov + 1) : s;
        }
        function razresiCilj(mapa, cilj) {
            let c = cilj;
            try {
                c = decodeURIComponent(cilj);
            }
            catch (_a) {
                throw new Napaka("poskodovan");
            }
            const deli = [];
            for (const d of (c.startsWith("/") ? c.slice(1) : mapa + c).split("/")) {
                if (d === "..") {
                    if (!deli.length)
                        throw new Napaka("poskodovan");
                    deli.pop();
                }
                else if (d && d !== ".")
                    deli.push(d);
            }
            return deli.join("/");
        }
        const VRSTA_POVEZAVE = /^http:\/\/(?:schemas\.openxmlformats\.org\/(?:officeDocument|package)\/2006|purl\.oclc\.org\/ooxml\/officeDocument)\/relationships\/((?:metadata\/)?[\w-]+)$/;
        function zip(ime, bajti, meje) {
            const vnosi = imenikZip(bajti, meje);
            const st = { b: bajti, meje, porabljeno: 0, rok: Date.now() + meje.casMs };
            const odstotno = (k) => {
                try {
                    return decodeURIComponent(k);
                }
                catch (_a) {
                    return k;
                }
            };
            const poMalih = new Map([...vnosi.keys()].flatMap((k) => [[k.toLowerCase(), k], [odstotno(k).toLowerCase(), k]]));
            const vnos = (del) => { var _a, _b; return (_a = vnosi.get(del)) !== null && _a !== void 0 ? _a : vnosi.get((_b = poMalih.get(del.toLowerCase())) !== null && _b !== void 0 ? _b : ""); };
            const preberi = (del) => {
                const v = vnos(del);
                if (!v)
                    throw new Napaka("poskodovan");
                const xml = preberiVnos(st, v);
                if (!xml.includes("xmlns"))
                    prehodiXml(xml, st.rok, (o) => { if (o.ime.includes(":"))
                        throw new Napaka("poskodovan"); }, () => undefined);
                return xml;
            };
            const povezave = (del) => {
                const mapa = del.slice(0, del.lastIndexOf("/") + 1);
                const ime = `${mapa}_rels/${del.slice(mapa.length)}.rels`;
                const m = new Map();
                if (!vnos(ime))
                    return m;
                prehodiXml(preberi(ime), st.rok, (o) => {
                    var _a, _b, _c;
                    if (!/^(?:rel:)?Relationship$/.test(o.ime) || o.zapira || atribut(o.notr, "TargetMode") === "External")
                        return;
                    const id = atribut(o.notr, "Id");
                    const cilj = atribut(o.notr, "Target");
                    if (!id || !cilj || m.has(id))
                        throw new Napaka("poskodovan");
                    const tip = ((_a = atribut(o.notr, "Type")) !== null && _a !== void 0 ? _a : "").replace("/officedocument/2006/relationships/metadata/", "/package/2006/relationships/metadata/");
                    m.set(id, { tip: (_c = (_b = VRSTA_POVEZAVE.exec(tip)) === null || _b === void 0 ? void 0 : _b[1]) !== null && _c !== void 0 ? _c : "", cilj: razresiCilj(mapa, cilj) });
                }, () => undefined);
                return m;
            };
            const edini = (pov, tip) => {
                var _a;
                const vsi = [...pov.values()].filter((p) => p.tip === tip);
                if (vsi.length > 1)
                    throw new Napaka("poskodovan");
                return (_a = vsi[0]) === null || _a === void 0 ? void 0 : _a.cilj;
            };
            const lastnosti = (xml, mesto) => {
                const m = new Map();
                let ime = "";
                prehodiXml(xml, st.rok, (o, sklad) => void (ime = !o.zapira && sklad[sklad.length - 1] === mesto ? o.ime.slice(o.ime.indexOf(":") + 1) + (o.ime === "meta:user-defined" ? `:${atribut(o.notr, "meta:name")}` : "") : o.zapira ? "" : ime), (t) => { var _a; return void (ime && m.set(ime, ((_a = m.get(ime)) !== null && _a !== void 0 ? _a : "") + odkodirajXml(t))); });
                return m;
            };
            const poPoti = (xml, pot) => {
                const koraki = pot.split("/").slice(1).map((k) => /^(@?)(?:[\w.-]+:)?([\w.-]+)(?:\[(\d+)\])?$/.exec(k));
                if (!pot.startsWith("/") || koraki.some((k) => !k))
                    return null;
                const krajevno = (ime) => ime.slice(ime.indexOf(":") + 1);
                const stevci = [];
                let ujetih = 0;
                let izid;
                prehodiXml(xml, st.rok, (o, sklad) => {
                    var _a, _b;
                    const d = sklad.length;
                    if (o.zapira)
                        return void (ujetih = Math.min(ujetih, d));
                    const [korak, naslednji] = [koraki[d], koraki[d + 1]];
                    if (d !== ujetih || !korak || korak[1] || krajevno(o.ime) !== korak[2])
                        return;
                    stevci[d] = ((_a = stevci[d]) !== null && _a !== void 0 ? _a : 0) + 1;
                    if (stevci[d] !== Number((_b = korak[3]) !== null && _b !== void 0 ? _b : 1))
                        return;
                    stevci.length = d + 1;
                    if (naslednji === null || naslednji === void 0 ? void 0 : naslednji[1])
                        izid !== null && izid !== void 0 ? izid : (izid = atributi(o.notr).filter(([a]) => krajevno(a) === naslednji[2]).map(([, v]) => odkodirajXml(v))[0]);
                    else if (!naslednji)
                        izid !== null && izid !== void 0 ? izid : (izid = "");
                    if (!o.prazna)
                        ujetih = d + 1;
                }, (t) => void (ujetih === koraki.length && (izid += odkodirajXml(t))));
                return izid;
            };
            const izpusceno = (sled, dodatno = []) => {
                const v = [...(["skrito", "pregled", "neprebrano"]).filter((k) => sled[k]), ...dodatno];
                return v.length ? { izpusceno: v } : {};
            };
            const paketne = povezave("");
            const glavni = edini(paketne, "officeDocument");
            if (glavni) {
                const xml = preberi(glavni);
                const koren = korenXml(xml, st.rok);
                if (koren === "workbook")
                    return zvezek(xml, povezave(glavni));
                if (koren !== "w:document")
                    throw new Napaka("poskodovan");
                return word(xml, povezave(glavni));
            }
            if (vnos("META-INF/manifest.xml")) {
                let geslo = false;
                prehodiXml(preberi("META-INF/manifest.xml"), st.rok, (o) => void (geslo || (geslo = o.ime === "manifest:encryption-data")), () => undefined);
                if (geslo)
                    throw new Napaka("sifriran");
            }
            const [vsebinaOdt, mime] = [vnos("content.xml"), vnos("mimetype")];
            if (vsebinaOdt && mime && preberiVnos(st, mime).trim() === "application/vnd.oasis.opendocument.text") {
                const vsebina = preberi("content.xml");
                let meta;
                const sled = { ...odt.novaSledOdt(), lastnost: (l) => (meta !== null && meta !== void 0 ? meta : (meta = vnos("meta.xml") ? lastnosti(preberi("meta.xml"), "office:meta") : new Map())).get(l), ime };
                const slogXml = vnos("styles.xml") ? preberi("styles.xml") : "";
                const slogi = slogiOdt.slogiOdt(slogXml, vsebina, st.rok);
                if (slogi.neznano)
                    sled.pregled = true;
                const telo = odt.besediloOdt(vsebina, st.rok, meje.znakov, slogi, sled, undefined, meje.stevilke);
                let besedilo = telo;
                if (meje.stevilke && slogXml && besedilo.length <= meje.znakov) {
                    const dodatek = odt.besediloOdt(slogXml, st.rok, meje.znakov - besedilo.length, slogi, sled, sled.uporabljene, true).trim();
                    if (dodatek)
                        besedilo += `\n[glava/noga]\n${dodatek}`;
                    const dokazano = [telo, ...sled.glave.filter((g) => !g.dvom).map((g) => g.besedilo)].join("\n");
                    if (sled.glave.some((g) => g.dvom && svet.povejNovo(g.besedilo, dokazano)))
                        sled.pregled = true;
                }
                if (svet.neujemanje(besedilo, sled.polja))
                    sled.pregled = true;
                samoSlika(telo, besedilo, sled, sled.slika);
                return { vrsta: "odt", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
            }
            if ([...vnosi.keys()].some((k) => /^(?:word|xl)\//.test(k)))
                throw new Napaka("poskodovan");
            throw new Napaka("vrsta");
            function samoSlika(telo, besedilo, sled, slika) {
                if (telo.trim() || !slika || sled.skrito || sled.neprebrano)
                    return;
                if (!besedilo.trim())
                    throw new Napaka("pdfSken");
                sled.neprebrano = true;
            }
            function word(xml, pov) {
                var _a, _b, _c, _d;
                const del = (tip) => {
                    const cilj = edini(pov, tip);
                    return cilj === undefined ? undefined : preberi(cilj);
                };
                const nastavitve = slogiDocx.nastavitveDocx(del("settings"), st.rok);
                const jedrne = (_a = [...paketne.values()].find((p) => p.tip === "metadata/core-properties")) === null || _a === void 0 ? void 0 : _a.cilj;
                let lastnostiJedra;
                const sled = {
                    ...docx.novaSled(),
                    prikaziOzadje: nastavitve.prikaziOzadje,
                    sodeStrani: nastavitve.sodeStrani,
                    lastnost: (l) => (lastnostiJedra !== null && lastnostiJedra !== void 0 ? lastnostiJedra : (lastnostiJedra = jedrne && vnos(jedrne) ? lastnosti(preberi(jedrne), "cp:coreProperties") : new Map())).get(l),
                    ime,
                    vezava: vezave(pov),
                };
                const tema = vid.preberiTemo(del("theme"), nastavitve.preslikava, st.rok, svet.svet("docx").presojevalec());
                const slogi = slogiDocx.slogiDocx((_b = del("styles")) !== null && _b !== void 0 ? _b : "", tema, st.rok);
                const [ostevilcenje, pisave] = [del("numbering"), del("fontTable")];
                const stevilcenje = ostevilcenje === undefined ? undefined : slogiDocx.stevilcenjeDocx(ostevilcenje, tema, st.rok);
                const neznano = nastavitve.neznano || tema.has("neznano") || slogi.neznano || !!(stevilcenje === null || stevilcenje === void 0 ? void 0 : stevilcenje.neznano) || (pisave !== undefined && slogiDocx.pisaveDocx(pisave, st.rok));
                const beri = (vsebina, znakov, lastnik, sl = sled) => docx.besediloDocx(vsebina, st.rok, znakov, lastnik, slogi, tema, stevilcenje, sl);
                if (meje.stevilke)
                    for (const tip of ["footnotes", "endnotes"]) {
                        const opombe = del(tip);
                        if (opombe === undefined)
                            continue;
                        const izven = { ...sled, vOpombah: true };
                        beri(opombe, Infinity, true, izven);
                        if (izven.neprebrano)
                            sled.neprebrano = true;
                        if (izven.pregled)
                            sled.pregled = true;
                    }
                const telo = beri(xml, meje.znakov, meje.stevilke);
                const slika = sled.slika;
                let besedilo = telo;
                if (meje.stevilke) {
                    if (telo.length <= meje.znakov && [...sled.opombe.values()].some((o) => !o.rabljena && (o.besedilo.trim() || o.oznake.skrito || o.oznake.neprebrano)))
                        sled.skrito = true;
                    const deli = new Map();
                    const neuporabljene = new Set();
                    for (const [id, g] of sled.glave) {
                        const p = pov.get(id);
                        if (!p || p.tip !== g.tip || !vnos(p.cilj))
                            throw new Napaka("poskodovan");
                        if (g.vidna === "skrito")
                            neuporabljene.add(p.cilj);
                        else
                            deli.set(p.cilj, { oznaka: g.tip === "header" ? "glava" : "noga", dvom: g.vidna === "dvom" && ((_d = (_c = deli.get(p.cilj)) === null || _c === void 0 ? void 0 : _c.dvom) !== null && _d !== void 0 ? _d : true), stran: g.stran });
                    }
                    const prikazane = new Set();
                    const negotove = [];
                    for (const [ime, { oznaka, dvom, stran }] of deli) {
                        if (besedilo.length > meje.znakov)
                            break;
                        sled.stran = stran;
                        const dodatek = beri(preberi(ime), meje.znakov - besedilo.length, true).trim();
                        if (dodatek)
                            besedilo += `\n[${oznaka}]\n${dodatek}`;
                        if (dvom)
                            negotove.push(dodatek);
                        else
                            prikazane.add(dodatek);
                    }
                    sled.stran = undefined;
                    if (negotove.some((g) => g && svet.povejNovo(g, [telo, ...prikazane].join("\n"))))
                        sled.pregled = true;
                    for (const ime of neuporabljene) {
                        if (deli.has(ime) || besedilo.length > meje.znakov)
                            continue;
                        const poskus = { ...sled, skrito: false, neprebrano: false, opombe: new Map(), polja: svet.novaSledPolj() };
                        const glava = beri(preberi(ime), meje.znakov, true, poskus).trim();
                        if (glava ? !prikazane.has(glava) : poskus.skrito || poskus.neprebrano)
                            sled.skrito = true;
                    }
                }
                const komentarji = del("comments");
                if (komentarji !== undefined)
                    prehodiXml(komentarji, st.rok, (o) => void (o.ime === "w:sym" && (sled.neprebrano = true)), (t, stars) => void (stars === "w:t" && t.trim() && (sled.neprebrano = true)));
                if ((neznano && besedilo.trim()) || (besedilo.length <= meje.znakov && svet.neujemanje(besedilo, sled.polja)))
                    sled.pregled = true;
                samoSlika(telo, besedilo, sled, slika);
                return { vrsta: "docx", besedilo, tabela: false, skrajsano: false, ...izpusceno(sled) };
            }
            function vezave(pov) {
                let deli;
                const cilj = (tip, p = paketne) => { var _a; return (_a = [...p.values()].find((y) => y.tip === tip && vnos(y.cilj))) === null || _a === void 0 ? void 0 : _a.cilj; };
                return (id, pot) => {
                    if (!deli) {
                        deli = new Map();
                        const [jedrne, razsirjene] = [cilj("metadata/core-properties"), cilj("extended-properties")];
                        if (jedrne)
                            deli.set("{6c3c8bc8-f283-45ae-878a-bab7291924a1}", jedrne);
                        if (razsirjene)
                            deli.set("{6668398d-a668-4e3e-a5eb-62b293d839f1}", razsirjene);
                        for (const { tip, cilj: del } of pov.values()) {
                            if (tip !== "customXml" || !vnos(del))
                                continue;
                            const lastno = cilj("customXmlProps", povezave(del));
                            if (lastno)
                                prehodiXml(preberi(lastno), st.rok, (o) => { var _a; return void (o.ime === "ds:datastoreItem" && !o.zapira && deli.set(((_a = atribut(o.notr, "ds:itemID")) !== null && _a !== void 0 ? _a : "").toLowerCase(), del)); }, () => undefined);
                        }
                    }
                    const iskani = id ? [deli.get(id.toLowerCase())].filter((d) => d !== undefined) : [...deli.values()];
                    for (const d of iskani) {
                        const v = poPoti(preberi(d), pot);
                        if (v !== undefined)
                            return v;
                    }
                    return undefined;
                };
            }
            function zvezek(xml, pov) {
                var _a, _b;
                const listi = [];
                let [od1904, brezCelic, drugih] = [false, false, 0];
                prehodiXml(xml, st.rok, (o, sklad) => {
                    var _a, _b, _c;
                    if (o.zapira)
                        return;
                    if (o.ime === "workbookPr" && sklad.length === 1)
                        od1904 = atribut(o.notr, "date1904") !== undefined && vklopljeno(o.notr, "date1904");
                    if (o.ime !== "sheet" || sklad[sklad.length - 1] !== "sheets")
                        return;
                    const p = pov.get((_a = atribut(o.notr, "r:id")) !== null && _a !== void 0 ? _a : "");
                    if (!p || !vnos(p.cilj))
                        throw new Napaka("poskodovan");
                    const skrit = /hidden/i.test((_b = atribut(o.notr, "state")) !== null && _b !== void 0 ? _b : "");
                    if (p.tip === "worksheet")
                        listi.push({ ime: (_c = atribut(o.notr, "name")) !== null && _c !== void 0 ? _c : "", skrit, cilj: p.cilj });
                    else
                        drugih++, (brezCelic || (brezCelic = !skrit));
                }, () => undefined);
                if (!listi.length && !drugih)
                    throw new Napaka("poskodovan");
                if (listi.length > meje.listov)
                    throw new Napaka("bomba");
                const del = (tip) => {
                    const cilj = edini(pov, tip);
                    return cilj === undefined ? undefined : preberi(cilj);
                };
                const brez = !!meje.brezSkritih;
                const nizi = (_a = del("sharedStrings")) !== null && _a !== void 0 ? _a : "";
                const slogi = meje.stevilke || brez ? ((_b = del("styles")) !== null && _b !== void 0 ? _b : "") : "";
                const tema = brez ? vid.preberiTemo(del("theme"), undefined, st.rok) : undefined;
                const { skrito, pregled, neprebrano, ...r } = tabele.vrsticeXlsx(listi.map((l) => (brez && l.skrit ? { ime: l.ime, xml: "" } : { ime: l.ime, xml: preberi(l.cilj), ...(brez ? zunajCelic(povezave(l.cilj)) : {}) })), { nizi, slogi, tema, rok: st.rok, znakov: meje.znakov, stevilke: !!meje.stevilke, od1904, brez, prikaz: !!meje.prikaz });
                return { vrsta: "xlsx", tabela: true, ...r, listi: listi.map(({ ime, skrit }) => ({ ime, skrit })), ...izpusceno({ skrito, pregled, neprebrano: neprebrano || (brez && brezCelic) }, brez && listi.some((l) => l.skrit) ? ["skritiListi"] : []) };
            }
            function zunajCelic(pov) {
                let neprebrano = false;
                const obmocja = [];
                for (const { tip, cilj } of pov.values()) {
                    if (!vnos(cilj))
                        continue;
                    if (tip === "oleObject" || tip === "package" || tip === "control")
                        neprebrano = true;
                    else if (tip === "drawing" || tip === "comments" || tip === "vmlDrawing")
                        neprebrano || (neprebrano = tabele.delImaVsebino(tip, () => preberi(cilj), st.rok));
                    else if (tip === "table" || tip === "pivotTable")
                        obmocja.push(...tabele.obmocjeTabele(preberi(cilj), st.rok));
                }
                return { neprebrano, tabele: obmocja };
            }
        }
        async function pdf(b, meje) {
            var _a, _b, _c, _d, _e, _f;
            const imaSlike = /\/Subtype\s*\/Image\b/.test(new TextDecoder("latin1").decode(b));
            const { getDocumentProxy } = (await naloziPdf());
            let dok;
            try {
                dok = await getDocumentProxy(b, { disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
            }
            catch (e) {
                throw new Napaka(((_a = (e)) === null || _a === void 0 ? void 0 : _a.name) === "PasswordException" ? "sifriran" : "poskodovan");
            }
            try {
                if (dok.numPages > STRANI_PDF)
                    throw new Napaka("bomba");
                const deli = [];
                let dolzina = 0;
                let izpusceno = [];
                for (let st = 1; st <= dok.numPages && dolzina <= meje.znakov; st++) {
                    const vsebina = await (await dok.getPage(st)).getTextContent();
                    const vrstice = [];
                    let vrstica = "";
                    let naStrani = 0;
                    for (const el of vsebina.items) {
                        if (dolzina + naStrani > meje.znakov)
                            break;
                        if (typeof el.str !== "string")
                            continue;
                        const t = (_b = el.transform) !== null && _b !== void 0 ? _b : [];
                        const velikost = Math.max(Math.hypot((_c = t[0]) !== null && _c !== void 0 ? _c : 0, (_d = t[1]) !== null && _d !== void 0 ? _d : 0), Math.hypot((_e = t[2]) !== null && _e !== void 0 ? _e : 0, (_f = t[3]) !== null && _f !== void 0 ? _f : 0));
                        if (el.transform && velikost < 1)
                            continue;
                        vrstica += el.str;
                        naStrani += el.str.length + (el.hasEOL ? 1 : 0);
                        if (el.hasEOL) {
                            vrstice.push(vrstica);
                            vrstica = "";
                        }
                    }
                    if (vrstica)
                        vrstice.push(vrstica);
                    const besedilo = vrstice.join("\n").trim();
                    if (besedilo) {
                        deli.push(besedilo);
                        dolzina += besedilo.length + 2;
                    }
                    else if (imaSlike)
                        izpusceno = ["neprebrano"];
                }
                const vse = deli.join("\n\n").trim().slice(0, meje.znakov + 1);
                if (!vse)
                    throw new Napaka("pdfSken");
                return { vrsta: "pdf", besedilo: vse, tabela: false, skrajsano: false, ...(izpusceno.length ? { izpusceno } : {}) };
            }
            finally {
                void dok.loadingTask.destroy().catch(() => undefined);
            }
        }
        async function izvleci(ime, bajti, meje) {
            const vrsta = vrstaDokumenta(ime, bajti);
            if (!vrsta)
                throw new Napaka("vrsta");
            if (vrsta === "pdf")
                return pdf(bajti, meje);
            if (vrsta === "txt")
                return { vrsta: "txt", besedilo: besediloTxt(bajti, meje.znakov), tabela: false, skrajsano: false };
            if (vrsta === "csv")
                return { vrsta: "csv", tabela: true, ...tabele.vrsticeCsv(bajti, meje.znakov, Date.now() + meje.casMs) };
            return zip(ime, bajti, meje);
        }
        return { vrstaDokumenta, besediloDocx: docx.besediloDocx, besediloOdt: odt.besediloOdt, vrsticeXlsx: tabele.vrsticeXlsx, vrsticeCsv: tabele.vrsticeCsv, izvleci };
    })(napihni, naloziPdf, xml, vid, svet, slogiDocx, slogiOdt, docx, odt, tabele);
    const brezNevidnih = (function jedroNevidnih() {
        const NEVIDNI = /[\p{Cf}\u2028\u2029\uFE00-\uFE0F\u{E0100}-\u{E01EF}]|(?![\n\r\t])\p{Cc}/gu;
        const PRELOMI = /^[\f\v\u0085\u2028\u2029]$/;
        const HAN = /\p{Script=Han}/u;
        const EMODZI = new RegExp("[\\p{Extended_Pictographic}#*0-9]", "u");
        const SLIKOVNI = new RegExp("[\\p{Extended_Pictographic}\\p{Emoji_Modifier}]", "u");
        const INDIJSKE = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
        const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
        const NELATINICNA = /^(?!\p{Script=Latin})\p{L}$/u;
        function smeOstati(z, pred, za, predIzbirnik) {
            const k = z.codePointAt(0);
            if ((k >= 0xe0100 && k <= 0xe01ef) || (k >= 0xfe00 && k <= 0xfe0d))
                return HAN.test(pred);
            if (k === 0xfe0e || k === 0xfe0f)
                return EMODZI.test(pred);
            if (k === 0x200d)
                return (SLIKOVNI.test(pred) && SLIKOVNI.test(za)) || INDIJSKE.test(pred) || INDIJSKE.test(za) || (predIzbirnik && SLIKOVNI.test(za));
            if (k === 0x200c)
                return NELATINICNA.test(pred) && NELATINICNA.test(za);
            if (k === 0x200e || k === 0x200f || k === 0x061c)
                return RTL.test(pred) || RTL.test(za);
            return false;
        }
        return function brezNevidnih(izid) {
            var _a;
            let sumljivih = 0;
            const ima = new RegExp(NEVIDNI.source, "u");
            const cisto = (s) => {
                var _a, _b, _c;
                if (!ima.test(s))
                    return s;
                const z = [...s];
                let ven = "";
                for (let i = 0; i < z.length; i++) {
                    const c = z[i];
                    if (!ima.test(c)) {
                        ven += c;
                        continue;
                    }
                    if (PRELOMI.test(c)) {
                        ven += "\n";
                        continue;
                    }
                    const prej = (_a = z[i - 1]) !== null && _a !== void 0 ? _a : "";
                    const zaporedje = prej === c || (ima.test(prej) && !PRELOMI.test(prej) && !(prej === "\ufe0f" && c === "\u200d")) || (z[i + 1] !== undefined && ima.test(z[i + 1]) && !(c === "\ufe0f" && z[i + 1] === "\u200d"));
                    const pred = prej === "\ufe0f" ? ((_b = z[i - 2]) !== null && _b !== void 0 ? _b : "") : prej;
                    if (!zaporedje && smeOstati(c, pred, (_c = z[i + 1]) !== null && _c !== void 0 ? _c : "", prej === "\ufe0f")) {
                        ven += c;
                        continue;
                    }
                    if (!(c === "\u00ad" || (c === "\ufeff" && i === 0)))
                        sumljivih++;
                }
                return ven;
            };
            const novo = { ...izid, ...(izid.besedilo !== undefined ? { besedilo: cisto(izid.besedilo) } : {}), ...(izid.vrstice ? { vrstice: izid.vrstice.map((v) => v.map(cisto)) } : {}) };
            return sumljivih ? { ...novo, izpusceno: [...((_a = novo.izpusceno) !== null && _a !== void 0 ? _a : []), "nevidniZnaki"] } : novo;
        };
    })();
    const MEJE = { ...{ "bajtov": 15728640, "razpakirano": 15728640, "razmerje": 200, "vnosov": 5000, "listov": 30, "casMs": 8000, "znakov": 500000, "pomnilnikMb": 512, "stevilke": true }, znakov: Infinity };
    return async ({ data }) => {
        let izid;
        try {
            const n = data.indexOf("\n");
            const { besedilo, izpusceno } = brezNevidnih(await jedro.izvleci(data.slice(0, n), izBase64(data.slice(n + 1)), MEJE));
            izid = { besedilo, izpusceno };
        }
        catch (e) {
            izid = { razlog: e === null || e === void 0 ? void 0 : e.razlog };
        }
        most.oddaj(JSON.stringify(izid));
    };
})();
true;
