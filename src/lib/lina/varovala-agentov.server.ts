/**
 * Naloga 41: nastavitev varoval med agenti (najvec sporocil agent-agent v niti brez lastnika). Rahljanje samo lastnik: edina pot
 * spremembe je nastaviVarovalaAgentov z veljavno sejo lastnika (functions.ts, Nastavitve > Agenti) - ne sinhronizacija s telefonom,
 * ne oznaka v odgovoru modela, ne orodje orkestratorja (naloga-41-varovala.test.ts). Neberljiva ali neveljavna vrednost = privzeto 4.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { normirajObrate, PRIVZETO_NAJVEC_OBRATOV } from "./varovala-agentov.ts";

const DATOTEKA = "varovala-agentov.json";

/**
 * Zapis je podpisan s kljucem celovitosti Line (slepi pregled 41 R6): program istega uporabnika, ki datoteko prepise brez kljuca,
 * meje ne zvisa - nepodpisana ali napacno podpisana vrednost velja samo, ce je strozja od privzete.
 */
async function podpis(root: string, v: number): Promise<string> {
  const { kljucCelovitosti } = await import("./keys.server.ts");
  return createHmac("sha256", await kljucCelovitosti("varovala-agentov", root)).update(`najvecObratov=${v}`).digest("hex");
}

export async function najvecObratovAgentov(dir?: string): Promise<number> {
  const root = resolveDataDir(dir);
  const n = await readJsonFile<{ najvecObratov?: unknown; podpis?: unknown }>(root, DATOTEKA).catch(() => null);
  const v = normirajObrate(n?.najvecObratov);
  if (v <= PRIVZETO_NAJVEC_OBRATOV) return v;
  const pricakovan = Buffer.from(await podpis(root, v).catch(() => ""));
  const dobljen = Buffer.from(typeof n?.podpis === "string" ? n.podpis : "");
  return pricakovan.length > 0 && dobljen.length === pricakovan.length && timingSafeEqual(dobljen, pricakovan) ? v : PRIVZETO_NAJVEC_OBRATOV;
}

export async function nastaviVarovalaAgentov(token: string | null, najvecObratov: unknown, dir?: string): Promise<number> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = normirajObrate(najvecObratov);
  if (v !== najvecObratov) throw new Error("Neveljavna meja (1 do 10).");
  await writeJson(root, DATOTEKA, { najvecObratov: v, podpis: await podpis(root, v) });
  return v;
}
