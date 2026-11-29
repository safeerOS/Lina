/**
 * Naloga 41: nastavitev varoval med agenti (najvec sporocil agent-agent v niti brez lastnika). Rahljanje samo lastnik: edina pot
 * spremembe je nastaviVarovalaAgentov z veljavno sejo lastnika (functions.ts, Nastavitve > Agenti) - ne sinhronizacija s telefonom,
 * ne oznaka v odgovoru modela, ne orodje orkestratorja (naloga-41-varovala.test.ts). Neberljiva ali neveljavna vrednost = privzeto 4.
 */
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { normirajObrate } from "./varovala-agentov.ts";

const DATOTEKA = "varovala-agentov.json";

export async function najvecObratovAgentov(dir?: string): Promise<number> {
  const n = await readJsonFile<{ najvecObratov?: unknown }>(resolveDataDir(dir), DATOTEKA).catch(() => null);
  return normirajObrate(n?.najvecObratov);
}

export async function nastaviVarovalaAgentov(token: string | null, najvecObratov: unknown, dir?: string): Promise<number> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = normirajObrate(najvecObratov);
  if (v !== najvecObratov) throw new Error("Neveljavna meja (1 do 10).");
  await writeJson(root, DATOTEKA, { najvecObratov: v });
  return v;
}
