/** Majhen DOM za react-dom v vitest (brez jsdom): dovolj za izris, klik, vnos in dogodke okna. Samo za lov na napake. */
type Poslusalec = { tip: string; fn: (e: unknown) => void; ujem: boolean };

export class Dogodek {
  type: string; bubbles: boolean; cancelable = true; target: unknown = null; currentTarget: unknown = null; srcElement: unknown = null;
  defaultPrevented = false; ustavljen = false; eventPhase = 0; timeStamp = Date.now(); isTrusted = true;
  constructor(type: string, d: Record<string, unknown> = {}) { this.type = type; this.bubbles = d.bubbles !== false; Object.assign(this, d); }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.ustavljen = true; }
  stopImmediatePropagation() { this.ustavljen = true; }
  composedPath() { return []; }
  getModifierState() { return false; }
}

class Tarca {
  _p: Poslusalec[] = [];
  addEventListener(tip: string, fn: ((e: unknown) => void) | null, o?: boolean | { capture?: boolean }) { if (fn) this._p.push({ tip, fn, ujem: typeof o === "boolean" ? o : Boolean(o?.capture) }); }
  removeEventListener(tip: string, fn: (e: unknown) => void, o?: boolean | { capture?: boolean }) { const u = typeof o === "boolean" ? o : Boolean(o?.capture); this._p = this._p.filter((x) => !(x.tip === tip && x.fn === fn && x.ujem === u)); }
  _klici(e: Dogodek, ujem: boolean) { for (const x of [...this._p]) if (x.tip === e.type && x.ujem === ujem) x.fn.call(this, e); }
}

export class Vozlisce extends Tarca {
  nodeType = 1; parentNode: Vozlisce | null = null; childNodes: Vozlisce[] = []; ownerDocument!: Dokument; nodeName = "";
  get parentElement(): Vozlisce | null { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling(): Vozlisce | null { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) + 1] ?? null : null; }
  get previousSibling(): Vozlisce | null { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) - 1] ?? null : null; }
  get isConnected(): boolean { let v: Vozlisce | null = this; while (v.parentNode) v = v.parentNode; return v === (this.ownerDocument as unknown); }
  appendChild(n: Vozlisce) { return this.insertBefore(n, null); }
  insertBefore(n: Vozlisce, pred: Vozlisce | null) {
    n.parentNode?.removeChild(n);
    const i = pred ? this.childNodes.indexOf(pred) : this.childNodes.length;
    if (i < 0) throw new Error("insertBefore: ni otrok");
    this.childNodes.splice(i, 0, n); n.parentNode = this; return n;
  }
  removeChild(n: Vozlisce) { const i = this.childNodes.indexOf(n); if (i < 0) throw new Error("removeChild: ni otrok"); this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  remove() { this.parentNode?.removeChild(this); }
  contains(n: Vozlisce | null) { for (let v = n; v; v = v.parentNode) if (v === this) return true; return false; }
  get textContent(): string { return this.childNodes.map((x) => x.textContent).join(""); }
  set textContent(b: string) { for (const o of [...this.childNodes]) this.removeChild(o); if (b) this.appendChild(this.ownerDocument.createTextNode(b)); }
  dispatchEvent(e: Dogodek) {
    e.target = this; e.srcElement = this;
    const pot: Tarca[] = []; for (let v: Vozlisce | null = this; v; v = v.parentNode) pot.push(v);
    pot.push(this.ownerDocument.defaultView as unknown as Tarca);
    for (const t of [...pot].reverse()) { if (e.ustavljen) break; e.currentTarget = t; t._klici(e, true); }
    for (const t of pot) { if (e.ustavljen || (!e.bubbles && t !== this)) break; e.currentTarget = t; t._klici(e, false); }
    return !e.defaultPrevented;
  }
}
class Besedilo extends Vozlisce { nodeType = 3; nodeName = "#text"; nodeValue: string; constructor(b: string) { super(); this.nodeValue = b; } get textContent() { return this.nodeValue; } set textContent(b: string) { this.nodeValue = b; } get data() { return this.nodeValue; } }

