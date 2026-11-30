import request from "supertest";
import { describe, expect, it } from "vitest";
import { PairingService } from "../src/pairing.js";
import { createGatewayServer } from "../src/server.js";
import {
  AttemptThrottle,
  clientId,
  LOCAL_CLIENT,
  LOGIN_LIMITS,
  PAIRING_LIMITS,
  parseTrustedProxyHeader,
  type ClientId,
} from "../src/login-throttle.js";

// NALOGA-98a: omejevanje prijav in seznanitve po odjemalcu in po racunu; napadalec ne zaklene drugih.
const API_KEY = "test-api-key";
const ip = (a: string): ClientId => ({ key: `ip:${a}`, local: false });
const TUNEL: ClientId = { key: null, local: false };

function ura(start = 1_000_000) {
  let t = start;
  return { now: () => t, naprej: (ms: number) => (t += ms) };
}

function poskusi(t: AttemptThrottle, client: ClientId, racun: string | undefined, n: number): number {
  let steti = 0;
  for (let i = 0; i < n; i++) {
    if (!t.allowed(client, racun)) continue;
    t.failure(client, racun);
    steti += 1;
  }
  return steti;
}

describe("AttemptThrottle", () => {
  it("napadalec z enega IP ne zaklene zrtve, tudi ce ugiba njeno geslo", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    expect(poskusi(t, ip("203.0.113.66"), "zrtev@example.com", 50)).toBe(6); // 5 prostih + 1, nato caka
    expect(t.allowed(ip("203.0.113.66"), "zrtev@example.com")).toBe(false);
    expect(t.allowed(ip("203.0.113.66"), "drug@example.com")).toBe(false); // vedro odjemalca velja za vse racune
    expect(t.allowed(ip("198.51.100.7"), "zrtev@example.com")).toBe(true);
    expect(t.allowed(LOCAL_CLIENT, "zrtev@example.com")).toBe(true);
  });

  it("cakanje se postopno podaljsuje in zavrnjen poskus ga ne podaljsa", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    const a = ip("203.0.113.66");
    poskusi(t, a, undefined, 6);
    for (const cakanje of [1_000, 2_000, 4_000, 8_000]) {
      c.naprej(cakanje - 1);
      expect(t.allowed(a)).toBe(false);
      c.naprej(1);
      expect(t.allowed(a)).toBe(true);
      t.failure(a);
    }
    // Zgornja meja 15 min.
    for (let i = 0; i < 30; i++) {
      c.naprej(15 * 60_000);
      t.failure(a);
    }
    c.naprej(15 * 60_000 - 1);
    expect(t.allowed(a)).toBe(false);
    c.naprej(1);
    expect(t.allowed(a)).toBe(true);
  });

  it("uspeh pocisti racun, ne pa odjemalca", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    const a = ip("203.0.113.66");
    poskusi(t, a, "jaz@example.com", 6);
    t.success("jaz@example.com");
    expect(t.allowed(a, "jaz@example.com")).toBe(false);
    // Racun: 10 napak z razlicnih naslovov, uspeh, nato se ena napaka ne zaklene.
    for (let i = 1; i <= 10; i++) poskusi(t, ip(`198.51.100.${i}`), "jaz@example.com", 1);
    t.success("jaz@example.com");
    poskusi(t, ip("198.51.100.50"), "jaz@example.com", 1);
    expect(t.allowed(ip("198.51.100.51"), "jaz@example.com")).toBe(true);
  });

  it("racun je omejen tudi ob razprsenem napadu, lastnik za racunalnikom pa ne", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    for (let i = 1; i <= 11; i++) poskusi(t, ip(`203.0.113.${i}`), "Zrtev@Example.com ", 1);
    expect(t.allowed(ip("198.51.100.7"), "zrtev@example.com")).toBe(false);
    expect(t.allowed(ip("198.51.100.7"), "drug@example.com")).toBe(true);
    expect(t.allowed(LOCAL_CLIENT, "zrtev@example.com")).toBe(true);
  });

  it("globalna meja je zadnja varovalka nad mejo enega odjemalca", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    expect(LOGIN_LIMITS.globalPerMinute).toBeGreaterThan(LOGIN_LIMITS.client.free * 10);
    for (let i = 0; i < LOGIN_LIMITS.globalPerMinute; i++) poskusi(t, ip(`10.0.${i >> 8}.${i & 255}`), `r${i}@x`, 1);
    expect(t.allowed(ip("198.51.100.7"), "nov@example.com")).toBe(false);
    expect(t.allowed(LOCAL_CLIENT, "nov@example.com")).toBe(true);
    c.naprej(60_000);
    expect(t.allowed(ip("198.51.100.7"), "nov@example.com")).toBe(true);
  });

  it("globalna zavrnitev razprsenega napada se zapise v dnevnik", () => {
    const c = ura();
    const vrstice: string[] = [];
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: (l) => vrstice.push(l) });
    for (let i = 0; i < LOGIN_LIMITS.globalPerMinute; i++) poskusi(t, TUNEL, `r${i}@x`, 1);
    expect(vrstice).toHaveLength(0); // nobeno vedro ne caka
    expect(t.allowed(TUNEL, "nov@example.com")).toBe(false);
    expect(vrstice).toHaveLength(1);
    expect(vrstice[0]).toContain("globalna meja");
    expect(vrstice[0]).toContain("tunel-neznan");
  });

  it("anonimni tunel in prepoznani odjemalci imajo loceni globalni meji (NALOGA-98d, T2)", () => {
    for (const meje of [LOGIN_LIMITS, PAIRING_LIMITS]) {
      const prijava = meje === LOGIN_LIMITS;
      const c = ura();
      const t = new AttemptThrottle({ ...meje, now: c.now, log: () => {} });
      for (let i = 0; i < meje.globalPerMinute; i++) poskusi(t, TUNEL, prijava ? `r${i}@x` : undefined, 1);
      expect(t.allowed(TUNEL, prijava ? "nov@example.com" : undefined)).toBe(false); // znano: tunel brez glave ostane skupen
      expect(t.allowed(ip("198.51.100.7"), prijava ? "nov@example.com" : undefined)).toBe(true);
      const t2 = new AttemptThrottle({ ...meje, now: c.now, log: () => {} });
      for (let i = 0; i < meje.globalPerMinute; i++) poskusi(t2, ip(`10.3.${i >> 8}.${i & 255}`), prijava ? `r${i}@x` : undefined, 1);
      expect(t2.allowed(ip("198.51.100.7"), prijava ? "nov@example.com" : undefined)).toBe(false);
      expect(t2.allowed(TUNEL, prijava ? "nov@example.com" : undefined)).toBe(true);
    }
  });

  it("loopback brez glav (tudi posrednik brez glav) deli eno vedro local, ki omeji ugibanje (karakterizacija, NALOGA-98d, T4)", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    let skupaj = 0;
    for (let s = 0; s < 24 * 3600; s++) {
      skupaj += poskusi(t, LOCAL_CLIENT, `r${s}@x`, 1);
      c.naprej(1_000);
    }
    expect(skupaj).toBeLessThan(200); // 5 prostih, nato najvec ~1 na 15 min (meja racuna in globalna tu ne veljata)
    expect(t.allowed(LOCAL_CLIENT, "lastnik@example.com")).toBe(false); // znano: lastnik za racunalnikom brez piskotka caka
  });

  it("neznan odjemalec tunela se steje samo v racun in globalno", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    expect(poskusi(t, TUNEL, "nikogar@example.com", 40)).toBe(11);
    expect(t.allowed(TUNEL, "drug@example.com")).toBe(true);
  });

  it("stevilo veder je omejeno", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...PAIRING_LIMITS, maxKeys: 50, now: c.now, log: () => {} });
    for (let i = 0; i < 500; i++) {
      t.failure(ip(`10.1.${i >> 8}.${i & 255}`));
      c.naprej(1_000); // pod globalno mejo
    }
    expect((t as unknown as { clients: { size: number } }).clients.size).toBeLessThanOrEqual(50);
  });

  it("znana naprava ni pod mejo racuna in je ne polni, a ima svoje vedro", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    for (let i = 1; i <= 11; i++) poskusi(t, ip(`203.0.113.${i}`), "zrtev@example.com", 1);
    expect(t.allowed(TUNEL, "zrtev@example.com")).toBe(false);
    expect(t.allowed(TUNEL, "zrtev@example.com", true)).toBe(true);
    for (let i = 0; i < 30; i++) t.failure(TUNEL, "drug@example.com", true);
    expect(t.allowed(TUNEL, "drug@example.com")).toBe(true);
    // Imetnik piskotka (npr. deljen racunalnik po odjavi) ne ugiba gesla brez meje.
    expect(t.allowed(TUNEL, "drug@example.com", true)).toBe(false);
    // Uspeh znane naprave ne odklene racuna napadalcu, uspeh na racunu ne odklene znanih naprav.
    t.success("zrtev@example.com", true);
    expect(t.allowed(TUNEL, "zrtev@example.com")).toBe(false);
    t.success("drug@example.com");
    expect(t.allowed(TUNEL, "drug@example.com", true)).toBe(false);
    t.success("drug@example.com", true);
    expect(t.allowed(TUNEL, "drug@example.com", true)).toBe(true);
  });

  it("e-posta v obliki kljuca znane naprave ne doseze vedra znane naprave (NALOGA-98d, T1)", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: () => {} });
    for (let i = 1; i <= 30; i++) poskusi(t, ip(`203.0.113.${i}`), "znana:zrtev@example.com", 1);
    expect(t.allowed(TUNEL, "zrtev@example.com", true)).toBe(true);
    // Obratno: napake znane naprave ne zaklenejo racuna z imenom "znana:...".
    for (let i = 0; i < 30; i++) t.failure(TUNEL, "drug@example.com", true);
    expect(t.allowed(TUNEL, "znana:drug@example.com")).toBe(true);
  });

  it("poln seznam veder ne izrine zaklenjenega napadalca", () => {
    const c = ura();
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, globalPerMinute: 1e9, maxKeys: 20, now: c.now, log: () => {} });
    poskusi(t, ip("203.0.113.66"), undefined, 6);
    for (let i = 0; i < 100; i++) t.failure(ip(`10.2.0.${i}`));
    expect(t.allowed(ip("203.0.113.66"))).toBe(false);
  });

  it("dnevnik zapise sumljiv poskus brez gesla in e-poste, z omejeno pogostostjo", () => {
    const c = ura();
    const vrstice: string[] = [];
    const t = new AttemptThrottle({ ...LOGIN_LIMITS, now: c.now, log: (l) => vrstice.push(l) });
    poskusi(t, ip("203.0.113.66"), "zrtev@example.com", 6);
    expect(vrstice).toHaveLength(1);
    expect(vrstice[0]).toContain("ip:203.0.113.66");
    expect(vrstice[0]).not.toContain("zrtev");
    expect(vrstice[0]).toMatch(/racun#[0-9a-f]{8}/);
    for (let i = 0; i < 20; i++) poskusi(t, ip(`203.0.113.${100 + i}`), "x@y", 6);
    expect(vrstice).toHaveLength(1);
    c.naprej(10_000);
    poskusi(t, ip("203.0.113.200"), "x@y", 6);
    expect(vrstice).toHaveLength(2);
    expect(vrstice[1]).toMatch(/\+\d+ podobnih/);
  });
});

