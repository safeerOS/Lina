import { createFileRoute } from "@tanstack/react-router";
import { getRequestIP } from "@tanstack/react-start/server";
import { handleApiV1 } from "@/lib/lina/api-v1.server.ts";

/** API Line v1 (spec Hybrid AI): samo ta racunalnik in lastnik (Bearer); poti v api-v1.server.ts. */
const obdelaj = async ({ request }: { request: Request }) => handleApiV1(request, getRequestIP());
export const Route = createFileRoute("/api/lina/v1/$")({
  server: { handlers: { GET: obdelaj, POST: obdelaj, PATCH: obdelaj, DELETE: obdelaj } },
});
