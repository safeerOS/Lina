// Lina kot agent v urejevalniku Zed (Agent Client Protocol, stdio); zazene ga Zed, ne uporabnik (nastavitev agent_servers.lina).
// Mapa podatkov Line: LINA_DATA. Na stdout gre samo JSON-RPC, zato je console preusmerjen na stderr PRED uvozom Lininih modulov.
const naStderr = (...a: unknown[]) => void process.stderr.write(`${a.map(String).join(" ")}\n`);
console.log = console.info = console.debug = console.warn = naStderr;
const { zazeniAcpStdio } = await import("../src/lib/lina/zed-acp.server.ts");
zazeniAcpStdio();
