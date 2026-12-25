#!/usr/bin/env node
// postbuild: Lina MCP (scripts/lina-mcp.mts) kot ena datoteka dist/lina-mcp.mjs; lupina/package.json jo da v paket kot
// resources/lina/lina-mcp.mjs (izvorne kode in node_modules v paketu ni). Napaka svezenja ustavi gradnjo.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Zapise <mapa>/<ime>.mjs iz scripts/<ime>.mts; vse razen vgrajenih modulov Node je v svezenju. */
async function zgradi(ime, mapa) {
  await build({
    root: koren,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    ssr: { noExternal: true, target: "node" },
    build: { ssr: `scripts/${ime}.mts`, outDir: mapa, emptyOutDir: false, target: "node22", rollupOptions: { output: { entryFileNames: `${ime}.mjs`, codeSplitting: false } } },
  });
  return path.join(mapa, `${ime}.mjs`);
}
export const zgradiLinaMcp = (mapa = path.join(koren, "dist")) => zgradi("lina-mcp", mapa);
/** Lina kot agent v urejevalniku Zed (scripts/lina-acp.mts); v paketu resources/lina/lina-acp.mjs. */
export const zgradiLinaAcp = (mapa = path.join(koren, "dist")) => zgradi("lina-acp", mapa);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`Lina MCP: ${await zgradiLinaMcp()}`);
  console.log(`Lina ACP: ${await zgradiLinaAcp()}`);
}