const VSE = /^([a-z][\w-]*)?((?:\[[^\]]+\]|\.[\w-]+|#[\w-]+|:not\([^)]*\))*)$/i;
function ustreza(e: Element2, s: string): boolean {
  return s.split(",").some((en) => {
    const m = VSE.exec(en.trim().split(/\s+/).pop() ?? ""); if (!m) return false;
    if (m[1] && e.tagName.toLowerCase() !== m[1].toLowerCase()) return false;
    for (const d of m[2]?.match(/\[[^\]]+\]|\.[\w-]+|#[\w-]+|:not\([^)]*\)/g) ?? []) {
      if (d[0] === ".") { if (!(e.getAttribute("class") ?? "").split(/\s+/).includes(d.slice(1))) return false; }
      else if (d[0] === "#") { if (e.getAttribute("id") !== d.slice(1)) return false; }
      else if (d[0] === ":") { if (ustreza(e, d.slice(5, -1))) return false; }
      else { const a = /^\[([\w-]+)(?:=["']?(.*?)["']?)?\]$/.exec(d); if (!a || !e.hasAttribute(a[1]!) || (a[2] !== undefined && e.getAttribute(a[1]!) !== a[2])) return false; }
    }
    return true;
  });
}

export class Element2 extends Vozlisce {
  namespaceURI = "http://www.w3.org/1999/xhtml"; tagName: string; atributi = new Map<string, string>(); scrollTop = 0; scrollHeight = 0; clientHeight = 0; clientWidth = 0; offsetHeight = 0; offsetWidth = 0;
  style: Record<string, unknown> = { setProperty(this: Record<string, unknown>, k: string, v: unknown) { this[k] = v; }, removeProperty(this: Record<string, unknown>, k: string) { delete this[k]; } };
  constructor(ime: string) { super(); this.tagName = ime; this.nodeName = ime; }
  setAttribute(k: string, v: unknown) { this.atributi.set(k.toLowerCase(), String(v)); }
  getAttribute(k: string) { return this.atributi.get(k.toLowerCase()) ?? null; }
  hasAttribute(k: string) { return this.atributi.has(k.toLowerCase()); }
  removeAttribute(k: string) { this.atributi.delete(k.toLowerCase()); }
  setAttributeNS(_n: string, k: string, v: unknown) { this.setAttribute(k, v); }
  get id() { return this.getAttribute("id") ?? ""; }
  get className() { return this.getAttribute("class") ?? ""; }
  get children() { return this.childNodes.filter((x) => x.nodeType === 1) as Element2[]; }
  vsi(): Element2[] { return this.children.flatMap((c) => [c, ...c.vsi()]); }
  querySelectorAll(s: string) { return this.vsi().filter((e) => ustreza(e, s)); }
  querySelector(s: string) { return this.querySelectorAll(s)[0] ?? null; }
  matches(s: string) { return ustreza(this, s); }
  closest(s: string): Element2 | null { for (let v: Vozlisce | null = this; v; v = v.parentNode) if (v instanceof Element2 && ustreza(v, s)) return v; return null; }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  scrollTo() { /* brez postavitve */ }
  scrollIntoView() { /* brez postavitve */ }
  set innerHTML(b: string) { this.textContent = b.replace(/<[^>]*>/g, ""); }
  get open() { return this.hasAttribute("open"); }
  set open(v: boolean) { if (v) this.setAttribute("open", ""); else this.removeAttribute("open"); }
}
class Vnos extends Element2 {
  _v = ""; _c = false; defaultValue = ""; defaultChecked = false; files: unknown[] = []; selectionStart = 0; selectionEnd = 0;
  get value() { return this._v; } set value(v: string) { this._v = String(v); }
  get checked() { return this._c; } set checked(v: boolean) { this._c = Boolean(v); }
  get type() { return this.getAttribute("type") ?? "text"; } set type(v: string) { this.setAttribute("type", v); }
  get name() { return this.getAttribute("name") ?? ""; } set name(v: string) { this.setAttribute("name", v); }
  setSelectionRange() { /* nic */ }
}
class PoljeBesedila extends Element2 { _v = ""; defaultValue = ""; selectionStart = 0; selectionEnd = 0; get value() { return this._v; } set value(v: string) { this._v = String(v); } get type() { return "textarea"; } setSelectionRange() { /* nic */ } }
class Moznost extends Element2 { selected = false; defaultSelected = false; get value() { return this.getAttribute("value") ?? this.textContent; } set value(v: string) { this.setAttribute("value", v); } }
class Izbira extends Element2 {
  multiple = false;
  get options() { return this.vsi().filter((x) => x instanceof Moznost) as Moznost[]; }
  get value() { return this.options.find((o) => o.selected)?.value ?? this.options[0]?.value ?? ""; }
  set value(v: string) { for (const o of this.options) o.selected = o.value === v; }
  get type() { return "select-one"; }
}
class Okvircek extends Element2 {}

class Dokument extends Vozlisce {
  nodeType = 9; nodeName = "#document"; oninput = null; defaultView: unknown = null; activeElement: Element2 | null = null; documentElement: Element2; body: Element2; head: Element2; visibilityState = "visible"; hidden = false; title = "";
  constructor() {
    super(); this.ownerDocument = this;
    this.documentElement = this.createElement("html"); this.head = this.createElement("head"); this.body = this.createElement("body");
    this.appendChild(this.documentElement); this.documentElement.appendChild(this.head); this.documentElement.appendChild(this.body); this.activeElement = this.body;
  }
  createElement(ime: string): Element2 {
    const t = ime.toLowerCase();
    const e = t === "input" ? new Vnos("INPUT") : t === "textarea" ? new PoljeBesedila("TEXTAREA") : t === "select" ? new Izbira("SELECT") : t === "option" ? new Moznost("OPTION") : t === "iframe" ? new Okvircek("IFRAME") : new Element2(ime.toUpperCase());
    e.ownerDocument = this; return e;
  }
  createElementNS(ns: string, ime: string) { const e = new Element2(ime); e.ownerDocument = this; e.namespaceURI = ns; return e; }
  createTextNode(b: string) { const n = new Besedilo(b); n.ownerDocument = this; return n; }
  createComment(b: string) { const n = new Besedilo(b); n.nodeType = 8; n.ownerDocument = this; return n; }
  querySelectorAll(s: string) { return this.documentElement.vsi().filter((e) => ustreza(e, s)); }
  querySelector(s: string) { return this.querySelectorAll(s)[0] ?? null; }
  getElementById(id: string) { return this.documentElement.vsi().find((e) => e.id === id) ?? null; }
}

class Shramba { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, String(v)); } removeItem(k: string) { this.m.delete(k); } clear() { this.m.clear(); } key(i: number) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }

export function namestiDom() {
  const document = new Dokument();
  const okno = new Tarca() as Tarca & Record<string, unknown>;
  const lokacija = { _h: "", get hash() { return this._h; }, set hash(v: string) { this._h = v && !v.startsWith("#") ? `#${v}` : v; (okno.dispatchEvent as (e: Dogodek) => boolean)(new Dogodek("hashchange")); }, search: "", href: "http://127.0.0.1:3000/", protocol: "http:", origin: "http://127.0.0.1:3000", pathname: "/", host: "127.0.0.1:3000", reload() { /* nic */ } };
  Object.assign(okno, {
    document, location: lokacija, localStorage: new Shramba(), sessionStorage: new Shramba(), innerWidth: 1600, innerHeight: 900, scrollX: 0, scrollY: 0, devicePixelRatio: 1,
    dispatchEvent(e: Dogodek) { (okno as Tarca)._klici(e, true); (okno as Tarca)._klici(e, false); return true; },
    matchMedia: () => ({ matches: false, addEventListener() { /* nic */ }, removeEventListener() { /* nic */ } }),
    scrollTo() { /* nic */ }, getSelection: () => null, getComputedStyle: () => ({ getPropertyValue: () => "", color: "#000" }),
    requestAnimationFrame: (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0), cancelAnimationFrame: (i: ReturnType<typeof setTimeout>) => clearTimeout(i),
    setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a), clearTimeout: (i: ReturnType<typeof setTimeout>) => clearTimeout(i),
    HTMLIFrameElement: Okvircek, HTMLElement: Element2, Element: Element2, Node: Vozlisce, confirm: () => true, alert: () => undefined, open: () => null, focus() { /* nic */ },
  });
  const nav = { userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/140", platform: "Linux x86_64", language: "sl-SI", languages: ["sl-SI"], onLine: true, clipboard: { writeText: async () => undefined } };
  okno.navigator = nav;
  document.defaultView = okno;
  class Opazovalec { observe() { /* nic */ } disconnect() { /* nic */ } unobserve() { /* nic */ } }
  const g = globalThis as Record<string, unknown>;
  g.window = okno; g.document = document; g.location = lokacija; g.localStorage = okno.localStorage; g.sessionStorage = okno.sessionStorage;
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true, writable: true });
  for (const k of ["HTMLElement", "Element", "Node", "HTMLIFrameElement", "matchMedia", "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "confirm", "alert"]) g[k] = okno[k];
  okno.ResizeObserver = okno.MutationObserver = okno.IntersectionObserver = Opazovalec;
  g.ResizeObserver = g.MutationObserver = g.IntersectionObserver = Opazovalec;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  return { document, okno };
}

/** Uporabnikova dejanja; act pocaka na odgovore streznika. */
export function klikDogodek(e: Element2 | null | undefined) {
  // elementa ni (npr. prejsnji preizkus je potekel in pustil prazno stran): jasen razlog namesto »Cannot read properties of undefined«
  if (!e) throw new Error("klikDogodek: elementa ni (ni najden ali stran ni izrisana)");
  if (e.hasAttribute("disabled")) return false;
  if (e instanceof Vnos && (e.type === "checkbox" || e.type === "radio")) { e._c = e.type === "radio" ? true : !e._c; e.dispatchEvent(new Dogodek("click", { button: 0 })); return true; }
  e.dispatchEvent(new Dogodek("click", { button: 0, detail: 1 }));
  // gumb v obrazcu (type=submit) odda obrazec
  if (e.tagName === "BUTTON" && (e.getAttribute("type") ?? "submit") === "submit") e.closest("form")?.dispatchEvent(new Dogodek("submit"));
  return true;
}
export function vpisi(e: Element2, b: string) { (e as unknown as { _v: string })._v = b; e.dispatchEvent(new Dogodek("input")); }
export function izberi(e: Element2, v: string) { (e as unknown as { value: string }).value = v; e.dispatchEvent(new Dogodek("change")); }
