#!/usr/bin/env node
/**
 * Lazni OpenAI-zdruzljiv streznik za preizkuse (razdelek M nacrta): deterministicen, brez modela, samo 127.0.0.1.
 *   node scripts/lazni-openai-streznik.mjs [--vrata 8081] [--scenarij scenarij.json]
 * Scenarij = JSON seznam odgovorov po vrsti: {"besedilo":"..."} ali {"klici":[{"ime":"orodje","argumenti":{...}}]}.
 * Ko je seznam porabljen, odgovarja z zadnjim. GET /v1/models, POST /v1/chat/completions, GET /zahtevki (dnevnik za preizkus).
 * Izvoz: zazeniLazniStreznik({vrata, scenarij}) -> {vrata, zahtevki, ustavi}. Brez skrivnosti, brez omrezja navzven.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export async function zazeniLazniStreznik({ vrata = 0, scenarij = [{ besedilo: "Lazni odgovor." }] } = {}) {
  const zahtevki = [];
  let i = 0;
  const streznik = createServer((req, res) => {
    const kosi = [];
    req.on("data", (d) => kosi.push(d));
    req.on("end", () => {
      const json = (koda, telo) => { res.writeHead(koda, { "content-type": "application/json" }); res.end(JSON.stringify(telo)); };
      if (req.method === "GET" && req.url === "/v1/models") return json(200, { object: "list", data: [{ id: "lazni-model", object: "model" }] });
      if (req.method === "GET" && req.url === "/zahtevki") return json(200, zahtevki);
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        let telo;
        try { telo = JSON.parse(Buffer.concat(kosi).toString("utf8") || "{}"); } catch { return json(400, { error: { message: "neveljaven JSON" } }); }
        zahtevki.push(telo);
        const o = scenarij[Math.min(i++, scenarij.length - 1)] ?? { besedilo: "" };
        const sporocilo = o.klici?.length
          ? { role: "assistant", content: null, tool_calls: o.klici.map((k, n) => ({ id: `klic_${i}_${n + 1}`, type: "function", function: { name: k.ime, arguments: JSON.stringify(k.argumenti ?? {}) } })) }
          : { role: "assistant", content: o.besedilo ?? "" };
        return json(200, { id: `lazni-${i}`, object: "chat.completion", model: telo.model ?? "lazni-model", choices: [{ index: 0, message: sporocilo, finish_reason: o.klici?.length ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
      }
      return json(404, { error: { message: "ni poti" } });
    });
  });
  await new Promise((r) => streznik.listen(vrata, "127.0.0.1", r));
  return { vrata: streznik.address().port, zahtevki, ustavi: () => new Promise((r) => streznik.close(() => r())) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (ime, privzeto) => { const k = process.argv.indexOf(ime); return k >= 0 ? process.argv[k + 1] : privzeto; };
  const scenarij = arg("--scenarij") ? JSON.parse(readFileSync(arg("--scenarij"), "utf8")) : undefined;
  const s = await zazeniLazniStreznik({ vrata: Number(arg("--vrata", "8081")), scenarij });
  console.log(`Lazni OpenAI streznik: http://127.0.0.1:${s.vrata}/v1`);
}