describe("clientId", () => {
  const req = (remoteAddress: string, headers: Record<string, string | string[]> = {}) => ({
    headers,
    socket: { remoteAddress },
  });

  it("neposredna povezava: naslov vticnice, glave se ne upostevajo", () => {
    expect(clientId(req("192.168.1.20", { "x-forwarded-for": "1.2.3.4" }), "x-forwarded-for")).toEqual(ip("192.168.1.20"));
    expect(clientId(req("::ffff:192.168.1.20"))).toEqual(ip("192.168.1.20"));
  });

  it("IPv6: kljuc je omrezje /64, menjava naslova v njem ne da novega vedra", () => {
    const k = (a: string) => clientId(req(a)).key;
    expect(k("2001:db8:1:2:3:4:5:6")).toBe("ip6:2001:db8:1:2::/64");
    expect(k("2001:db8:1:2::9")).toBe("ip6:2001:db8:1:2::/64");
    expect(k("2001:0db8:0001:0002:ffff::1")).toBe("ip6:2001:db8:1:2::/64");
    expect(k("2001:db8::1")).toBe("ip6:2001:db8:0:0::/64");
    expect(k("fd00:1:2:3::1")).not.toBe(k("fd00:1:2:4::1"));
    expect(clientId(req("127.0.0.1", { "x-forwarded-for": "2001:db8:1:2::77" }), "x-forwarded-for").key).toBe("ip6:2001:db8:1:2::/64");
  });

  it("loopback brez glav je ta racunalnik", () => {
    expect(clientId(req("127.0.0.1"))).toEqual(LOCAL_CLIENT);
    expect(clientId(req("::1"))).toEqual(LOCAL_CLIENT);
  });

  it("tunel brez zaupane glave je neznan odjemalec, ne glede na glave obiskovalca", () => {
    expect(clientId(req("127.0.0.1", { "x-forwarded-for": "1.2.3.4" }))).toEqual(TUNEL);
    expect(clientId(req("127.0.0.1", { "cf-connecting-ip": "1.2.3.4" }))).toEqual(TUNEL);
    expect(clientId(req("127.0.0.1", { "tailscale-funnel-request": "?1" }), "x-forwarded-for")).toEqual(TUNEL);
  });

  it("zaupana X-Forwarded-For: velja zadnji vnos, ki ga doda posrednik", () => {
    expect(clientId(req("127.0.0.1", { "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), "x-forwarded-for")).toEqual(
      ip("203.0.113.9"),
    );
    expect(clientId(req("127.0.0.1", { "x-forwarded-for": "203.0.113.9, nekaj" }), "x-forwarded-for")).toEqual(TUNEL);
    expect(clientId(req("127.0.0.1", { "cf-connecting-ip": "203.0.113.9" }), "cf-connecting-ip")).toEqual(ip("203.0.113.9"));
  });

  it("nastavitev sprejme samo znane glave", () => {
    expect(parseTrustedProxyHeader(undefined)).toBeUndefined();
    expect(parseTrustedProxyHeader(" CF-Connecting-IP ")).toBe("cf-connecting-ip");
    expect(() => parseTrustedProxyHeader("x-client-ip")).toThrow();
  });
});

describe("prijava in seznanitev prek HTTP", () => {
  const lastnik = { email: "lastnik@example.com", password: "long-password" };
  const prijatelj = { email: "prijatelj@example.com", password: "friend-password" };

  async function streznik(trusted?: "x-forwarded-for") {
    const gw = createGatewayServer({ apiKey: API_KEY, trustedProxyHeader: trusted });
    const agent = request.agent(gw.httpServer);
    expect((await agent.post("/v1/auth/setup").send(lastnik)).status).toBe(200);
    expect((await agent.post("/v1/users").send(prijatelj)).status).toBe(201);
    await agent.post("/v1/auth/logout");
    return gw.httpServer;
  }

  it("napadalec (zaupan posrednik) ne zaklene drugega uporabnika", async () => {
    const http = await streznik("x-forwarded-for");
    const napadalec = { "x-forwarded-for": "203.0.113.66" };
    let zadnji = 0;
    for (let i = 0; i < 30; i++) {
      zadnji = (await request(http).post("/v1/auth/login").set(napadalec).send({ email: `r${i}@x.si`, password: "napacno-geslo" })).status;
    }
    expect(zadnji).toBe(429);
    const ok = await request(http).post("/v1/auth/login").set({ "x-forwarded-for": "198.51.100.7" }).send(prijatelj);
    expect(ok.status).toBe(200);
  });

  it("brez zaupane glave napadalec prek tunela ne zaklene lastnika ne prijatelja", async () => {
    const http = await streznik();
    for (let i = 0; i < 30; i++) {
      await request(http).post("/v1/auth/login").set({ "x-forwarded-for": `6.6.6.${i}` }).send({ email: "nikogar@x.si", password: "napacno-geslo" });
    }
    expect((await request(http).post("/v1/auth/login").send(lastnik)).status).toBe(200);
    expect((await request(http).post("/v1/auth/login").set({ "x-forwarded-for": "6.6.6.6" }).send(prijatelj)).status).toBe(200);
  });

  it("seznanitev: napacne kode enega odjemalca ne zaklenejo drugega", async () => {
    const gw = createGatewayServer({ apiKey: API_KEY, trustedProxyHeader: "x-forwarded-for" });
    const napadalec = { "x-forwarded-for": "203.0.113.66" };
    let zadnji = 0;
    for (let i = 0; i < 30; i++) zadnji = (await request(gw.httpServer).post("/v1/pair").set(napadalec).send({ code: "AAAAAAAA" })).status;
    expect(zadnji).toBe(429);
    const koda = await request(gw.httpServer).post("/v1/pairing").set("x-api-key", API_KEY).send({});
    const par = await request(gw.httpServer).post("/v1/pair").set({ "x-forwarded-for": "198.51.100.7" }).send({ code: koda.body.code });
    expect(par.status).toBe(201);
    // Neposredno na tem racunalniku tudi.
    const koda2 = await request(gw.httpServer).post("/v1/pairing").set("x-api-key", API_KEY).send({});
    expect((await request(gw.httpServer).post("/v1/pair").send({ code: koda2.body.code })).status).toBe(201);
  });

  it("napadalec prek tunela ne zaklene prijatelja na napravi, s katere se je ze prijavil", async () => {
    const http = await streznik();
    const prijateljevBrskalnik = request.agent(http);
    const tunel = { "x-forwarded-for": "198.51.100.7" };
    expect((await prijateljevBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
    await prijateljevBrskalnik.post("/v1/auth/logout").set(tunel);
    let zadnji = 0;
    for (let i = 0; i < 30; i++) {
      zadnji = (await request(http).post("/v1/auth/login").set({ "x-forwarded-for": `6.6.6.${i}` }).send({ ...prijatelj, password: "napacno-geslo" })).status;
    }
    expect(zadnji).toBe(429);
    expect((await prijateljevBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
    // Nova naprava brez piskotka ostane pod mejo racuna (ugibanje gesla iz vec naslovov).
    expect((await request(http).post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(429);
    // Piskotek drugega racuna ne odklene tega.
    const lastnikovBrskalnik = request.agent(http);
    expect((await lastnikovBrskalnik.post("/v1/auth/login").send(lastnik)).status).toBe(200);
    expect((await lastnikovBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(429);
    // Prijava prijatelja v prijateljevem brskalniku ne izbrise njegove znane naprave za lastnikov racun.
    expect((await prijateljevBrskalnik.post("/v1/auth/login").send(lastnik)).status).toBe(200);
    expect((await prijateljevBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
  });

  it("prijave z e-posto znana:<zrtev> ne zaklenejo zrtvine znane naprave (NALOGA-98d, T1)", async () => {
    const http = await streznik();
    const prijateljevBrskalnik = request.agent(http);
    const tunel = { "x-forwarded-for": "198.51.100.7" };
    expect((await prijateljevBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
    await prijateljevBrskalnik.post("/v1/auth/logout").set(tunel);
    for (let i = 0; i < 30; i++) {
      await request(http).post("/v1/auth/login").set({ "x-forwarded-for": `6.6.6.${i}` }).send({ email: `znana:${prijatelj.email}`, password: "napacno-geslo" });
    }
    expect((await prijateljevBrskalnik.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
  });

  it("po spremembi gesla stari piskotki ne veljajo, brskalnik, ki je geslo spremenil, dobi novega (NALOGA-98d, T8)", async () => {
    const http = await streznik();
    const b = request.agent(http);
    const drug = request.agent(http);
    const tunel = { "x-forwarded-for": "198.51.100.7" };
    expect((await drug.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
    await drug.post("/v1/auth/logout").set(tunel);
    expect((await b.post("/v1/auth/login").set(tunel).send(prijatelj)).status).toBe(200);
    expect((await b.post("/v1/auth/password").set(tunel).send({ current: prijatelj.password, password: "novo-dolgo-geslo" })).status).toBe(204);
    await b.post("/v1/auth/logout").set(tunel);
    for (let i = 0; i < 30; i++) {
      await request(http).post("/v1/auth/login").set({ "x-forwarded-for": `6.6.6.${i}` }).send({ ...prijatelj, password: "napacno-geslo" });
    }
    expect((await b.post("/v1/auth/login").set(tunel).send({ ...prijatelj, password: "novo-dolgo-geslo" })).status).toBe(200);
    expect((await drug.post("/v1/auth/login").set(tunel).send({ ...prijatelj, password: "novo-dolgo-geslo" })).status).toBe(429);
  });

  it("pokvarjen piskotek znane naprave ne zrusi prijave", async () => {
    const http = await streznik();
    // Pravo ime piskotka (po racunu) iz odgovora prijave, vrednost pokvarjena (napacen %).
    const prva = await request(http).post("/v1/auth/login").send(lastnik);
    const ime = (prva.headers["set-cookie"] as unknown as string[]).map((c) => c.split("=")[0]!).find((n) => n.startsWith("gw_known_"));
    expect(ime).toMatch(/^gw_known_[0-9a-f]{16}$/);
    const r = await request(http).post("/v1/auth/login").set("cookie", `${ime}=%E0%A4%A`).send(lastnik);
    expect(r.status).toBe(200);
  });

  it("klic brez odjemalca ne velja za lokalnega (fail-closed, NALOGA-98d, T13)", async () => {
    const gw = createGatewayServer({ apiKey: API_KEY, trustedProxyHeader: "x-forwarded-for" });
    gw.auth.setup(lastnik, true);
    for (let i = 1; i <= 11; i++) gw.auth.login(lastnik.email, "napacno-geslo", ip(`203.0.113.${i}`));
    const brezOdjemalca = gw.auth.login as unknown as (e: string, p: string) => unknown;
    expect(() => brezOdjemalca.call(gw.auth, lastnik.email, lastnik.password)).toThrow();
    const pairing = new PairingService();
    const sez = pairing.consume as unknown as (c: string) => unknown;
    expect(() => sez.call(pairing, "AAAAAAAA")).toThrow();
  });

  it("zavrnjen odgovor ostane 429 TOO_MANY_ATTEMPTS", async () => {
    const http = await streznik("x-forwarded-for");
    const napadalec = { "x-forwarded-for": "203.0.113.66" };
    for (let i = 0; i < 6; i++) await request(http).post("/v1/auth/login").set(napadalec).send({ ...lastnik, password: "napacno-geslo" });
    const r = await request(http).post("/v1/auth/login").set(napadalec).send(lastnik);
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  });
});
