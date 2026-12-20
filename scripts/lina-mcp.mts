// Lina MCP (stdio) za Claude Code, Codex in Cursor; zazene ga odjemalec MCP, ne uporabnik. Primeri nastavitev: docs/lina-mcp/.
// Mapa podatkov Line: LINA_DATA; kljuc: LINA_MCP_KLJUC=branje (samo stanje naloge), brez nje kljuc za dejanja. Lina mora teci in lastnik mora MCP vklopiti v Lini (zeton); sicer je vsak klic napaka.
// Na stdout gre samo JSON-RPC.
import { zazeniLinaMcpStdio } from "../src/lib/lina/lina-mcp.server.ts";

zazeniLinaMcpStdio();
