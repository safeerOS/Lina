/** Znacke preverjenih virov pod Lininim odgovorom: ime in izsek vira, opomba brez virov, vsebina vira je vedno besedilo. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ViriSporocila } from "../../components/lina2/viri-sporocila.tsx";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { MarkdownMini } from "../../components/lina2/markdown-mini.tsx";

const izris = (p: Parameters<typeof ViriSporocila>[0]) => renderToStaticMarkup(createElement(ViriSporocila, p));

describe("znacke virov pod odgovorom", () => {
  it("vsak vir je znacka z imenom in odsekom, izsek je v njej; brez skripte (details/summary)", () => {
    const html = izris({ viri: [{ id: "D1", naslov: "vzdrzevanje.txt", ime: "odsek 1", izsek: "Garancija velja šest mesecev." }, { id: "D2", naslov: "cenik.txt", izsek: "Ura dela 40 EUR." }] });
    expect(html).toContain(`<div class="lina-viri" role="group" aria-label="${sl2.pogViri}">`);
    expect(html).toContain('<details class="lina-vir"><summary>vzdrzevanje.txt · odsek 1</summary><p>Garancija velja šest mesecev.</p></details>');
    expect(html).toContain("<summary>cenik.txt</summary><p>Ura dela 40 EUR.</p>");
    expect(html).not.toContain(sl2.pogBrezVirov);
  });

  it("vsebina vira je vedno besedilo: oznake in naslovi iz dokumenta ne postanejo HTML ali povezava", () => {
    const html = izris({ viri: [{ id: "D1", naslov: '<img src=x onerror="a()">', izsek: "<a href=\"https://evil.example\">klik</a> https://evil.example/x" }] });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;a href=");
  });

  it("spletni vir iz registra naloge: oznaka, ime strani, izsek in povezava na prebrani naslov; dokument z enakim naslovom ne", () => {
    const html = izris({ viri: [{ id: "V1", naslov: "https://servis.example/cenik", ime: "Cenik", izsek: "Servis stane 40 EUR." }] });
    expect(html).toContain('<summary>[V1] Cenik</summary><p>Servis stane 40 EUR.</p><a href="https://servis.example/cenik" target="_blank" rel="noopener noreferrer nofollow">https://servis.example/cenik</a>');
    expect(izris({ viri: [{ id: "D1", naslov: "https://servis.example/cenik", izsek: "x" }] })).not.toContain("<a ");
    expect(izris({ viri: [{ id: "V1", naslov: "javascript:alert(1)", izsek: "x" }] })).not.toContain("<a ");
  });

  it("odgovor z nepreverjenimi viri dobi opombo; navaden odgovor ne dobi nicesar", () => {
    expect(izris({ brezPreverjenihVirov: true })).toBe(`<p class="lina-brez-virov">${sl2.pogBrezVirov}</p>`);
    expect(izris({})).toBe("");
    expect(izris({ viri: [] })).toBe("");
    // znacke imajo prednost pred opombo
    expect(izris({ viri: [{ id: "D1", naslov: "a.txt", izsek: "x" }], brezPreverjenihVirov: true })).not.toContain(sl2.pogBrezVirov);
  });

  it("osnutek med pretakanjem nima klikljivih povezav; dokoncan odgovor jih ima", () => {
    const b = "Glej [stran](https://a.example/x) in https://b.example/y";
    expect(renderToStaticMarkup(createElement(MarkdownMini, { besedilo: b, brezPovezav: true }))).not.toContain("<a ");
    expect(renderToStaticMarkup(createElement(MarkdownMini, { besedilo: b })).split("<a ").length).toBe(3);
  });

  it("besedili sta v obeh jezikih", () => {
    expect(sl2.pogViri).toBe("Preverjeni viri");
    expect(en2.pogViri).toBe("Verified sources");
    expect(en2.pogBrezVirov).toBe("Answer without verified sources.");
  });
});
