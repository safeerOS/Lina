// NALOGA-54: ali lastnikov privzeti ADC da zeton (izpise samo da/ne ali kratko napako, nikoli zetona).
import { GoogleAuth } from "google-auth-library";
try { const c = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getClient(); const t = await c.getAccessToken(); console.log("ok", Boolean(t?.token || t)); }
catch (e) { console.log("napaka", String(e?.message ?? e).slice(0, 200)); }
