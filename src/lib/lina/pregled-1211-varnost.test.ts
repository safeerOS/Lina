/** Pregled 11. 12. 2026: preizkusi popravkov varnostnih najdb (V-7, G-10). Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filtrirajIzhod } from "./izhodni-filter.ts";
import { predogledZaDnevnik } from "./vprasanja-agentov.ts";

describe("pregled 11. 12.: izhodni filter (V-7)", () => {
  const f = (s: string) => filtrirajIzhod(s, { vsebinaKlica: true }).besedilo;
  it("zasebni kljuc PEM gre ven v celoti", () => {
    const s = f("pred\n-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk\nAAAA\n-----END OPENSSH PRIVATE KEY-----\npo");
    assert.doesNotMatch(s, /b3BlbnNzaC1rZXk|AAAA/);
    assert.match(s, /pred[\s\S]*po/);
  });
  it("geslo v naslovu in glava Bearer", () => {
    assert.doesNotMatch(f("git clone https://uporabnik:skrivnoGeslo99@gitea.example/x.git"), /skrivnoGeslo99/);
    assert.doesNotMatch(f("Authorization: Bearer abcdef0123456789abcdef"), /abcdef0123456789abcdef/);
  });
  it("mehki vezaj ali nicelna sirina sredi kljuca ne obide zakrivanja", () => {
    assert.doesNotMatch(f("kljuc ghp_abcdefghij­klmnopqrstuvwxyz012345"), /ghp_abcdefghij/);
    assert.doesNotMatch(f("kljuc AIzaSyA1234567890​abcdefghijklmnop"), /AIzaSyA1234567890/);
  });
  it("navadno besedilo ostane nespremenjeno", () => {
    assert.equal(f("Zdravo, jutri ob 10:00 imamo sestanek."), "Zdravo, jutri ob 10:00 imamo sestanek.");
  });
});

describe("pregled 11. 12.: predogled za dnevnik odlocitev (G-10)", () => {
  it("zakrije oblike zetonov brez kljucne besede", () => {
    const p = predogledZaDnevnik('curl "https://x.example/?k=ghp_abcdefghijklmnopqrstuvwxyz0123456789" --key sk-abcdefghijklmnop123456');
    assert.doesNotMatch(p, /ghp_abcdefghij|sk-abcdefghij/);
  });
});

