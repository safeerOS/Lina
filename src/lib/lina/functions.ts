import { createServerFn } from "@tanstack/react-start";
import { seznamKlicev } from "./klici-seznam.server.ts";
import { deleteCookie, getCookie, getRequest, getRequestIP, setCookie, setResponseHeader } from "@tanstack/react-start/server";
import { jeHttpsZahteva, moznostiBrisanjaSeje, moznostiPiskotkaSeje } from "./seja-piskotek.ts";
import {
  LEGACY_CONVERSATION_COOKIE,
  SESSION_COOKIE,
  loginOwner,
  logoutOwner,
  odpriLokalnoSejo,
  ownerExists,
  requireOwner,
  sessionIsValid,
  setupOwner,
} from "./auth.server.ts";
import {
  checkBrain,
  izberiModelPogovora,
  nastaviBrezplacneModele,
  odstraniKljucAsistentke,
  preveriAsistentko,
  readBrain,
  saveBrain,
  shraniKljucAsistentke,
  stanjeAsistentkeOpenRouter,
} from "./keys.server.ts";
import {
  namestiGcloudPoDovoljenju,
  pozabiGoogleRacun,
  preklicGooglePrijave,
  vnesiKodoGooglePrijave,
  projektiGoogle,
  narediTrajnoPrijavo,
  potrdiNeznanKljucGoogla,
  preklicTrajnePrijave,
  stanjeGoogleRacuna,
  uvoziTrajnoPrijavo,
  zacniGooglePrijavo,
} from "./google-racun.server.ts";
import { poveziTinyFish, pozabiTinyFish, stanjeTinyFish } from "./tinyfish.server.ts";
import { poveziSlack, pozabiSlack, stanjeSlack } from "./slack.server.ts";
import { nastaviMejoBrave, poveziBrave, pozabiBrave, stanjeBrave } from "./brave.server.ts";
import { daSoglasje, soglasjeDano } from "./soglasje.server.ts";
import { opozoriloPotrjeno, potrdiOpozorilo } from "./opozorilo.server.ts";
import {
  odjavaGithub,
  preberiIzbiroGithub,
  preveriPrijavoGithub,
  seznamRepozitorijev,
  shraniIzbiroGithub,
  shraniKljucGithub,
  stanjeGithub,
  tokoviRepozitorija,
  uporabiGh,
  zacniPrijavoGithub,
} from "./github-dostop.server.ts";
import { stanjaDodatkov, uskladiEnkrat } from "./dodatki.server.ts";
import { stanjeSlovenskega } from "./dodatki-telefon.server.ts";
import { pozabiOmniroute, shraniOmniroute, stanjeOmniroute, type VnosOmniroute } from "./omniroute.server.ts";
import {
  odkleniPovezovanje, odlociSeznanitev, prekliciSeznanitev, potrdiIdSeznanitve, odstraniNapravo, shraniAsistenta, stanjeAsistenta, telefonZaLinijo, vnesiKodoTelefona, zacniSeznanitev, zacniSeznanitevSKodo, zapriSeznanitevSKodo,
} from "./asistent-telefon.server.ts";
import { dnevnikAvtonomije, stanjeAvtonomije, ukazAvtonomije } from "./avtonomija.server.ts";
import { jeNacrtVklopljen, nacrtClaudeNaloge, nastaviNacrt, stanjeClaudeNalog, ukazClaudeNalog } from "./claude-naloge.server.ts";
import { ClaudeNalogaNapaka } from "./claude-naloge.ts";
import { cakajVprasanja, odgovorVprasanja, stanjeVprasanj } from "./vprasanja-agentov.server.ts";
import { brezZaslona, VprasanjeNapaka } from "./vprasanja-agentov.ts";
import { stanjeGradenj, ukazGradenj } from "./gradnje-github.server.ts";
import { GradnjaNapaka } from "./gradnje-github.ts";
import { pravilaZaVmesnik, preberiNujne, shraniNujne } from "./nujni.server.ts";
import { pridobiStanjeNapak, pridobiZetonNapake, shraniNastavitveNapak } from "./napake.server.ts";
import { dodajDejstvo, izbrisiDejstvo, izbrisiVsaDejstva, izvoziSpomin, nastaviSpomin, preberiSpomin, urediDejstvo } from "./spomin.server.ts";
import { pozabiPodpisSharedKey, sharedKeyLine, vklopiPodpisSharedKey } from "./twilio-podpis.server.ts";
import { narociPreizkusniKlic } from "./twilio-preizkus.server.ts";
import { nastaviNaslovKlicev, pozabiTwilio, povezi as poveziTwilio, stanjeTwilioRacuna, stevilkeTwilio } from "./twilio-racun.server.ts";
import { pozabiSonioxKljuc, shraniSonioxKljuc, stanjeSoniox } from "./soniox-kljuc.server.ts";
import { dovoliStran, preklicStran, seznamStrani } from "./strani-dovoljenja.server.ts";
import { prekliciDovoljenje, seznamDovoljenj } from "./dovoljenja-podobne.server.ts";
import { pozabiDovoljenProgram, seznamDovoljenihProgramov } from "./dovoljeni-programi.server.ts";
import { pozabiNastavitveSip, preberiNastavitveSip, shraniNastavitveSip, stanjeRegistracijeSip } from "./sip/sluzba-sip.server.ts";
import { nastaviPot, pot } from "./pot.server.ts";
import { llmConfigured } from "./llm.server.ts";
import { asistentPogovorSibkejsi, asistentPogovorZId, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { govorZaBesedilo, prepisiZvok } from "./glas-pogovor.server.ts";
import { koledarDodaj, koledarIzbrisi, koledarSeznam, koledarSpremeni } from "./koledar.server.ts";
import { blokirajStevilko } from "./filter-klicev.server.ts";
import { imenikSeznam, imenikShrani, imenikIzbrisi } from "./imenik.server.ts";
import { noviceBeri, noviceDodajVir, noviceOceni, noviceOdstraniVir, noviceOsvezi, noviceShrani } from "./novice.server.ts";
import { dodajVrzel, listVrzeli, loadPravila, preizkusniOdgovor, savePravila, uskladiRsdoObPoizvedbi } from "./pravila.server.ts";
import { potrdiPredlog, preberiPotek, preberiPredlog, preberiStranPodjetja, zavrziPredlog } from "./splet.server.ts";
import { izbrisiVir, naloziVir, objaviVir, potrdiPredlogDatoteke, pregledVira, seznamVirov, zavrziPredlogDatoteke } from "./znanje-viri.server.ts";
import { chooseStorage, readStorage } from "./storage.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { izberiMapoZapiskov, odpriMapoPodatkov, odpriMapoZapiskov, pogledMapeZapiskov, preberiZapisek, seznamZapiskov, zdruziZapiske } from "./zapiski.server.ts";
import {
  listCalls as listCallsCore,
  phoneTurn as phoneTurnCore,
  publishLine as publishLineCore,
  readLine as readLineCore,
  speak as speakCore,
  talk as talkCore,
  vajaKlica as vajaKlicaCore,
} from "./service.server.ts";
import { assertLocalSetup, izvorIzGlav, jeLokalnaZahteva, type LokalnaZahteva, type SetupOrigin } from "./origin.ts";
import type { Pravila } from "./types.ts";

function noStore(): void {
  setResponseHeader("Cache-Control", "no-store");
  setResponseHeader("Vary", "Cookie");
}

/** Zeton odprte seje (Lina brez gesla); ostane samo v pomnilniku streznika, brskalnik ga ne dobi. */
let odprtZeton: string | null = null;

/**
 * Seja lastnika: piskotek, ali - dokler gesla ni - zahteva z istega racunalnika (lastnik 12. 11. 2026).
 * Prek javnega naslova (tunel, domena) seje brez gesla ni nikoli.
 */
async function sessionToken(): Promise<string | null> {
  const piskotek = getCookie(SESSION_COOKIE) ?? null;
  // Star piskotek (npr. iz casa z geslom) ne sme zapreti vrat brez gesla: 14. 11. 2026 je lastnik na 127.0.0.1 videl obrazec
  // za geslo, ker je Chrome hranil neveljaven piskotek. Veljaven piskotek velja; z geslom ostane vedno veljaven pogoj prijave.
  if (piskotek && ((await sessionIsValid(piskotek)) || (await ownerExists()))) return piskotek;
  if (await ownerExists()) {
    odprtZeton = null;
    return null;
  }
  const zahteva = lokalnaZahteva();
  if (!jeLokalnaZahteva(zahteva)) return null;
  if (odprtZeton && (await sessionIsValid(odprtZeton))) return odprtZeton;
  odprtZeton = await odpriLokalnoSejo(zahteva);
  return odprtZeton;
}

/** Odstrani stari piškotek pogovora. Zgodovina je samo na strežniku. */
function clearLegacyCookie(): void {
  deleteCookie(LEGACY_CONVERSATION_COOKIE, { path: "/", sameSite: "strict" });
}

function httpsZahteva(): boolean {
  const zahteva = getRequest();
  return jeHttpsZahteva(zahteva.url, zahteva.headers);
}

function writeSessionCookie(token: string): void {
  setCookie(SESSION_COOKIE, token, moznostiPiskotkaSeje(httpsZahteva()));
}

/** Naslov vticnice in glave; glave posrednika ali tunela same zadoscajo za zavrnitev. */
function lokalnaZahteva(): LokalnaZahteva {
  return izvorIzGlav(getRequestIP(), getRequest().headers);
}

function setupOrigin(): SetupOrigin {
  return lokalnaZahteva();
}

export const authStatus = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  const token = await sessionToken();
  const brezGesla = !(await ownerExists());
  return {
    needsSetup: brezGesla,
    brezGesla,
    signedIn: await sessionIsValid(token),
    llm: llmConfigured() && process.env.LINA_LLM !== "0",
  };
});

export const setupOwnerFn = createServerFn({ method: "POST" })
  .validator((data: { password: string }) => {
    if (!data || typeof data.password !== "string") throw new Error("Geslo manjka.");
    return { password: data.password };
  })
  .handler(async ({ data }) => {
    noStore();
    const token = await setupOwner(data.password, undefined, setupOrigin());
    writeSessionCookie(token);
    clearLegacyCookie();
    return { ok: true as const };
  });

export const loginFn = createServerFn({ method: "POST" })
  .validator((data: { password: string }) => {
    if (!data || typeof data.password !== "string") throw new Error("Geslo manjka.");
    return { password: data.password };
  })
  .handler(async ({ data }) => {
    noStore();
    const token = await loginOwner(data.password);
    writeSessionCookie(token);
    clearLegacyCookie();
    return { ok: true as const };
  });

export const logoutFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  await logoutOwner(await sessionToken());
  deleteCookie(SESSION_COOKIE, moznostiBrisanjaSeje(httpsZahteva()));
  clearLegacyCookie();
  return { ok: true as const };
});

export const publishLine = createServerFn({ method: "POST" })
  .validator((data: unknown) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return publishLineCore(data, { token: await sessionToken() });
  });

export const readLine = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return readLineCore({ token: await sessionToken() });
});

export const listCalls = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  // naloga 17: tudi klici, ki jih je sprejela Lina na telefonu
  return seznamKlicev({ token: await sessionToken() });
});

export const talk = createServerFn({ method: "POST" })
  .validator((data: { callSid?: string; from?: string; text?: string; hangup?: boolean }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return talkCore(data, { token: await sessionToken() });
  });

export const phoneTurn = createServerFn({ method: "POST" })
  .validator((data: { callSid?: string; from?: string; text?: string; hangup?: boolean }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return phoneTurnCore(data, { token: await sessionToken() });
  });

export const speak = createServerFn({ method: "POST" })
  .validator((data: { callSid?: string; text?: string }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return speakCore(data, { token: await sessionToken() });
  });

export const readBrainFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const brain = await readBrain(await sessionToken());
  // ko vodi svetovalec, napis ne sme kazati modela, ki ne odgovarja (lastnik 11. 12. 2026)
  const { vodjaSvetovalec } = await import("./svetovalec-vodja.server.ts");
  if (!(await vodjaSvetovalec().catch(() => null))) return { ...brain, vodi: undefined as string | undefined };
  const { stanjeSvetovalca } = await import("./svetovalec.server.ts");
  const { resolveDataDir } = await import("./store.server.ts");
  const { izbrani } = await stanjeSvetovalca(resolveDataDir());
  return { ...brain, vodi: izbrani[0] as string | undefined };
});

export const saveBrainFn = createServerFn({ method: "POST" })
  .validator((data: { provider?: unknown; model?: unknown; key?: unknown; project?: unknown; location?: unknown; samodejno?: unknown; naslov?: unknown; zaKlice?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const izid = await saveBrain(data, await sessionToken());
    await zabeleziKljuce();
    return izid;
  });

export const izberiModelFn = createServerFn({ method: "POST" })
  .validator((data: { provider?: unknown; model?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return izberiModelPogovora(data, await sessionToken());
  });

/** Kljuc OpenRouter samo za asistentko (lastnik 24. 11. 2026, naloga C): nikoli v kljuci.json (klici). */
export const shraniKljucAsistentkeFn = createServerFn({ method: "POST" })
  .validator((data: { key?: unknown; model?: unknown; soglasje?: unknown; provider?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const izid = await shraniKljucAsistentke(data, await sessionToken());
    await zabeleziKljuce();
    return izid;
  });

export const odstraniKljucAsistentkeFn = createServerFn({ method: "POST" })
  .validator((data: { provider?: unknown } | undefined) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const izid = await odstraniKljucAsistentke(await sessionToken(), undefined, data.provider);
    await zabeleziKljuce();
    return izid;
  });

/**
 * NALOGA-35 (slepi pregled S2): sprememba kljuca v Mozganih dobi cas TAKRAT (ne ob naslednji izmenjavi s telefonom), sicer bi starejsa
 * sprememba racunalnika preglasila novejso s telefona. Napaka uskladitve ne podre shranjevanja.
 */
async function zabeleziKljuce(): Promise<void> {
  const { pregledKljucev } = await import("./kljuci-mozganov.server.ts");
  await pregledKljucev().catch(() => undefined);
}

// ---- NALOGA-35: kljuci za mozgane na vseh seznanjenih napravah (samo lastnik; vmesnik nikoli ne dobi celega kljuca) ----

// POST: pregled zapise lastne spremembe (slepi pregled N7 - GET brez stranskih ucinkov)
export const pregledKljucevFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  const { pregledKljucev } = await import("./kljuci-mozganov.server.ts");
  return pregledKljucev();
});

export const dodajKljucMozganovFn = createServerFn({ method: "POST" })
  .validator((data: { ponudnik?: unknown; oznaka?: unknown; kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await requireOwner(await sessionToken(), resolveDataDir());
    const { dodajKljucMozganov } = await import("./kljuci-mozganov.server.ts");
    return dodajKljucMozganov(data);
  });

export const urediKljucMozganovFn = createServerFn({ method: "POST" })
  .validator((data: { dejanje?: unknown; id?: unknown; oznaka?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await requireOwner(await sessionToken(), resolveDataDir());
    const k = await import("./kljuci-mozganov.server.ts");
    if (data.dejanje === "uporabi") return k.uporabiKljucMozganov(data.id);
    if (data.dejanje === "odstrani") return k.odstraniKljucMozganov(data.id);
    if (data.dejanje === "preimenuj") return k.preimenujKljucMozganov(data.id, data.oznaka);
    if (data.dejanje === "potrdi") return k.potrdiObvestiloKljucev();
    throw new Error("Neznano dejanje.");
  });

export const nastaviBrezplacneFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return nastaviBrezplacneModele(data.vklop, await sessionToken());
  });

export const preveriAsistentkoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preveriAsistentko(await sessionToken());
});

export const stanjeOpenRouterFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeAsistentkeOpenRouter(await sessionToken());
});

export const checkBrainFn = createServerFn({ method: "POST" })
  .validator((data: { provider?: unknown; model?: unknown; key?: unknown; project?: unknown; location?: unknown; naslov?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return checkBrain(data, await sessionToken());
  });

export const readStorageFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return readStorage(await sessionToken());
});

export const chooseStorageFn = createServerFn({ method: "POST" })
  .validator((data: { mapa?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return chooseStorage(data?.mapa, await sessionToken());
  });

export const readPravilaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  return pravilaZaVmesnik(root);
});

export const savePravilaFn = createServerFn({ method: "POST" })
  .validator((data: Partial<Pravila>) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return pravilaZaVmesnik(undefined, await savePravila(data, await sessionToken()));
  });

export const listVrzeliFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return listVrzeli(await sessionToken());
});

export const dodajVrzelFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; odgovor?: unknown }) => {
    if (!data || typeof data.id !== "string" || typeof data.odgovor !== "string") {
      throw new Error("Manjka vprasanje ali odgovor.");
    }
    return { id: data.id, odgovor: data.odgovor };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return dodajVrzel(data.id, data.odgovor, await sessionToken());
  });

export const preizkusFn = createServerFn({ method: "POST" })
  .validator((data: { text?: unknown }) => {
    if (!data || typeof data.text !== "string") throw new Error("Vprasanje manjka.");
    return { text: data.text };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return preizkusniOdgovor(data.text, await sessionToken());
  });

/** Vaja klica: ista zascita kot ostale funkcije vmesnika (seja lastnika); javna pot /api/voice je ne pozna. */
export const vajaKlicaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; text?: unknown; konec?: unknown }) => {
    if (!data || (data.id !== undefined && typeof data.id !== "string") || (data.text !== undefined && typeof data.text !== "string")) {
      throw new Error("Vaja ni veljavna.");
    }
    return { id: data.id as string | undefined, text: (data.text as string | undefined)?.slice(0, 2000), konec: data.konec === true };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return vajaKlicaCore(data, { token: await sessionToken() });
  });

export const preberiSpletFn = createServerFn({ method: "POST" })
  .validator((data: { naslov?: unknown }) => {
    if (!data || typeof data.naslov !== "string") throw new Error("Naslov manjka.");
    return { naslov: data.naslov };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return preberiStranPodjetja(data.naslov, await sessionToken());
  });

export const preberiPredlogFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiPredlog(await sessionToken());
});

export const potekSpletaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiPotek(await sessionToken());
});

export const potrdiPredlogFn = createServerFn({ method: "POST" })
  .validator((data: { ids?: unknown }) => {
    if (!data || !Array.isArray(data.ids) || data.ids.some((id) => typeof id !== "string")) {
      throw new Error("Izbira manjka.");
    }
    return { ids: data.ids as string[] };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return potrdiPredlog(data.ids, await sessionToken());
  });

export const zavrziPredlogFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zavrziPredlog(await sessionToken());
});

/** Zapiski pogovorov (G5): vse brez prijave zavrnjeno; odjemalec poslje samo ID z seznama ali vnos mape, nikoli poti do datoteke. */
export const pogledMapeZapiskovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pogledMapeZapiskov(await sessionToken());
});

export const izberiMapoZapiskovFn = createServerFn({ method: "POST" })
  .validator((data: { mapa?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return izberiMapoZapiskov(data?.mapa, await sessionToken());
  });

export const odpriMapoZapiskovFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return odpriMapoZapiskov(await sessionToken());
});

export const odpriMapoPodatkovFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return odpriMapoPodatkov(await sessionToken());
});

export const seznamZapiskovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return seznamZapiskov(await sessionToken());
});

/** Posnetek klica (nacin podjetje z narocilom, 22. 11. 2026); odjemalec poslje samo ID zapiska s seznama. */
export const preberiPosnetekFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { preberiPosnetek } = await import("./zapiski.server.ts");
    return preberiPosnetek(data?.id, await sessionToken());
  });

export const preberiZapisekFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return preberiZapisek(data?.id, await sessionToken());
  });

/** Povzetek vseh sporocil istega klicatelja (22. 11. 2026); odjemalec poslje samo kljuc s seznama. */
export const povzetekKlicateljaFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { povzetekKlicatelja } = await import("./zapiski.server.ts");
    return povzetekKlicatelja(data?.kljuc, await sessionToken());
  });

export const zdruziZapiskeFn = createServerFn({ method: "POST" })
  .validator((data: { ids?: unknown; odstrani?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return zdruziZapiske(data?.ids, data?.odstrani, await sessionToken());
  });

/** Googlov racun Line (11. 11. 2026): stanje, namestitev gcloud po dovoljenju, prijava v privzetem brskalniku, projekti, pozabi. */
export const stanjeGoogleFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeGoogleRacuna(await sessionToken());
});

export const namestiGcloudFn = createServerFn({ method: "POST" })
  .validator((data: { soglasje?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return namestiGcloudPoDovoljenju(data?.soglasje, await sessionToken());
  });

export const zacniGoogleFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zacniGooglePrijavo(await sessionToken());
});

export const kodaGoogleFn = createServerFn({ method: "POST" })
  .validator((data: { koda?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return vnesiKodoGooglePrijave(data?.koda, await sessionToken());
  });

export const preklicGoogleFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preklicGooglePrijave(await sessionToken());
});

export const projektiGoogleFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return projektiGoogle(await sessionToken());
});

export const pozabiGoogleFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiGoogleRacun(await sessionToken());
});

/** Trajna prijava Google (26. 12. 2026): racun storitve v uporabnikovem projektu ali uvoz kljuca JSON. Kljuc nikoli ne gre nazaj odjemalcu. */
export const narediTrajnoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return narediTrajnoPrijavo(await sessionToken());
});

export const preklicTrajneFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preklicTrajnePrijave(await sessionToken());
});

export const potrdiNeznanKljucFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return potrdiNeznanKljucGoogla(await sessionToken());
});

export const uvoziTrajnoFn = createServerFn({ method: "POST" })
  .validator((data: { vsebina?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return uvoziTrajnoPrijavo(data?.vsebina, await sessionToken());
  });

/** Racun Twilio (12. 11. 2026): SID + API kljuc, stevilke, naslov klicev, pozabi. Skrivnost nikoli ne gre nazaj odjemalcu. */
export const stanjeTwilioFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeTwilioRacuna(await sessionToken());
});

export const poveziTwilioFn = createServerFn({ method: "POST" })
  .validator((data: { sid?: unknown; kljucSid?: unknown; skrivnost?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const niz = (v: unknown): string => (typeof v === "string" ? v : "");
    return poveziTwilio(await sessionToken(), { sid: niz(data?.sid), kljucSid: niz(data?.kljucSid), skrivnost: niz(data?.skrivnost) });
  });

export const stevilkeTwilioFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stevilkeTwilio(await sessionToken());
});

export const naslovTwilioFn = createServerFn({ method: "POST" })
  .validator((data: { stevilkaSid?: unknown; naslov?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await nastaviNaslovKlicev(
      await sessionToken(),
      typeof data?.stevilkaSid === "string" ? data.stevilkaSid : "",
      typeof data?.naslov === "string" ? data.naslov : "",
    );
    return { uspeh: true as const };
  });

export const pozabiTwilioFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await pozabiTwilio(await sessionToken());
  await pozabiPodpisSharedKey(await sessionToken());
  return stanjeTwilioRacuna(await sessionToken());
});

/**
 * Pot SIP (SIP-2): nastavitve ponudnika SIP in stanje registracije, z isto prijavo kot ostale nastavitve. Geslo nikoli ne gre
 * nazaj v brskalnik: odgovor pove samo, ali je nastavljeno (imaGeslo). Shrani zazene odjemalca na novo, pozabi ga ustavi.
 */
export const preberiSipFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiNastavitveSip(await sessionToken());
});

export const stanjeSipFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeRegistracijeSip(await sessionToken());
});

export const shraniSipFn = createServerFn({ method: "POST" })
  .validator(
    (data: { registrar?: unknown; vrata?: unknown; domena?: unknown; uporabnik?: unknown; avtUporabnik?: unknown; geslo?: unknown; expires?: unknown }) => data,
  )
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const niz = (v: unknown): string => (typeof v === "string" ? v : "");
    const stevilo = (v: unknown): number | undefined => (v === undefined || v === null || v === "" ? undefined : Number(v));
    return shraniNastavitveSip(await sessionToken(), {
      registrar: niz(data?.registrar),
      vrata: stevilo(data?.vrata),
      domena: niz(data?.domena),
      uporabnik: niz(data?.uporabnik),
      avtUporabnik: niz(data?.avtUporabnik),
      geslo: niz(data?.geslo),
      expires: stevilo(data?.expires),
    });
  });

export const pozabiSipFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiNastavitveSip(await sessionToken());
});

/** Podpis klicev s SharedKey (brez Auth Tokena). Stanje ne vrne skrivnosti, samo ali je kljuc shranjen. */
export const stanjePodpisaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await stanjeTwilioRacuna(await sessionToken());
  return { vklopljen: (await sharedKeyLine()) !== null };
});

export const vklopiPodpisFn = createServerFn({ method: "POST" })
  .validator((data: { naslov?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const naslov = typeof data?.naslov === "string" ? data.naslov : "";
    await vklopiPodpisSharedKey(await sessionToken(), naslov.replace(/incoming\/?$/, ""));
    return { vklopljen: true as const };
  });

/** Testni klic (preizkusni racun Twilio): Twilio poklice uporabnikovo stevilko in klic pride k Lini. Brez terminala. */
export const testniKlicFn = createServerFn({ method: "POST" })
  .validator((data: { kam?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await narociPreizkusniKlic(await sessionToken(), typeof data?.kam === "string" ? data.kam : "");
    return { klice: true as const };
  });

/**
 * Pot javnega naslova (lastnik 12. 11. 2026): neposredna (domena + javno potrdilo), hitri tunel kot rezerva, samodejna izbira.
 * Vse zahteva lastnika (seja); naslov ne gre v dnevnik, samo v pravila in odgovor lastniku. Odjemalec ne poslje poti ali ukaza.
 */
export const stanjePotiFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pot.stanje(await sessionToken());
});

export const nastaviPotFn = createServerFn({ method: "POST" })
  .validator((data: { nacin?: unknown; domena?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await nastaviPot(await sessionToken(), { nacin: data?.nacin, domena: data?.domena });
    return pot.stanje(await sessionToken());
  });

export const vklopiPotFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pot.vklopi(await sessionToken());
});

export const izklopiPotFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pot.izklopi(await sessionToken());
});

export const namestiPotFn = createServerFn({ method: "POST" })
  .validator((data: { kaj?: unknown; soglasje?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return data?.kaj === "tunel" ? pot.namestiTunel(data?.soglasje, await sessionToken()) : pot.namestiNeposredno(data?.soglasje, await sessionToken());
  });

/** Neobvezni bralnik strani prek TinyFish z uporabnikovim lastnim kljucem. Kljuc nikoli ne gre nazaj odjemalcu. */
export const stanjeTinyFishFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeTinyFish(await sessionToken());
});

export const poveziTinyFishFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return poveziTinyFish(await sessionToken(), typeof data?.kljuc === "string" ? data.kljuc : "");
  });

export const pozabiTinyFishFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiTinyFish(await sessionToken());
});

/** Nujni klici na osebni telefon (lastnik 10. 11. 2026): stikali in stevilka. Stevilka nikoli ne gre nazaj odjemalcu. */
export const nujniNastavitveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiNujne(await sessionToken());
});

export const shraniNujneFn = createServerFn({ method: "POST" })
  .validator((data: { obvesti?: unknown; prevezi?: unknown; stevilka?: unknown; cakanjeSek?: unknown; omejitevUra?: unknown; omejitevDan?: unknown; pozabiStevilko?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniNujne(
      { obvesti: data?.obvesti, prevezi: data?.prevezi, stevilka: data?.stevilka, cakanjeSek: data?.cakanjeSek, omejitevUra: data?.omejitevUra, omejitevDan: data?.omejitevDan, pozabiStevilko: data?.pozabiStevilko },
      await sessionToken(),
    );
  });

/** Brave Search (rezerva iskanja asistentke) z uporabnikovim lastnim kljucem. Kljuc nikoli ne gre nazaj odjemalcu. */
export const stanjeBraveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeBrave(await sessionToken());
});

export const poveziBraveFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return poveziBrave(await sessionToken(), typeof data?.kljuc === "string" ? data.kljuc : "");
  });

export const pozabiBraveFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiBrave(await sessionToken());
});

export const nastaviMejoBraveFn = createServerFn({ method: "POST" })
  .validator((data: { meja?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return nastaviMejoBrave(await sessionToken(), data?.meja);
  });

/** Neobvezen prehod OmniRoute (privzeto izklopljen). Kljuc nikoli ne gre nazaj odjemalcu. */
export const stanjeOmnirouteFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeOmniroute(await sessionToken());
});

export const shraniOmnirouteFn = createServerFn({ method: "POST" })
  .validator((data: VnosOmniroute) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniOmniroute(await sessionToken(), data);
  });

export const pozabiOmnirouteFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiOmniroute(await sessionToken());
});

/** Naloga 31: Lina sama namesti, zazene in odstrani OmniRoute (samo na tem racunalniku, samo lastnik; ni v POTI_ODDALJENO). */
export const stanjeNamestitveOmnirouteFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeNamestitve } = await import("./omniroute-namestitev.server.ts");
  return stanjeNamestitve(await sessionToken());
});

/** Ob izbiri OmniRoute: ali na naslovu kaj tece (GET <naslov>/models, rok 2 s; naslov samo zanka ali https). */
export const preveriOmnirouteFn = createServerFn({ method: "POST" })
  .validator((data: { naslov?: unknown }) => ({ naslov: typeof data?.naslov === "string" ? data.naslov : "" }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await requireOwner(await sessionToken(), resolveDataDir());
    const { teceOmniroute } = await import("./keys.server.ts");
    const { veljavenNaslovOmniroute } = await import("./omniroute.ts");
    const naslov = veljavenNaslovOmniroute(data.naslov);
    return { tece: naslov ? await teceOmniroute(naslov) : false };
  });

export const namestiOmnirouteFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { namestiOmniroute } = await import("./omniroute-namestitev.server.ts");
  return namestiOmniroute(await sessionToken());
});

/** NALOGA-97e (lastnik 30. 11. 2026): odgovor Da/Ne na nadgradnjo OmniRoute (~3 GB); brez Da se nic ne prenese. Samo lastnik, ni v POTI_ODDALJENO. */
export const odlociNadgradnjoOmnirouteFn = createServerFn({ method: "POST" })
  .validator((data: { da?: unknown }) => ({ da: data?.da === true }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { odlociNadgradnjo } = await import("./omniroute-namestitev.server.ts");
    return odlociNadgradnjo(await sessionToken(), data.da);
  });

export const odstraniOmnirouteFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { odstraniOmniroute } = await import("./omniroute-namestitev.server.ts");
  return odstraniOmniroute(await sessionToken());
});

/** Soglasje ob prvem zagonu: racunalnik postane lokalni streznik za Lino; brez soglasja uporaba ni mogoca. Dati ga je mogoce samo na tem racunalniku. */
export const soglasjeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  return { dano: await soglasjeDano() };
});

export const daSoglasjeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  assertLocalSetup(setupOrigin());
  await daSoglasje();
  return { dano: true as const };
});

/** Opozorilo ob prvem zagonu (lastnik 24. 11. 2026): »Razumem« z razlicico besedila; brez potrditve ni klicev in ne agentov. Samo na tem racunalniku. */
export const opozoriloFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  return { potrjeno: await opozoriloPotrjeno() };
});

export const potrdiOpozoriloFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  assertLocalSetup(setupOrigin());
  await potrdiOpozorilo();
  return { potrjeno: true as const };
});

/** Nastavitve > GitHub (lastnik 24. 11. 2026): prijava, gh ali kljuc; izbira repozitorijev in tokov. Kljuc nikoli nazaj odjemalcu. */
export const stanjeGithubFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeGithub(await sessionToken());
});

export const zacniPrijavoGithubFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zacniPrijavoGithub(await sessionToken());
});

export const preveriPrijavoGithubFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preveriPrijavoGithub(await sessionToken());
});

export const uporabiGhFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return uporabiGh(await sessionToken());
});

export const shraniKljucGithubFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniKljucGithub(await sessionToken(), typeof data?.kljuc === "string" ? data.kljuc : "");
  });

export const odjavaGithubFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return odjavaGithub(await sessionToken());
});

export const repozitorijiGithubFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return seznamRepozitorijev(await sessionToken());
});

export const tokoviGithubFn = createServerFn({ method: "POST" })
  .validator((data: { repozitorij?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return tokoviRepozitorija(await sessionToken(), data?.repozitorij);
  });

export const izbiraGithubFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiIzbiroGithub(await sessionToken());
});

export const shraniIzbiroGithubFn = createServerFn({ method: "POST" })
  .validator((data: { izbira?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniIzbiroGithub(await sessionToken(), data?.izbira);
  });

/** Naloga 16: telefon za oznako »Linija odprta/zaprta« (povezan, seznanjen, ne); samo branje. */
export const telefonZaLinijoFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return telefonZaLinijo(await sessionToken());
});

/** Telefon za asistentko (zaslon »Poveži telefon«): privzeto izklopljeno; QR in potrditev lastnika (asistent-telefon.server.ts). */
export const stanjeAsistentaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeAsistenta(await sessionToken());
});

export const shraniAsistentaFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown; naslov?: unknown; vrata?: unknown; ocenaIzida?: unknown; globalLink?: unknown; samodejniAgenti?: unknown; odobriOmrezje?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniAsistenta(await sessionToken(), { vklop: data?.vklop, naslov: data?.naslov, vrata: data?.vrata, ocenaIzida: data?.ocenaIzida, globalLink: data?.globalLink, samodejniAgenti: data?.samodejniAgenti, odobriOmrezje: data?.odobriOmrezje });
  });

export const zacniSeznanitevFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zacniSeznanitev(await sessionToken());
});

/** »Povezi s kodo«: 6-mestna koda za telefon (SPAKE2 kot v Safeer Linku, koda-seznanitev.ts). */
export const zacniSeznanitevSKodoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zacniSeznanitevSKodo(await sessionToken());
});

export const vnesiKodoTelefonaFn = createServerFn({ method: "POST" })
  .validator((data: { pairId?: unknown; koda?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return vnesiKodoTelefona(await sessionToken(), data?.pairId, data?.koda);
  });

/** Naloga 21 (N2): ob zapustitvi zaslona »Poveži telefon« neporabljeni QR ne velja vec; CRR2: samo QR tega zaslona (koda). */
export const prekliciSeznanitevFn = createServerFn({ method: "POST" })
  .validator((data: { koda?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await prekliciSeznanitev(await sessionToken(), data?.koda);
    return { ok: true };
  });

export const zapriSeznanitevSKodoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zapriSeznanitevSKodo(await sessionToken());
});

/** Lastnik koncna zaporo povezovanja s kodo (T1-N1): zaporo lahko sprozi neznanec iz omrezja. */
export const odkleniPovezovanjeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return odkleniPovezovanje(await sessionToken());
});

export const odlociSeznanitevFn = createServerFn({ method: "POST" })
  .validator((data: { koda?: unknown; sprejmi?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return odlociSeznanitev(await sessionToken(), data?.koda, data?.sprejmi);
  });

/** N5: lastnik potrdi, da se id telefona ujema z id-jem na telefonu; streznik zahteva potrditev pred »Dodaj« (asistent-telefon.server.ts). */
export const potrdiIdSeznanitveFn = createServerFn({ method: "POST" })
  .validator((data: { koda?: unknown; id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return potrdiIdSeznanitve(await sessionToken(), data?.koda, data?.id);
  });

export const odstraniNapravoFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return odstraniNapravo(await sessionToken(), data?.id);
  });

/** Spomin lastnika, faza 1 (lastnik 15. 11. 2026): stikalo (privzeto izklopljeno) in dejstva, ki jih uporabnik napise sam. */
export const spominFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return preberiSpomin(await sessionToken());
});

export const nastaviSpominFn = createServerFn({ method: "POST" })
  .validator((data: { vklopljen?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return nastaviSpomin(data?.vklopljen, await sessionToken());
  });

export const dodajDejstvoFn = createServerFn({ method: "POST" })
  .validator((data: { besedilo?: unknown; klicatelju?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return dodajDejstvo({ besedilo: data?.besedilo, klicatelju: data?.klicatelju }, await sessionToken());
  });

export const urediDejstvoFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; besedilo?: unknown; klicatelju?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return urediDejstvo(data?.id, { besedilo: data?.besedilo, klicatelju: data?.klicatelju }, await sessionToken());
  });

export const izbrisiDejstvoFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return izbrisiDejstvo(data?.id, await sessionToken());
  });

export const izbrisiVsaDejstvaFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return izbrisiVsaDejstva(await sessionToken());
});

export const izvoziSpominFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return izvoziSpomin(await sessionToken());
});

// »Kaj vem o tebi« (16. 12. 2026): graf znanja, ki ga Lina zapise med pogovorom, je viden, popravljiv in izbrisljiv. Samo lastnik.
async function grafZnanjaLastnik() {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  return { root, g: await import("./graf-znanja.server.ts") };
}

export const grafZnanjaFn = createServerFn({ method: "GET" }).handler(async () => {
  const { root, g } = await grafZnanjaLastnik();
  return g.pregledGrafaZnanja(root);
});

export const nastaviGrafZnanjaFn = createServerFn({ method: "POST" })
  .validator((data: { vklopljen?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, g } = await grafZnanjaLastnik();
    return g.nastaviGrafZnanja(root, data?.vklopljen);
  });

export const urediTrditevZnanjaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; trditev?: unknown; status?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, g } = await grafZnanjaLastnik();
    return g.urediTrditevZnanja(root, data?.id, { trditev: data?.trditev, status: data?.status });
  });

export const izbrisiTrditevZnanjaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, g } = await grafZnanjaLastnik();
    return g.izbrisiTrditevZnanja(root, data?.id);
  });

export const pozabiGrafZnanjaFn = createServerFn({ method: "POST" }).handler(async () => {
  const { root, g } = await grafZnanjaLastnik();
  return g.pozabiGrafZnanja(root);
});

/** Napake naprav (nastavitve in vnos): podobno kot nujni klici, v isti komponenti. */
export const napakeNastavitveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  return pridobiStanjeNapak();
});

export const zetonNapakeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  if (!jeLokalnaZahteva(lokalnaZahteva())) {
    throw new Error("Žeton je na voljo samo z istega računalnika.");
  }
  return pridobiZetonNapake();
});

export const shraniNapakeFn = createServerFn({ method: "POST" })
  .validator((data: { obvesti?: unknown; stevilka?: unknown; pozabiStevilko?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    await requireOwner(await sessionToken(), resolveDataDir());
    return shraniNastavitveNapak(
      {
        obvesti: typeof data?.obvesti === "boolean" ? data.obvesti : undefined,
        stevilka: typeof data?.stevilka === "string" ? data.stevilka : undefined,
        pozabiStevilko: typeof data?.pozabiStevilko === "boolean" ? data.pozabiStevilko : undefined,
      }
    );
  });

export const asistentZgodovinaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return asistentZgodovina(await sessionToken());
});

/** F5: osvezevanje pogovora: ce se podpis ni spremenil, ne vrne zgodovine. */
export const zgodovinaZaOsvezitevFn = createServerFn({ method: "GET" })
  .validator((data: { podpis?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { zgodovinaZaOsvezitev } = await import("./asistent-pogovor.server.ts");
    return zgodovinaZaOsvezitev(await sessionToken(), undefined, typeof data?.podpis === "string" ? data.podpis : undefined);
  });

/** Zahteva nosi veljaven žeton lupine (okno Line). */
async function zahtevaIzLupine(): Promise<boolean> {
  const { GLAVA_LUPINE, veljavenZetonLupine, zetonLupine } = await import("./lupina.server.ts");
  return veljavenZetonLupine(getRequest().headers.get(GLAVA_LUPINE), zetonLupine());
}

export const asistentFn = createServerFn({ method: "POST" })
  .validator((data: { besedilo?: string; idSporocila?: string; priponke?: Array<{ ime: string; mime: string; podatki: string }>; tipkano?: boolean }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    // Priponke preveri pripraviPriponke (vrsta po vsebini, velikost, ponudnik); tu gre naprej samo seznam.
    return asistentPogovorZId(data?.idSporocila, String(data?.besedilo ?? ""), await sessionToken(), undefined, Array.isArray(data?.priponke) ? data.priponke : undefined, undefined, undefined, undefined, undefined, await zahtevaIzLupine(), data?.tipkano === true);
  });

/** F4: umakne zadnjo izmenjavo (nic se ne izbrise), odjemalec nato sporocilo (ali popravljeno besedilo) poslje znova. */
export const pripraviPonovitevFn = createServerFn({ method: "POST" })
  .validator((data: { besedilo?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { pripraviPonovitev } = await import("./pogovor-ponovi.server.ts");
    return pripraviPonovitev(await sessionToken(), undefined, typeof data?.besedilo === "string" ? data.besedilo : undefined);
  });

/** F2 pretakanje: varen osnutek odgovora v nastajanju (kratko povprasevanje med cakanjem). */
export const osnutekOdgovoraFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { osnutekZaLastnika } = await import("./asistent-pogovor.server.ts");
  return { besedilo: await osnutekZaLastnika(await sessionToken()) };
});

/** F2: gumb »Ustavi« prekine tudi klic modela na strezniku (ne le cakanja v brskalniku). */
export const ustaviPogovorFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { ustaviPogovor } = await import("./asistent-pogovor.server.ts");
  return { ustavljeno: await ustaviPogovor(await sessionToken()) };
});

/** Naloga 49 (tocka 3): nastavitev testnega PC v Nastavitvah (samo lastnik). */
export const testniPcFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeTestnegaPcLastnika } = await import("./razvojni-tok.server.ts");
  return stanjeTestnegaPcLastnika(await sessionToken());
});
export const shraniTestniPcFn = createServerFn({ method: "POST" })
  .validator((data: Record<string, unknown>) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniTestniPcLastnika } = await import("./razvojni-tok.server.ts");
    // ves obrazec gre funkciji, ki ima svoj seznam polj (opazanje 0096: ovoj ne nasteva polj)
    return shraniTestniPcLastnika(await sessionToken(), data);
  });
export const preveriTestniPcFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { preveriTestniPcLastnika } = await import("./razvojni-tok.server.ts");
  return preveriTestniPcLastnika(await sessionToken());
});

/** Naloga 49: lastnikov klik »Da, uporabi sibkejsega« (enkratna ponudba za eno sporocilo; id je iz odgovora asistentFn). */
export const asistentSibkejsiFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return asistentPogovorSibkejsi(typeof data?.id === "string" ? data.id : null, await sessionToken());
  });

/** S7 »vprasaj« (lastnik 14. 12. 2026): lastnikov klik »Dovoli za ta pogovor« (samo seja lastnika; velja za pogovor, najvec 12 ur). */
export const dovoliZasebnoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { dovoliZasebnoZaPogovor } = await import("./izbira-mozganov.server.ts");
  return dovoliZasebnoZaPogovor(await sessionToken());
});

export const koledarSeznamFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return koledarSeznam(await sessionToken());
});

export const koledarDodajFn = createServerFn({ method: "POST" })
  .validator((data: { vrsta?: string; naslov?: string; cas?: string | null }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return koledarDodaj(data, await sessionToken());
  });

export const koledarSpremeniFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string; opravljeno?: boolean; obvesceno?: boolean }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return koledarSpremeni(String(data?.id ?? ""), { opravljeno: data?.opravljeno, obvesceno: data?.obvesceno }, await sessionToken());
  });

export const koledarIzbrisiFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return koledarIzbrisi(String(data?.id ?? ""), await sessionToken());
  });

export const prepisFn = createServerFn({ method: "POST" })
  .validator((data: { zvok?: string; mime?: string; jezik?: unknown }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return prepisiZvok(String(data?.zvok ?? ""), String(data?.mime ?? ""), await sessionToken(), undefined, undefined, { jezik: data?.jezik });
  });

/** F5 pretocni glas: kosi PCM med snemanjem (zeton seje, lastnik ob vsakem kosu); takojsnji ukaz pred koncem govora. */
export const zacniGlasTokFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { zacniTok } = await import("./glas-tok.server.ts");
  return zacniTok(await sessionToken());
});

export const kosGlasTokaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string; st?: number; pcm?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { kosToka } = await import("./glas-tok.server.ts");
    return kosToka(String(data?.id ?? ""), Number(data?.st), String(data?.pcm ?? ""), await sessionToken());
  });

export const koncajGlasTokFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { koncajTok } = await import("./glas-tok.server.ts");
    return koncajTok(String(data?.id ?? ""), await sessionToken());
  });

/** F5 nastavitve glasu: pretocni glas (privzeto vklopljen) in lokalni Whisper (stanje, izbira, pripravljen ukaz - nikoli izveden). */
export const nastavitveGlasuFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const token = await sessionToken();
  const { preberiStanjeWhisperja } = await import("./whisper-lokalno.server.ts");
  const whisper = await preberiStanjeWhisperja(token);
  const { tokVklopljen } = await import("./glas-tok.server.ts");
  return { tok: await tokVklopljen(), whisper };
});

export const nastaviGlasTokFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviTok } = await import("./glas-tok.server.ts");
    return nastaviTok(data?.vklop, await sessionToken());
  });

export const nastaviWhisperFn = createServerFn({ method: "POST" })
  .validator((data: { izbran?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviWhisper } = await import("./whisper-lokalno.server.ts");
    return nastaviWhisper(data?.izbran, await sessionToken());
  });

/** 0.2.46 glasovni ukaz nad oznacenim: predlog, zamenja ga lupina po potrditvi. */
export const urediOznacenoFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: string; oznaceno?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { urediOznaceno } = await import("./ukazi-oznaceno.server.ts");
    return urediOznaceno(String(data?.ukaz ?? ""), String(data?.oznaceno ?? ""), await sessionToken());
  });

/** 0.2.46 narek v tuje polje: samo lokalni RSDO (lupina, bliznjica Ctrl+Alt+D, LINA_NAREK=1). */
export const narekFn = createServerFn({ method: "POST" })
  .validator((data: { zvok?: string; mime?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { narekLokalno } = await import("./narek-lokalno.server.ts");
    return narekLokalno(String(data?.zvok ?? ""), String(data?.mime ?? ""), await sessionToken());
  });

export const govorFn = createServerFn({ method: "POST" })
  .validator((data: { besedilo?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return govorZaBesedilo(String(data?.besedilo ?? ""), await sessionToken());
  });

export const imenikSeznamFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return imenikSeznam(await sessionToken());
});

export const imenikShraniFn = createServerFn({ method: "POST" })
  .validator((data: { ime?: string; telefon?: string; opomba?: string; samoNov?: boolean }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return imenikShrani(data, await sessionToken());
  });

/** Gumb »Blokiraj to stevilko« na kartici klica in razveljavitev (T2). */
export const blokirajStevilkoFn = createServerFn({ method: "POST" })
  .validator((data: { stevilka?: string; blokiraj?: boolean }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return blokirajStevilko(data?.stevilka, data?.blokiraj, await sessionToken());
  });

export const imenikIzbrisiFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return imenikIzbrisi(String(data.id ?? ""), await sessionToken());
  });

/** Novice (lastnik 21. 11. 2026): viri, pregled in ocene z modelom. Vsak klic zahteva sejo lastnika; viri se berejo samo prek varnega prenosa (zasebni naslovi so zavrnjeni). */
export const noviceBeriFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return noviceBeri(await sessionToken());
});

export const noviceOsveziFn = createServerFn({ method: "POST" })
  .validator((data: { sila?: boolean }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return noviceOsvezi(data?.sila === true, await sessionToken());
  });

export const noviceDodajVirFn = createServerFn({ method: "POST" })
  .validator((data: { vrsta?: string; vnos?: string; ime?: string; kategorija?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return noviceDodajVir(data, await sessionToken());
  });

export const noviceOdstraniVirFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return noviceOdstraniVir(String(data?.id ?? ""), await sessionToken());
  });

export const noviceShraniFn = createServerFn({ method: "POST" })
  .validator((data: { zanimanja?: string; nastavitve?: { najvec?: number; najvecNaKategorijo?: number; prag?: number } }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return noviceShrani({ zanimanja: data?.zanimanja, nastavitve: data?.nastavitve }, await sessionToken());
  });

export const noviceOceniFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return noviceOceni(await sessionToken());
});

/** Samostojna opravila Line (pravila avtonomije, 15. 11. 2026): stanje, dnevnik in ukazi lastnika. Vsak klic zahteva sejo lastnika. */
export const stanjeAvtonomijeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeAvtonomije(await sessionToken());
});

export const dnevnikAvtonomijeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return dnevnikAvtonomije(await sessionToken());
});

export const ukazAvtonomijeFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return ukazAvtonomije(await sessionToken(), data?.ukaz);
  });

/**
 * Zavihek Racunalnik: naloge za Claude Code (claude-naloge.server.ts). Zagon samo po potrditvi lastnika; razlog zavrnitve je stalna koda.
 */
export const stanjeClaudeNalogFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeClaudeNalog(await sessionToken());
});

export const ukazClaudeNalogFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    try {
      return { ok: true as const, stanje: await ukazClaudeNalog(await sessionToken(), data?.ukaz) };
    } catch (e) {
      if (e instanceof ClaudeNalogaNapaka) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

/** Vprasanja agenta (naloga 23): odprta vprasanja in dnevnik dela; odgovor lastnika (»dovoli« samo z geslom). */
export const stanjeVprasanjAgentovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return brezZaslona(await stanjeVprasanj(await sessionToken()));
});

export const odgovorVprasanjaAgentaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; odlocitev?: unknown; zgostitev?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    try {
      return { ok: true as const, stanje: brezZaslona(await odgovorVprasanja(await sessionToken(), data ?? {})) };
    } catch (e) {
      if (e instanceof VprasanjeNapaka) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

/**
 * Okno sproti (lastnik 27. 12. 2026): pocaka na spremembo shrambe vprasanj (najvec 20 s) in vrne ID-je cakajocih vprasanj vseh vrst, tudi
 * zanke zaslona, brez vsebine - za sistemsko obvestilo na ID. odkar = zadnja znana stevilka sprememb (-1 = takoj).
 */
export const cakajVprasanjaAgentovFn = createServerFn({ method: "POST" })
  .validator((data: { odkar?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return cakajVprasanja(await sessionToken(), data?.odkar);
  });

/** Pregledani klici: branje brez podatka, zapis s podatkom (samo lastnik). */
export const preverjeniKliciFn = createServerFn({ method: "POST" })
  .validator((data: { novo?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { preverjeniKlici } = await import("./preverjeni-klici.server.ts");
    return preverjeniKlici(await sessionToken(), data?.novo);
  });

export const dnevnikDelaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { dnevnikDela } = await import("./dnevnik-dela.server.ts");
  return dnevnikDela(await sessionToken());
});

/** Orkestrator (Lina sama vodi vecstopenjsko nalogo z orodji, 25. 11. 2026): stanje, nova naloga, ustavi, odgovor, potrdi/zavrni. */
/** A8: napredek tekočih nalog za pogovor (lahka poizvedba, ne celotno stanje orkestratorja). */
export const napredekNalogFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { napredekNalog } = await import("./projekt.server.ts");
  return { vrstice: await napredekNalog(await sessionToken()).catch(() => [] as string[]) };
});

export const stanjeOrkestratorjaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeOrkestratorja } = await import("./orkestrator.server.ts");
  return stanjeOrkestratorja(await sessionToken());
});

export const ukazOrkestratorjaFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { ukazOrkestratorja, OrkestratorNapaka } = await import("./orkestrator.server.ts");
    // pregled V6 (naloga 9): brez gesla novo nalogo ustvari samo okno lupine (zeton, ki ga lupina doda samo svojim zahtevam)
    const { GLAVA_LUPINE, veljavenZetonLupine, zetonLupine } = await import("./lupina.server.ts");
    try {
      return { ok: true as const, stanje: await ukazOrkestratorja(await sessionToken(), data?.ukaz, undefined, veljavenZetonLupine(getRequest().headers.get(GLAVA_LUPINE), zetonLupine())) };
    } catch (e) {
      if (e instanceof OrkestratorNapaka) return { ok: false as const, razlog: e.koda };
      if (e instanceof VprasanjeNapaka) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

/** Gumb z mapo v seji naloge: odjemalec pošlje samo ID projekta, pot je iz podpisanega zapisa projekta. */
export const odpriMapoProjektaFn = createServerFn({ method: "POST" })
  .validator((data: { projekt?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { odpriMapoProjekta } = await import("./mapa-naloge.server.ts");
    const { GLAVA_LUPINE, veljavenZetonLupine, zetonLupine } = await import("./lupina.server.ts");
    const izLupine = veljavenZetonLupine(getRequest().headers.get(GLAVA_LUPINE), zetonLupine());
    return odpriMapoProjekta(await sessionToken(), data?.projekt, undefined, undefined, undefined, undefined, izLupine).catch(async (e) => {
      if (e instanceof Error && e.message === "geslo") return { ok: false, mapa: "", razlog: (await import("./besedila.ts")).t("vaGeslo"), datoteke: [], vec: 0 };
      throw e;
    });
  });

export const nastaviOrkestratorFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    const { nastaviOrkestrator } = await import("./orkestrator.server.ts");
    return { vklopljen: await nastaviOrkestrator(data.vklop, root) };
  });

export const stanjeSlackFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeSlack(await sessionToken());
});

export const poveziSlackFn = createServerFn({ method: "POST" })
  .validator((data: { vnos?: string }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return poveziSlack(await sessionToken(), String(data?.vnos ?? ""));
  });

export const pozabiSlackFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiSlack(await sessionToken());
});

/** Rutine in proaktivni pregledi (po vzoru OpenBot / OpenDuet): seznam, ustvarjanje, preklop, zagon zdaj in izbris. */
export const stanjeRutinFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeRutin } = await import("./rutine.server.ts");
  return stanjeRutin(await sessionToken());
});

export const ukazRutinFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { ukazRutin, RutinaNapaka } = await import("./rutine.server.ts");
    const { GLAVA_LUPINE, veljavenZetonLupine, zetonLupine } = await import("./lupina.server.ts");
    try {
      return {
        ok: true as const,
        stanje: await ukazRutin(
          await sessionToken(),
          data?.ukaz,
          undefined,
          veljavenZetonLupine(getRequest().headers.get(GLAVA_LUPINE), zetonLupine()),
        ),
      };
    } catch (e) {
      if (e instanceof RutinaNapaka) return { ok: false as const, razlog: e.koda };
      throw e;
    }
  });

/** Naloga 53: stikala pravil programiranja (najprej preizkus ...); privzeto vklopljena, spremeni samo lastnik. */
export const nastaviPraviloProgramiranjaFn = createServerFn({ method: "POST" })
  .validator((data: { pravilo?: unknown; vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const { nastaviPraviloProgramiranja } = await import("./orkestrator.server.ts");
    return { vklopljen: await nastaviPraviloProgramiranja(data?.pravilo, data?.vklop, root) };
  });

/** NALOGA-92: kopije pred prepisom datotek (orodja Line in Kernela) - seznam za lastnika. */
export const kopijePrepisovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const { seznamKopij } = await import("./kopije-prepisov.server.ts");
  return { kopije: await seznamKopij(root) };
});

/** NALOGA-92: »Povrni prejšnjo različico« - samo lastnik; pot je iz shranjenega seznama, nikoli iz zahteve. */
export const povrniKopijoPrepisaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const { povrniKopijo } = await import("./kopije-prepisov.server.ts");
    const izid = await povrniKopijo(root, data?.id);
    if (izid.ok) await (await import("./razveljavi-zapis.server.ts")).pozabiRazveljavljeno(root, izid.pot);
    return izid;
  });

/** Gumb »Razveljavi zadnji zapis« na končani nalogi: samo lastnik; odjemalec pošlje samo id naloge, pot in vsebina sta iz podpisanega stanja. */
export const razveljaviZapisFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; klic?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    if (typeof data?.id !== "string") throw new Error("Neveljavna naloga.");
    // klic: dejanje, ki ga gumb kaze; strezik zavrne, ce ni vec zadnje (gumb ne ve, da je premik ze vrnjen)
    if (data.klic !== undefined && (typeof data.klic !== "string" || data.klic.length > 200)) throw new Error("Neveljaven klic.");
    const { razveljaviKotLastnik } = await import("./razveljavi-zapis.server.ts");
    return razveljaviKotLastnik(await sessionToken(), await zahtevaIzLupine(), data.id, undefined, undefined, data.klic);
  });

/** Naloga 40: stikalo »Lina-Kernel (Lina sama zažene orodja računalnika)«; izklop takoj ugasne tekoci Kernel. */
export const nastaviKernelFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    const { nastaviKernel } = await import("./lina-kernel.server.ts");
    return { vklopljen: await nastaviKernel(data.vklop, root) };
  });

/** Naloga 41: najvec sporocil med agenti v eni niti brez lastnika (1-10, privzeto 4); spremeni ga samo lastnik v vmesniku. */
export const nastaviVarovalaAgentovFn = createServerFn({ method: "POST" })
  .validator((data: { najvecObratov?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviVarovalaAgentov } = await import("./varovala-agentov.server.ts");
    return { najvecObratov: await nastaviVarovalaAgentov(await sessionToken(), data?.najvecObratov, resolveDataDir()) };
  });

/** Nacrt naloge (nacrt.html) za izoliran okvir: varno prebran in ovit s CSP na strezniku; brez nacrta null. */
export const nacrtClaudeNalogeFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    try {
      return { html: await nacrtClaudeNaloge(await sessionToken(), data?.id) };
    } catch (e) {
      if (e instanceof ClaudeNalogaNapaka) return { html: null };
      throw e;
    }
  });

export const nastaviNacrtDiagramFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    return { vklopljen: await nastaviNacrt(data.vklop, root) };
  });

/**
 * Zavihek Racunalnik: gradnje na GitHubu (gradnje-github.server.ts, lastnik 24. 11. 2026). Zagon samo po potrditvi lastnika;
 * pot namestitve in mapo izbere streznik iz stanja; razlog zavrnitve je stalna koda.
 */
export const stanjeGradenjFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeGradenj(await sessionToken());
});

export const ukazGradenjFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    try {
      return { ok: true as const, stanje: await ukazGradenj(await sessionToken(), data?.ukaz) };
    } catch (e) {
      if (e instanceof GradnjaNapaka) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

/**
 * Izbirni dodatek Soniox (dobeseden zapis govora): stanje, shranjevanje in pozabljanje lastnikovega kljuca. Vklop je pravilo
 * `sonioxVklop` (savePravilaFn), privzeto izklopljeno. Kljuc nikoli ne gre nazaj v brskalnik: odgovor pove samo, ali je shranjen.
 */
export const stanjeSonioxFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return stanjeSoniox(await sessionToken());
});

export const shraniSonioxKljucFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return shraniSonioxKljuc(typeof data?.kljuc === "string" ? data.kljuc : "", await sessionToken());
  });

export const pozabiSonioxKljucFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return pozabiSonioxKljuc(await sessionToken());
});

/** Strani, kjer sme Lina delati (naloga #13): seznam, dovoli, preklici. Samo lastnik; gesla se ne hranijo nikjer. */
export const seznamStraniFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  return seznamStrani();
});

export const dovoliStranFn = createServerFn({ method: "POST" })
  .validator((data: { izvor?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return dovoliStran(data?.izvor, await sessionToken());
  });

/** Nastavitve > Dovoljenja (02f): seznam in preklic dovoljenj »velja tudi za vse podobne«; samo lastnik. Dodajanja tu NI. */
export const seznamDovoljenjFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return seznamDovoljenj(await sessionToken());
});

export const prekliciDovoljenjeFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return prekliciDovoljenje(await sessionToken(), data?.id);
  });

export const seznamDovoljenihProgramovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return seznamDovoljenihProgramov(await sessionToken());
});

export const pozabiDovoljenProgramFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return pozabiDovoljenProgram(await sessionToken(), data?.id);
  });

export const preklicStranFn = createServerFn({ method: "POST" })
  .validator((data: { izvor?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return preklicStran(data?.izvor, await sessionToken());
  });

// --- 22. 11. 2026: slike in video (slike-generator, video-generator), ciscenje zvoka klicev, dnevna motivacija. Samo lastnik (zeton seje).
export const knjiznicaSlikFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { knjiznicaSlik } = await import("./slike-generator.server.ts");
  return knjiznicaSlik(await sessionToken());
});

export const generirajSlikoFn = createServerFn({ method: "POST" })
  .validator((data: { opis?: unknown; stevilo?: unknown; razmerje?: unknown; serija?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { generirajSliko } = await import("./slike-generator.server.ts");
    return generirajSliko(data?.opis, await sessionToken(), undefined, { stevilo: data?.stevilo, razmerje: data?.razmerje, serija: data?.serija });
  });

export const generirajVideoFn = createServerFn({ method: "POST" })
  .validator((data: { opis?: unknown; sekund?: unknown; razmerje?: unknown; zvok?: unknown; serija?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { generirajVideo } = await import("./video-generator.server.ts");
    return generirajVideo(data?.opis, await sessionToken(), undefined, { sekund: data?.sekund, razmerje: data?.razmerje, zvok: data?.zvok, serija: data?.serija });
  });

export const nastavitveZvokaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { preberiNastavitveZvoka } = await import("./zvok-ciscenje.server.ts");
  return preberiNastavitveZvoka(await sessionToken());
});

export const nastaviCiscenjeKlicevFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviCiscenjeKlicev } = await import("./zvok-ciscenje.server.ts");
    return nastaviCiscenjeKlicev(data?.vklop, await sessionToken());
  });

// --- 24. 11. 2026 (N3): izbira jezika vmesnika na strezniku, da prezivi nova vrata namizne lupine. Branje brez prijave, zapis samo lastnik.
export const preberiJezikFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  const { preberiIzbiroJezika } = await import("./jezik.server.ts");
  return preberiIzbiroJezika();
});

export const shraniJezikFn = createServerFn({ method: "POST" })
  .validator((data: { izbira?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniIzbiroJezika } = await import("./jezik.server.ts");
    return shraniIzbiroJezika(data?.izbira, await sessionToken());
  });

// --- NALOGA-58: spomin vmesnika (kje je uporabnik ostal) na strezniku, ker nova vrata lupine izgubijo localStorage. Samo lastnik.
export const preberiSpominVmesnikaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  const { preberiSpominVmesnika } = await import("./spomin-vmesnika.server.ts");
  return preberiSpominVmesnika(await sessionToken());
});

export const shraniSpominVmesnikaFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => data)
  .handler(async ({ data }) => {
    noStore();
    const { shraniSpominVmesnika } = await import("./spomin-vmesnika.server.ts");
    return shraniSpominVmesnika(data, await sessionToken());
  });

export const pozabiSpominVmesnikaFn = createServerFn({ method: "POST" })
  .validator((klik: unknown) => klik)
  .handler(async ({ data }) => {
    noStore();
    const { pozabiSpominVmesnika } = await import("./spomin-vmesnika.server.ts");
    return pozabiSpominVmesnika(await sessionToken(), undefined, data);
  });

export const dnevnaMotivacijaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { dnevnaMotivacija } = await import("./motivacija.server.ts");
  return dnevnaMotivacija(await sessionToken());
});

export const nastaviMotivacijoFn = createServerFn({ method: "POST" })
  .validator((data: { popravek?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviMotivacijo } = await import("./motivacija.server.ts");
    return nastaviMotivacijo(data?.popravek, await sessionToken());
  });

/** Zagon ob prijavi (naloga 21): stanje in stikalo v Nastavitvah. */
export const samodejniZagonFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeSamodejnegaZagona } = await import("./samodejni-zagon.server.ts");
  return stanjeSamodejnegaZagona(await sessionToken());
});

export const nastaviSamodejniZagonFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviSamodejniZagon } = await import("./samodejni-zagon.server.ts");
    return nastaviSamodejniZagon(data?.vklop, await sessionToken());
  });

/** Samo branje (brez ustvarjanja misli): stikalo v Nastavitvah in kartica v jeziku brez misli (25. 11. 2026). */
export const motivacijaStanjeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { preberiMotivacijo } = await import("./motivacija.server.ts");
  return preberiMotivacijo(await sessionToken());
});

// --- 22. 11. 2026: branje ustvarjene slike ali videa za okno Slike in video (samo lastnik, data URL).
export const medijPodatkiFn = createServerFn({ method: "GET" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { preberiMedij } = await import("./mediji-datoteka.server.ts");
    return preberiMedij(data?.id, await sessionToken());
  });

// --- 22. 11. 2026: spomin pogovorov asistentke (privzeto vklopljen, lastnik), stikalo in brisanje v Nastavitvah.
export const spominPogovorovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeSpominaPogovorov } = await import("./spomin-pogovor.server.ts");
  return stanjeSpominaPogovorov(await sessionToken());
});

export const nastaviSpominPogovorovFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviSpominPogovorov } = await import("./spomin-pogovor.server.ts");
    return nastaviSpominPogovorov(data?.vklop, await sessionToken());
  });

export const izbrisiSpominPogovorovFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { izbrisiSpominPogovorov } = await import("./spomin-pogovor.server.ts");
  return izbrisiSpominPogovorov(await sessionToken());
});

// --- Naloga 43: stikalo »Lina sme videti zaslon« (privzeto vklopljeno, lastnikova ideja), samo lastnik.
export const zaslonStikaloFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeZaslonaLastnik } = await import("./zaslon-naprave.server.ts");
  return stanjeZaslonaLastnik(await sessionToken());
});

export const nastaviZaslonStikaloFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown; stopnja?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviZaslonLastnik } = await import("./zaslon-naprave.server.ts");
    // NALOGA-67: stopnja opazovanja (nikoli / naloga / obcasno / sproti) ali stara oblika vklop
    return nastaviZaslonLastnik(data?.vklop, await sessionToken(), undefined, data?.stopnja);
  });

// --- NALOGA-67: povzetki opazovanja racunalnika (stopnji »Obcasni povzetki« in »Sproti«), samo lastnik.
export const povzetkiOpazovanjaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { povzetkiOpazovanjaLastnik } = await import("./opazovanje.server.ts");
  return povzetkiOpazovanjaLastnik(await sessionToken());
});

export const pozabiPovzetkeOpazovanjaFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { pozabiPovzetkeLastnik } = await import("./opazovanje.server.ts");
  return pozabiPovzetkeLastnik(await sessionToken());
});

// --- NALOGA-67: osebni predlogi iz uporabe v Lini (lokalno, samo lastni dogodki), samo lastnik.
export const stanjePredlogovFn = createServerFn({ method: "POST" })
  .validator((data: { pripete?: unknown; dovoljene?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { stanjePredlogov } = await import("./predlogi.server.ts");
    return stanjePredlogov(data?.pripete, await sessionToken(), undefined, undefined, data?.dovoljene);
  });

export const zabeleziObiskFn = createServerFn({ method: "POST" })
  .validator((data: { stran?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { zabeleziObiskLastnik } = await import("./predlogi.server.ts");
    return zabeleziObiskLastnik(data?.stran, await sessionToken());
  });

export const odzivNaPredlogFn = createServerFn({ method: "POST" })
  .validator((data: { odziv?: unknown; ploscica?: unknown; pripete?: unknown; dovoljene?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { odzivNaPredlogLastnik } = await import("./predlogi.server.ts");
    return odzivNaPredlogLastnik(data?.odziv, data?.ploscica, data?.pripete, await sessionToken(), undefined, undefined, data?.dovoljene);
  });

export const nastaviPredlogeFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviPredlogeLastnik } = await import("./predlogi.server.ts");
    return nastaviPredlogeLastnik(data?.vklop, await sessionToken());
  });

// --- 22. 11. 2026: samoucenje Line (privzeto vklopljeno, lastnik): stikalo, seznam naucenih tem, pozabi temo / vse.
export const samoucenjeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeSamoucenja } = await import("./samoucenje-pogovor.server.ts");
  return stanjeSamoucenja(await sessionToken());
});

export const nastaviSamoucenjeFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviSamoucenjeLastnik } = await import("./samoucenje-pogovor.server.ts");
    return nastaviSamoucenjeLastnik(data?.vklop, await sessionToken());
  });

export const pozabiTemoFn = createServerFn({ method: "POST" })
  .validator((data: { tema?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { pozabiTemoLastnik } = await import("./samoucenje-pogovor.server.ts");
    return pozabiTemoLastnik(data?.tema, await sessionToken());
  });

export const pozabiVseSamoucenjeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { pozabiVseLastnik } = await import("./samoucenje-pogovor.server.ts");
  return pozabiVseLastnik(await sessionToken());
});

// --- 29. 11. 2026 (naloga 56): iskanje po dokumentih podjetja za asistentko (privzeto vklopljeno), mapa po izbiri, samo lastnik.
export const dokumentiFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeDokumentov } = await import("./dokumenti-podjetja.server.ts");
  return stanjeDokumentov(await sessionToken());
});

export const nastaviDokumenteFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown; mapa?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviDokumente } = await import("./dokumenti-podjetja.server.ts");
    return nastaviDokumente(await sessionToken(), { vklop: data?.vklop, mapa: data?.mapa });
  });

// --- Grafi (OpenCharts, samo branje): simboli = lastnikove pozicije, sveče samo za shranjene pozicije. Samo lastnik.
export const grafiSimboliFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { simboliGrafovLastnik } = await import("./grafi.server.ts");
  return simboliGrafovLastnik(await sessionToken());
});

export const grafiSveceFn = createServerFn({ method: "POST" })
  .validator((data: { simbol?: unknown; vrsta?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { sveceGrafaLastnik } = await import("./grafi.server.ts");
    return sveceGrafaLastnik(await sessionToken(), data?.simbol, data?.vrsta);
  });

// --- NALOGA-91: zvezki virov s citati (privzeto vklopljeno), samo lastnik.
export const zvezkiFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeZvezkov } = await import("./zvezki.server.ts");
  return stanjeZvezkov(await sessionToken());
});

type VnosZvezka = { dejanje?: unknown; vklop?: unknown; ime?: unknown; zvezek?: unknown; vir?: unknown; vKontekstu?: unknown; vrsta?: unknown; vnos?: unknown; vprasanje?: unknown };

export const zvezkiDejanjeFn = createServerFn({ method: "POST" })
  .validator((data: VnosZvezka) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const z = await import("./zvezki.server.ts");
    const token = await sessionToken();
    switch (data?.dejanje) {
      case "stikalo":
        return z.nastaviZvezke(token, { vklop: data.vklop });
      case "ustvari":
        return z.ustvariZvezek(token, data.ime);
      case "izbrisi":
        return z.izbrisiZvezek(token, data.zvezek);
      case "dodajVir":
        return z.dodajVir(token, data.zvezek, (data.vnos ?? {}) as Parameters<typeof z.dodajVir>[2]);
      case "izbrisiVir":
        return z.izbrisiVir(token, data.zvezek, data.vir);
      case "kontekst":
        return z.nastaviVir(token, data.zvezek, data.vir, { vKontekstu: data.vKontekstu });
      case "preoblikuj":
        return z.preoblikujVir(token, data.zvezek, data.vir, data.vrsta);
      default:
        throw new Error("Neznano dejanje zvezka.");
    }
  });

export const vprasajZvezekFn = createServerFn({ method: "POST" })
  .validator((data: { zvezek?: unknown; vprasanje?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { vprasajZvezek } = await import("./zvezki.server.ts");
    return vprasajZvezek(await sessionToken(), data?.zvezek, data?.vprasanje);
  });

export const zvokZvezkaFn = createServerFn({ method: "POST" })
  .validator((data: { zvezek?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { zvokZvezka } = await import("./zvezki.server.ts");
    return zvokZvezka(await sessionToken(), data?.zvezek);
  });

// --- 22. 11. 2026: nastavitve obvestil (enotna odlocitev obvestil, obvestila-odlocitev.ts), samo lastnik.
export const nastavitveObvestilFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { preberiNastavitveObvestil } = await import("./obvestila.server.ts");
  return preberiNastavitveObvestil(await sessionToken());
});

export const shraniObvestilaFn = createServerFn({ method: "POST" })
  .validator((data: { popravek?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniNastavitveObvestil } = await import("./obvestila.server.ts");
    return shraniNastavitveObvestil(data?.popravek, await sessionToken());
  });

// --- 18. 12. 2026: kraj uporabnika (privzeti kraj za vreme, kolesa, sonce), samo lastnik.
export const krajUporabnikaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { preberiKrajUporabnika } = await import("./kraj-uporabnika.server.ts");
  return preberiKrajUporabnika(await sessionToken());
});

export const shraniKrajUporabnikaFn = createServerFn({ method: "POST" })
  .validator((data: { kraj?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniKrajUporabnika } = await import("./kraj-uporabnika.server.ts");
    return shraniKrajUporabnika(data?.kraj, await sessionToken());
  });

// --- NALOGA-85: dnevna meja porabe placljivih modelov in pregled porabe (samo lastnik).
export const stanjePorabeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeMejePorabe } = await import("./meja-porabe.server.ts");
  return stanjeMejePorabe(await sessionToken());
});

export const shraniMejoPorabeFn = createServerFn({ method: "POST" })
  .validator((data: { popravek?: unknown }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniMejoPorabe } = await import("./meja-porabe.server.ts");
    return shraniMejoPorabe(data?.popravek, await sessionToken());
  });

export const nadaljujPorabaDanesFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { nadaljujPorabaDanes } = await import("./meja-porabe.server.ts");
  return nadaljujPorabaDanes(await sessionToken());
});

// --- 23. 11. 2026: vgrajena posodobitev Line (Linux .deb), samo lastnik. Zagon ne sprejme podatkov iz brskalnika.
export const stanjePosodobitveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjePosodobitve } = await import("./posodobitev.server.ts");
  return stanjePosodobitve(await sessionToken());
});

export const posodobiLinoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { zacniPosodobitev } = await import("./posodobitev.server.ts");
  return zacniPosodobitev(await sessionToken());
});

/** U1: lastnik posodobitev, ki caka konec naloge ali klica, sprozi takoj. */
export const posodobiKljubCakanjuFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { posodobiKljubCakanju } = await import("./posodobitev.server.ts");
  return posodobiKljubCakanju(await sessionToken());
});

/** U1: utrip glasovnega pogovora v oknu Line (posodobitev ga ne prekine). */
export const glasovniPogovorFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  const { requireOwner } = await import("./auth.server.ts");
  const { resolveDataDir } = await import("./store.server.ts");
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  (await import("./aktivni-klic.ts")).oznaciGlasovniPogovor(root);
});

// --- Naloga 28 (26. 11. 2026): samodejna preverba posodobitev. Branje vrne samo stanje v pomnilniku (brez zahteve na GitHub).
export const obvestiloPosodobitveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { obvestiloPosodobitve } = await import("./posodobitev-samodejno.server.ts");
  return obvestiloPosodobitve(await sessionToken());
});

export const nastaviSamodejnoPosodobitevFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviSamodejno } = await import("./posodobitev-samodejno.server.ts");
    // vrednost gre naprej nespremenjena: tip (boolean) preveri nastaviSamodejno
    return nastaviSamodejno(await sessionToken(), data?.vklop);
  });

// --- 25. 11. 2026: drugi Safeer programi (samo namesceni, samo s seznama PAKETI). Brskalnik da samo ime; streznik ga preveri.
export const stanjeDrugihPaketovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeDrugihPaketov } = await import("./posodobitev.server.ts");
  return stanjeDrugihPaketov(await sessionToken());
});

export const posodobiPaketFn = createServerFn({ method: "POST" })
  .validator((data: { paket?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { zacniPosodobitev } = await import("./posodobitev.server.ts");
    return zacniPosodobitev(await sessionToken(), undefined, {}, typeof data?.paket === "string" ? data.paket : "");
  });

/** Pravo stanje dodatkov (vsebniki), da vmesnik ne trdi »deluje«, ce ne tece. */
export const stanjeDodatkovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const zeton = await sessionToken();
  // samo lastnik: brez prijave ne usklajujemo vsebnikov in ne vracamo stanja
  await requireOwner(zeton, resolveDataDir());
  void loadPravila().then((p) => uskladiEnkrat(p.dodatki)).catch(() => {});
  // slovenski (stalni proces RSDO): stanje v istem prikazu; poizvedba prijavljenega lastnika tudi ponovno poskusi zagon, ce namestitev
  // se ni bila koncana (pregled 029, najdba 11: brez prijave brez zagona procesa)
  void uskladiRsdoObPoizvedbi(zeton).catch(() => {});
  // Isti izracun kot za telefon (dodatki-telefon.server.ts); neuspela namestitev je vidna (najdba 12).
  const { stanje: slovenski, razlog: slovenskiRazlog } = stanjeSlovenskega();
  return { ...(await stanjaDodatkov()), slovenski, slovenskiRazlog };
});

/** Znanje iz datotek podjetja: vse samo za prijavljenega lastnika; odjemalec poslje ime in vsebino (base64), nikoli poti. */
const NAJVEC_B64_DOKUMENTA = Math.ceil((15 * 1024 * 1024) / 3) * 4 + 4;
export const naloziVirFn = createServerFn({ method: "POST" })
  .validator((data: { ime?: unknown; b64?: unknown }) => {
    if (!data || typeof data.ime !== "string" || typeof data.b64 !== "string" || data.b64.length > NAJVEC_B64_DOKUMENTA) {
      throw new Error("Dokument ni veljaven.");
    }
    return { ime: data.ime.slice(0, 255), b64: data.b64 };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return naloziVir(data.ime, data.b64, await sessionToken());
  });

export const seznamVirovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return seznamVirov(await sessionToken());
});

const idVira = (data: { id?: unknown }) => {
  if (!data || typeof data.id !== "string" || !/^[0-9a-f-]{36}$/.test(data.id)) throw new Error("Dokument ni veljaven.");
  return { id: data.id };
};

export const pregledViraFn = createServerFn({ method: "POST" })
  .validator(idVira)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return pregledVira(data.id, await sessionToken());
  });

/** Lastnik potrdi besedilo vira za znanje (N9: v klice gre sele po tej potrditvi). */
export const objaviVirFn = createServerFn({ method: "POST" })
  .validator(idVira)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return objaviVir(data.id, await sessionToken());
  });

export const izbrisiVirFn = createServerFn({ method: "POST" })
  .validator(idVira)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return izbrisiVir(data.id, await sessionToken());
  });

export const potrdiPredlogDatotekeFn = createServerFn({ method: "POST" })
  .validator((data: { ids?: unknown }) => {
    if (!data || !Array.isArray(data.ids) || data.ids.some((id) => typeof id !== "string")) throw new Error("Izbira manjka.");
    return { ids: (data.ids as string[]).slice(0, 500) };
  })
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    return potrdiPredlogDatoteke(data.ids, await sessionToken());
  });

export const zavrziPredlogDatotekeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  return zavrziPredlogDatoteke(await sessionToken());
});

// --- 24. 11. 2026: ucenje iz popravkov lastnika (Task Observer), spomin nalog agentov (claude-mem) in pregled projekta (claude-code-setup).
export const stanjePopravkovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const { preberiStanjePopravkov } = await import("./ucenje-popravkov.server.ts");
  return preberiStanjePopravkov(root);
});

export const nastaviPopravkeFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    const { nastaviUcenjePopravkov } = await import("./ucenje-popravkov.server.ts");
    return nastaviUcenjePopravkov(data.vklop, root);
  });

export const potrdiPopravekFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; predlog?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.id !== "string") throw new Error("Manjka oznaka kandidata.");
    const { shraniKandidata } = await import("./ucenje-popravkov.server.ts");
    return shraniKandidata(data.id, typeof data.predlog === "string" ? data.predlog : undefined, root);
  });

export const zavrziPopravekFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.id !== "string") throw new Error("Manjka oznaka kandidata.");
    const { zavrziKandidata } = await import("./ucenje-popravkov.server.ts");
    return zavrziKandidata(data.id, root);
  });

export const izbrisiPraviloPopravkaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.id !== "string") throw new Error("Manjka oznaka pravila.");
    const { izbrisiPraviloPopravka } = await import("./ucenje-popravkov.server.ts");
    return izbrisiPraviloPopravka(data.id, root);
  });

// --- 25. 11. 2026: ucenje postopkov (samostojen dodatek lina-ucenje-lh, prek vrat; brez dodatka naVoljo: false).
export const stanjeUcenjaLHFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeUcenjaLH } = await import("./ucenje-lh-vrata.server.ts");
  return stanjeUcenjaLH(await sessionToken());
});

export const nastaviUcenjeLHFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviUcenjeLH } = await import("./ucenje-lh-vrata.server.ts");
    return nastaviUcenjeLH(data?.vklop, await sessionToken());
  });

export const izbrisiEnotoLHFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { izbrisiEnotoLH } = await import("./ucenje-lh-vrata.server.ts");
    return izbrisiEnotoLH(data?.id, await sessionToken());
  });

export const izbrisiVseLHFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { izbrisiVseLH } = await import("./ucenje-lh-vrata.server.ts");
  return izbrisiVseLH(await sessionToken());
});

export const stanjeAgentPomociFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const [{ jeSpominNalogVklopljen }, { jePregledProjektaVklopljen }, { preberiNastavitveOrkestratorja }] = await Promise.all([
    import("./spomin-nalog.server.ts"),
    import("./pregled-projekta.server.ts"),
    import("./orkestrator.server.ts"),
  ]);
  const orkNast = await preberiNastavitveOrkestratorja(root);
  return {
    spominNalog: await jeSpominNalogVklopljen(root),
    pregledProjekta: await jePregledProjektaVklopljen(root),
    nacrtDiagram: await jeNacrtVklopljen(root),
    orkestrator: orkNast.vklopljen !== false,
    mozganiProgramiranja: orkNast.mozganiProgramiranja ?? "gemini",
    // naloga 53: pravila programiranja (privzeto vklopljena)
    najprejPreizkus: orkNast.najprejPreizkus !== false,
    primerVhodIzhod: orkNast.primerVhodIzhod !== false,
    hitriKoraki: orkNast.hitriKoraki !== false,
    // naloga 40: Lina sama zazene in ugasne Lina-Kernel (privzeto vklopljeno)
    kernel: await (await import("./lina-kernel.server.ts")).jeKernelVklopljen(root),
    // naloga 97d/6: Lina-Kernel na Windows ni preverjen (python3, PATH /usr/bin:/bin) - vmesnik ga oznaci
    kernelNepreverjeno: (await import("./platforma.server.ts")).jeWindows(),
    // naloga 41: meja sporocil med agenti brez lastnika
    najvecObratov: await (await import("./varovala-agentov.server.ts")).najvecObratovAgentov(root),
  };
});

export const nastaviMozganeProgramiranjaFn = createServerFn({ method: "POST" })
  .validator((data: { mozgani?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const m = String(data?.mozgani);
    // en seznam za gumb in orkestrator (svetovalec: locen seznam tu ni imel preizkusa)
    const { nastaviMozganeProgramiranja, DOVOLJENI_MOZGANI_PROGRAMIRANJA } = await import("./orkestrator.server.ts");
    if (!DOVOLJENI_MOZGANI_PROGRAMIRANJA.has(m)) {
      throw new Error("Neveljavni možgani.");
    }
    await nastaviMozganeProgramiranja(m as "gemini" | "vertex" | "openrouter" | "omniroute" | "nvidia" | "openai" | "grok" | "custom", root);
    return { ok: true as const, mozgani: m };
  });

export const odpriZunanjoKodoFn = createServerFn({ method: "POST" })
  .validator((data: { vir?: unknown; pot?: unknown; githubUrl?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const { odpriZipDatoteko, odpriGithubRepozitorij, ZunanjaKodaNapaka } = await import("./zunanja-koda.server.ts");
    try {
      if (data?.vir === "zip") {
        if (typeof data.pot !== "string" || !data.pot.trim()) throw new Error("Manjka pot do ZIP datoteke.");
        const info = await odpriZipDatoteko(data.pot, root);
        return { ok: true as const, info };
      }
      if (data?.vir === "github") {
        if (typeof data.githubUrl !== "string" || !data.githubUrl.trim()) throw new Error("Manjka GitHub povezava.");
        const info = await odpriGithubRepozitorij(data.githubUrl, { dir: root });
        return { ok: true as const, info };
      }
      throw new Error("Neznan vir (pričakovan zip ali github).");
    } catch (e) {
      if (e instanceof ZunanjaKodaNapaka) return { ok: false as const, razlog: e.message };
      throw e;
    }
  });

export const preglejRazlikeZunanjeKodeFn = createServerFn({ method: "POST" })
  .validator((data: { sejaId?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const { preglejRazlike, ZunanjaKodaNapaka } = await import("./zunanja-koda.server.ts");
    try {
      if (typeof data?.sejaId !== "string" || !data.sejaId.trim()) throw new Error("Manjka sejaId.");
      const razlike = await preglejRazlike(data.sejaId, root);
      return { ok: true as const, razlike };
    } catch (e) {
      if (e instanceof ZunanjaKodaNapaka) return { ok: false as const, razlog: e.message };
      throw e;
    }
  });

export const shraniNovZipFn = createServerFn({ method: "POST" })
  .validator((data: { sejaId?: unknown; potrjenaZgostitev?: unknown; ciljnaPot?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const { shraniNovZip, ZunanjaKodaNapaka } = await import("./zunanja-koda.server.ts");
    try {
      if (typeof data?.sejaId !== "string" || !data.sejaId.trim()) throw new Error("Manjka sejaId.");
      if (typeof data?.potrjenaZgostitev !== "string" || !data.potrjenaZgostitev.trim()) throw new Error("Manjka potrjenaZgostitev.");
      const r = await shraniNovZip(data.sejaId, data.potrjenaZgostitev, {
        ciljnaPot: typeof data?.ciljnaPot === "string" ? data.ciljnaPot : undefined,
        dir: root,
      });
      return { ok: true as const, rezultat: r };
    } catch (e) {
      if (e instanceof ZunanjaKodaNapaka) return { ok: false as const, razlog: e.message };
      throw e;
    }
  });

export const stanjeMrezeRacunalnikovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const [{ preberiSeznanjeneRacunalnike }, { obremenitevRacunalnika }] = await Promise.all([
    import("./racunalniki-mreza.server.ts"),
    import("./obremenitev.server.ts"),
  ]);
  const racunalniki = await preberiSeznanjeneRacunalnike(root);
  const lokalni = obremenitevRacunalnika();
  return { lokalni, racunalniki };
});

export const dodajSeznanjenRacunalnikFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; ime?: unknown; odtis?: unknown; naslov?: unknown; vrata?: unknown; releId?: unknown; dovoliPredajo?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    // NALOGA-112: napake vnosa kot razlog za besedilo v jeziku vmesnika (mrNapakaDodaj_<razlog>), ne sporocilo streznika
    if (typeof data?.ime !== "string" || !data.ime.trim()) return { ok: false as const, razlog: "ime" as const };
    if (typeof data?.odtis !== "string" || !data.odtis.trim()) return { ok: false as const, razlog: "odtis" as const };
    const { dodajAliPosodobiRacunalnik, normirajOdtis, normirajNaslov, razlogNaslova } = await import("./racunalniki-mreza.server.ts");
    const razlogN = typeof data.naslov === "string" && data.naslov.trim() ? razlogNaslova(data.naslov.trim()) : null;
    if (razlogN) return { ok: false as const, razlog: razlogN };
    if (typeof data.releId === "string" && data.releId.trim() && !/^[A-Za-z0-9_-]{4,128}$/.test(data.releId.trim())) return { ok: false as const, razlog: "rele" as const };
    // naloga 96 (R1-9a): veljaven SHA-256 odtis se normira (dvopicja, velike crke); drugacen vnos ostane kot prej - vmesnik celega
    // odtisa drugega racunalnika danes ne pokaze, zato ga ne zavrnemo; preverba stanja ga zavrne kot »odtis se ne ujema«
    const odtis = normirajOdtis(data.odtis) ?? data.odtis.trim();
    const id = typeof data.id === "string" && data.id.trim() ? data.id.trim() : "n-" + odtis.slice(0, 16).toLowerCase();
    const posodobljeni = await dodajAliPosodobiRacunalnik({
      id,
      ime: data.ime.trim().slice(0, 60),
      odtis,
      // IPv6 brez oklepajev (fd00::1) v obliko seznama [fd00::1]; veljavnost je preverjena zgoraj (razlogNaslova)
      naslov: typeof data.naslov === "string" && data.naslov.trim() ? normirajNaslov(data.naslov) ?? undefined : undefined,
      vrata: typeof data.vrata === "number" ? data.vrata : undefined,
      releId: typeof data.releId === "string" ? data.releId.trim() : undefined,
      dovoliPredajo: data.dovoliPredajo !== false,
    }, root);
    return { ok: true as const, racunalniki: posodobljeni };
  });

export const odstraniSeznanjenRacunalnikFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.id !== "string" || !data.id.trim()) throw new Error("ID računalnika je obvezen.");
    // NALOGA-102: odstranitev je obojestranska - najprej podpisana prosnja drugemu racunalniku, nato tu (vedno, tudi ce drugi ni dosegljiv)
    const { odstraniSeznanitevRacunalnika } = await import("./racunalniki-mreza.server.ts");
    const izid = await odstraniSeznanitevRacunalnika(data.id.trim(), { dir: root });
    return { ok: true as const, racunalniki: izid.racunalniki, obvescen: izid.obvescen };
  });

/**
 * NALOGA-102: streznik asistentke tega racunalnika (naslov, vrata, odtis), ce tece v domacem omrezju; sicer koda razloga za besedilo
 * v jeziku vmesnika (mrNapakaSeznanitve_<razlog>).
 */
async function streznikZaRacunalnike(root: string): Promise<{ naslov: string; vrata: number; odtis: string } | "streznik" | "zanka"> {
  const { stanjeAsistenta } = await import("./asistent-telefon.server.ts");
  const a = await stanjeAsistenta(await sessionToken(), root);
  if (!a.vklop || !a.tece || !a.odtis) return "streznik";
  if (/^127\./.test(a.naslov) || a.naslov === "::1" || a.naslov === "localhost") return "zanka";
  return a;
}

/** NALOGA-102: lastnik odpre enkratno kodo (10 min) za seznanitev drugega racunalnika z TEM racunalnikom. */
export const kodaZaRacunalnikFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const a = await streznikZaRacunalnike(root);
  if (typeof a === "string") return { ok: false as const, razlog: a };
  const { odpriKodoRacunalnika, NapakaSeznanitveRacunalnika } = await import("./racunalniki-mreza.server.ts");
  try {
    return { ok: true as const, ...odpriKodoRacunalnika(root, { naslov: a.naslov, vrata: a.vrata, odtis: a.odtis }) };
  } catch (e) {
    // NALOGA-112: naslov z zono -> razlog za besedilo (mrNapakaSeznanitve_zona), ne sporocilo streznika
    if (e instanceof NapakaSeznanitveRacunalnika) return { ok: false as const, razlog: e.razlog };
    throw e;
  }
});

/**
 * NALOGA-115: stanje pozarnega zidu Windows za streznik asistentke (Linin program = process.execPath procesa streznika, vrata asistentke).
 * Samo ko asistentka tece v domacem omrezju; drugace null (nic za odpreti). Na Linuxu »ni-windows« brez zagona cesarkoli.
 */
export const stanjePozarnegaZiduFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const a = await streznikZaRacunalnike(root);
  if (typeof a === "string") return { stanje: null };
  // slepi pregled 115 #8, krog 2 #1: samo Linin program iz paketa (Lina.exe), nikoli splosen node.exe/bun/electron v razvoju
  const { stanjePozarnegaZidu, jeLininProgram } = await import("./pozarni-zid.server.ts");
  if (!jeLininProgram(process.execPath)) return { stanje: null };
  return { stanje: await stanjePozarnegaZidu(process.execPath, a.vrata) };
});

/** NALOGA-115: lastnik z gumbom doda ozko pravilo (UAC). Program in vrata samo iz stanja streznika, nikoli iz zahteve. */
export const dovoliPozarniZidFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  // slepi pregled 115 #6: okno UAC se odpre na zaslonu tega racunalnika - gumb samo z istega racunalnika (vticnica, Host, Origin);
  // krog 2 #3: brskalnik pri POST vedno poslje Origin - brez njega (orodje brez brskalnika) gumb ne odpre UAC
  const izvor = lokalnaZahteva();
  if (!jeLokalnaZahteva(izvor) || izvor.origin == null) return { stanje: null, samoLokalno: true as const };
  const a = await streznikZaRacunalnike(root);
  if (typeof a === "string") return { stanje: null };
  const { dovoliVDomacemOmrezju, jeLininProgram } = await import("./pozarni-zid.server.ts");
  if (!jeLininProgram(process.execPath)) return { stanje: null };
  return { stanje: await dovoliVDomacemOmrezju(process.execPath, a.vrata) };
});

/**
 * NALOGA-112 (DHCP): lastnik vpise nov naslov seznanjenega racunalnika. Zapise se samo, ce na njem odgovori ISTI racunalnik (pripet odtis
 * in podpisano /stanje, ki ga sprejme) - brez nove seznanitve; sicer razlog za besedilo (mrNovNaslov_<razlog>), nic se ne spremeni.
 */
export const posodobiNaslovRacunalnikaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; naslov?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.id !== "string" || typeof data?.naslov !== "string" || !data.naslov.trim() || data.naslov.length > 255) {
      return { ok: false as const, razlog: "naslov" as const };
    }
    const { preveriNovNaslovRacunalnika, preberiSeznanjeneRacunalnike } = await import("./racunalniki-mreza.server.ts");
    const izid = await preveriNovNaslovRacunalnika(data.id.trim(), data.naslov, { dir: root, vir: "lastnik" });
    if (izid !== "posodobljeno" && izid !== "enak") return { ok: false as const, razlog: izid };
    return { ok: true as const, racunalniki: await preberiSeznanjeneRacunalnike(root) };
  });

/** NALOGA-102: lastnik prilepi kodo drugega racunalnika; seznanitev je obojestranska (oba racunalnika se zapiseta s kljucem). */
export const seznaniRacunalnikFn = createServerFn({ method: "POST" })
  .validator((data: { koda?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    const a = await streznikZaRacunalnike(root);
    if (typeof a === "string") return { ok: false as const, razlog: a };
    const [{ seznaniZRacunalnikom, NapakaSeznanitveRacunalnika }, { obremenitevRacunalnika }] = await Promise.all([
      import("./racunalniki-mreza.server.ts"),
      import("./obremenitev.server.ts"),
    ]);
    try {
      const racunalniki = await seznaniZRacunalnikom(data?.koda, { odtis: a.odtis, vrata: a.vrata, ime: obremenitevRacunalnika().ime }, { dir: root });
      return { ok: true as const, racunalniki };
    } catch (e) {
      if (e instanceof NapakaSeznanitveRacunalnika) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

export const preveriOddaljeneRacunalnikeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const { preberiSeznanjeneRacunalnike, preveriStanjeOddaljenegaRacunalnika, posodobiRacunalnike } = await import("./racunalniki-mreza.server.ts");
  // naloga 87 (R1-9b): omrezje brez zaklepa, zapis samo izida po id v zaporedni vrsti (hkratno dodan ali odstranjen racunalnik ostane)
  const izidi = new Map<string, NonNullable<Awaited<ReturnType<typeof preberiSeznanjeneRacunalnike>>[number]["zadnjaObremenitev"]>>();
  // NALOGA-112 (drugi krog #6): meritev starega naslova ne prepise vnosa, ki je medtem dobil nov naslov (preveriNovNaslovRacunalnika)
  const izmerjeno = new Map<string, string>();
  for (const r of await preberiSeznanjeneRacunalnike(root)) {
    izmerjeno.set(r.id, `${r.naslov}\n${r.vrata}`);
    izidi.set(r.id, { ...(await preveriStanjeOddaljenegaRacunalnika(r, 5000, { dir: root })), preverjenoOb: new Date().toISOString() });
  }
  const racunalniki = await posodobiRacunalnike((sez) => sez.map((r) => (izidi.has(r.id) && izmerjeno.get(r.id) === `${r.naslov}\n${r.vrata}` ? { ...r, zadnjaObremenitev: izidi.get(r.id) } : r)), root);
  return { ok: true as const, racunalniki };
});

export const sinhronizirajKljuceMrezeFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  const { uskladiKljuceZDrugimiRacunalniki } = await import("./racunalniki-mreza.server.ts");
  const izid = await uskladiKljuceZDrugimiRacunalniki(root);
  return { ok: true as const, ...izid };
});

export const nastaviSpominNalogFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    const { nastaviSpominNalog } = await import("./spomin-nalog.server.ts");
    return { vklopljen: await nastaviSpominNalog(data.vklop, root) };
  });

export const nastaviPregledProjektaFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    const { nastaviPregledProjekta } = await import("./pregled-projekta.server.ts");
    return { vklopljen: await nastaviPregledProjekta(data.vklop, root) };
  });

export const podrobnostiOpazanjaFn = createServerFn({ method: "POST" })
  .validator((data: { nalogaId?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const root = resolveDataDir();
    await requireOwner(await sessionToken(), root);
    if (typeof data?.nalogaId !== "string" && typeof data?.nalogaId !== "number") throw new Error("Manjka oznaka opazanja.");
    const { podrobnostiOpazanja } = await import("./spomin-nalog.server.ts");
    return podrobnostiOpazanja(root, data.nalogaId);
  });

// --- 24. 11. 2026: prilagodljivi kontekst (slovar strok). Samo lastnik; vse lokalno v stroke.json. Vsaka funkcija vrne pogled za Nastavitve.
async function lastnikStrok() {
  noStore();
  clearLegacyCookie();
  const root = resolveDataDir();
  await requireOwner(await sessionToken(), root);
  return { root, m: await import("./stroke.server.ts") };
}

export const stanjeStrokFn = createServerFn({ method: "GET" }).handler(async () => {
  const { root, m } = await lastnikStrok();
  return m.pogledStrok(root);
});

export const nastaviStrokeFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, m } = await lastnikStrok();
    if (typeof data?.vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
    await m.nastaviPrilagodljiviKontekst(data.vklop, root);
    return m.pogledStrok(root);
  });

export const izberiStrokoFn = createServerFn({ method: "POST" })
  .validator((data: { kljuc?: unknown; izbrana?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, m } = await lastnikStrok();
    if (typeof data?.kljuc !== "string" || typeof data.izbrana !== "boolean") throw new Error("Neveljavna stroka.");
    await m.izberiStroko(data.kljuc, data.izbrana, root);
    return m.pogledStrok(root);
  });

export const potrdiIzrazStrokeFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, m } = await lastnikStrok();
    if (typeof data?.id !== "string") throw new Error("Manjka oznaka izraza.");
    await m.potrdiIzraz(data.id, root);
    return m.pogledStrok(root);
  });

export const izbrisiIzrazStrokeFn = createServerFn({ method: "POST" })
  .validator((data: { izraz?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, m } = await lastnikStrok();
    if (typeof data?.izraz !== "string") throw new Error("Manjka izraz.");
    await m.izbrisiIzraz(data.izraz, root);
    return m.pogledStrok(root);
  });

export const dodajIzrazStrokeFn = createServerFn({ method: "POST" })
  .validator((data: { izraz?: unknown; razlaga?: unknown; slisano?: unknown }) => data)
  .handler(async ({ data }) => {
    const { root, m } = await lastnikStrok();
    if (typeof data?.izraz !== "string") throw new Error("Manjka izraz.");
    const r = await m.dodajIzraz(data.izraz, typeof data.razlaga === "string" ? data.razlaga : "", root, new Date(), typeof data.slisano === "string" ? data.slisano : "");
    return { ok: r.ok, pogled: await m.pogledStrok(root) };
  });

export const pozabiStrokeFn = createServerFn({ method: "POST" }).handler(async () => {
  const { root, m } = await lastnikStrok();
  await m.pozabiVseStroke(root);
  return m.pogledStrok(root);
});

// ---------------------------------------------------------------- Narocila podjetja (Nastavitve, 24. 11. 2026)

export const stanjeNarocilFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeNarocil } = await import("./narocila.server.ts");
  return stanjeNarocil(await sessionToken());
});

/** Uvoz iz mape: seja lastnika; brez potrditve samo ze dovoljena ista mapa (skupni modul dovoljenj, vrsta narocila-uvoz). */
export const uvoziNarocilaFn = createServerFn({ method: "POST" })
  .validator((data: { mapa?: unknown; potrjeno?: unknown; podobne?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { uvoziNarocilaLastnik } = await import("./narocila.server.ts");
    return uvoziNarocilaLastnik(await sessionToken(), { mapa: data?.mapa, potrjeno: data?.potrjeno, podobne: data?.podobne });
  });

// ---------------------------------------------------------------- Kontrola tiska (vid, 24. 11. 2026)

export const stanjeKontroleTiskaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeKontrole, zadnjeKontrole } = await import("./kontrola-tiska.server.ts");
  const token = await sessionToken();
  return { ...(await stanjeKontrole(token)), dnevnik: await zadnjeKontrole(token, 20) };
});

export const shraniNastavitveKontroleFn = createServerFn({ method: "POST" })
  .validator((data: { nastavitve?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniNastavitveKontrole } = await import("./kontrola-tiska.server.ts");
    return shraniNastavitveKontrole(await sessionToken(), data?.nastavitve);
  });

/** Namestitev knjiznic vida: samo z izrecnim soglasjem (gumb po prikazanem opisu); streznik preveri soglasje === true. */
export const namestiKnjizniceVidaFn = createServerFn({ method: "POST" })
  .validator((data: { soglasje?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { namestiKnjizniceVida } = await import("./kontrola-tiska.server.ts");
    return namestiKnjizniceVida(await sessionToken(), data?.soglasje);
  });

export const izmeriTiskFn = createServerFn({ method: "POST" })
  .validator((data: { fotografija?: unknown; referenca?: unknown; vrstaReference?: unknown; nalog?: unknown; imeReference?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { izmeriTisk } = await import("./kontrola-tiska.server.ts");
    return izmeriTisk(await sessionToken(), {
      fotografija: data?.fotografija,
      referenca: data?.referenca,
      vrstaReference: data?.vrstaReference,
      nalog: data?.nalog,
      imeReference: data?.imeReference,
    });
  });

export const oznacenaSlikaKontroleFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { oznacenaSlika } = await import("./kontrola-tiska.server.ts");
    return { png: await oznacenaSlika(await sessionToken(), data?.id) };
  });

export const oznakePdfFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { oznakePdf } = await import("./kontrola-tiska.server.ts");
  return oznakePdf(await sessionToken());
});

export const opisiNapakeTiskaFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { opisiNapake } = await import("./kontrola-tiska.server.ts");
    return opisiNapake(await sessionToken(), data?.id);
  });

export const prejeteSlikeKontroleFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { prejeteSlike } = await import("./kontrola-tiska.server.ts");
  return { slike: await prejeteSlike(await sessionToken()) };
});

export const pocistiPrejeteKontroleFn = createServerFn({ method: "POST" })
  .validator((data: { potrditev?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { pocistiPrejete } = await import("./kontrola-tiska.server.ts");
    return pocistiPrejete(await sessionToken(), data?.potrditev);
  });

export const prejetaSlikaKontroleFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { prejetaSlika } = await import("./kontrola-tiska.server.ts");
    return { slika: await prejetaSlika(await sessionToken(), data?.id) };
  });

/** Uporaba lokalnega n8n (24. 11. 2026): seznam tokov, predlogi ustvarjanja/zagona in potrditev lastnika. */
export const stanjeN8nFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeN8n } = await import("./n8n.server.ts");
  return stanjeN8n(await sessionToken());
});

export const ukazN8nFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { ukazN8n } = await import("./n8n.server.ts");
    const { N8nNapaka } = await import("./n8n.ts");
    try {
      return { ok: true as const, stanje: await ukazN8n(await sessionToken(), data?.ukaz) };
    } catch (e) {
      if (e instanceof N8nNapaka) return { ok: false as const, razlog: e.razlog };
      throw e;
    }
  });

// --- NALOGA-42: samodejna izbira mozganov po zahtevnosti (privzeto vklopljeno), prvi model stopnje, poraba po kljucu.
export const izbiraMozganovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeIzbire } = await import("./izbira-mozganov.server.ts");
  return stanjeIzbire(await sessionToken());
});

export const nastaviIzbiroMozganovFn = createServerFn({ method: "POST" })
  .validator((data: { samodejno?: unknown; sodelovanje?: unknown; zasebnoLokalno?: unknown; klicTajniceVOblak?: unknown; sprejemTwilioObZasebnem?: unknown; vprasajZasebno?: unknown; stopnja?: unknown; prvi?: unknown; veriga?: unknown; prednastavitev?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviIzbiroMozganov } = await import("./izbira-mozganov.server.ts");
    // cel vhod gre naprej; seznam dovoljenih polj je samo v nastaviIzbiroMozganov
    return nastaviIzbiroMozganov(data ?? {}, await sessionToken());
  });

// --- Naloga 68: stikalo »Lina sme upravljati racunalnik« (privzeto vklopljeno, lastnikova ideja), samo lastnik.
export const upravljanjeStikaloFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeUpravljanjaLastnik } = await import("./upravljanje-zaslona.server.ts");
  return stanjeUpravljanjaLastnik(await sessionToken());
});

export const nastaviUpravljanjeStikaloFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown; nacin?: unknown; takojsnji?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
    return nastaviUpravljanjeLastnik(data?.vklop, await sessionToken(), undefined, data?.nacin, data?.takojsnji);
  });

/** Lina MCP (F6): stanje, vklop, izklop ali nov zeton streznika za Claude Code, Codex in Cursor; privzeto izklopljen, samo lastnik. */
export const linaMcpFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeLinaMcpLastnik } = await import("./lina-mcp-izvedba.server.ts");
  return stanjeLinaMcpLastnik(await sessionToken());
});

export const nastaviLinaMcpFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown; novZeton?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviLinaMcpLastnik } = await import("./lina-mcp-izvedba.server.ts");
    return nastaviLinaMcpLastnik(data?.vklop, await sessionToken(), undefined, {}, data?.novZeton);
  });

// --- F1 (16. 12. 2026): Linin lastni zaslon (kartica »Lina dela nalogo«), samo lastnik.
export const linZaslonStanjeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
  return stanjeZaslonaLastnik(await sessionToken());
});

export const linZaslonPosnetekFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { posnetekZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
  return posnetekZaslonaLastnik(await sessionToken());
});

export const linZaslonUkazFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { ukazZaslonaLastnik } = await import("./navidezni-zaslon.server.ts");
    return ukazZaslonaLastnik(data?.ukaz, await sessionToken());
  });

// --- 0.2.51 (Skydive 1, 2, 4, 7, 10): zanka korakov na Lininem zaslonu - stanje, cilj (samo koncan stavek), Ustavi in odgovori; samo lastnik.
export const zankaZaslonaStanjeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeZankeLastnik } = await import("./zanka-zaslona.server.ts");
  return stanjeZankeLastnik(await sessionToken());
});

export const zankaZaslonaUkazFn = createServerFn({ method: "POST" })
  .validator((data: { ukaz?: unknown; besedilo?: unknown; koncan?: unknown; zeton?: unknown; x?: unknown; y?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { ukazZankeLastnik } = await import("./zanka-zaslona.server.ts");
    return ukazZankeLastnik(data ?? {}, await sessionToken());
  });

// --- 0.2.51 (Skydive 8, 9): hitrost kazalca in programi za posto in koledar (ob upravljanje-zaslona.json), samo lastnik.
export const nastaviZankoFn = createServerFn({ method: "POST" })
  .validator((data: { hitrost?: unknown; programi?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviZankoLastnik } = await import("./upravljanje-zaslona.server.ts");
    return nastaviZankoLastnik(data ?? {}, await sessionToken());
  });

// ---- Svetovalec lokalnega modela (claude, agy, grok, chatgpt), samo lastnik --------------------------------------------------------

export const svetovalecFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { svetovalecLastnik } = await import("./svetovalec.server.ts");
  return svetovalecLastnik(await sessionToken());
});

export const izberiSvetovalceFn = createServerFn({ method: "POST" })
  .validator((data: { agenti?: unknown; tajnica?: unknown; vloge?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { svetovalecLastnik } = await import("./svetovalec.server.ts");
    return svetovalecLastnik(await sessionToken(), { agenti: data?.agenti, tajnica: data?.tajnica, vloge: data?.vloge });
  });

export const preizkusiSvetovalcaFn = createServerFn({ method: "POST" })
  .validator((data: { agent?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { preizkusiSvetovalcaLastnik } = await import("./svetovalec.server.ts");
    return preizkusiSvetovalcaLastnik(data?.agent, await sessionToken());
  });

// ---- NALOGA-77: lokalni mozgani in »Samo moje naprave« ----------------------------------------------------------------------

export const stanjeLokalnihFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const token = await sessionToken();
  const { stanjeLokalnih } = await import("./lokalni-mozgani.server.ts");
  const { mojaNaprava, samoMojeNaprave } = await import("./moje-naprave.server.ts");
  const stanje = await stanjeLokalnih(token);
  return { ...stanje, samoMoje: await samoMojeNaprave(), naprava: await mojaNaprava() };
});

export const namestiLokalneFn = createServerFn({ method: "POST" })
  .validator((data: { soglasje?: unknown }) => ({ soglasje: data?.soglasje === true }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { namestiLokalne } = await import("./lokalni-mozgani.server.ts");
    return namestiLokalne({ soglasje: data.soglasje }, await sessionToken());
  });

export const odstraniLokalneFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { odstraniLokalne } = await import("./lokalni-mozgani.server.ts");
  return odstraniLokalne(await sessionToken());
});

export const nastaviPonudboLokalnihFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => ({ vklop: data?.vklop !== false }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviPonudbo } = await import("./lokalni-mozgani.server.ts");
    return nastaviPonudbo(data.vklop, await sessionToken());
  });

export const nastaviSamoMojeNapraveFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => ({ vklop: data?.vklop === true }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviSamoMojeNaprave } = await import("./moje-naprave.server.ts");
    return nastaviSamoMojeNaprave(data.vklop, await sessionToken());
  });

export const uporabiLokalneZaKliceFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { uporabiLokalneZaKlice } = await import("./keys.server.ts");
  return uporabiLokalneZaKlice(await sessionToken());
});

/** Strezik v domacem omrezju: shrani naslov in ga potrdi kot lastnikovo napravo (izrecen klik, vezano na naslov). */
export const pozabiNapravoFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const token = await sessionToken();
  const { pozabiPotrjenoNapravo } = await import("./moje-naprave.server.ts");
  await pozabiPotrjenoNapravo(token);
  const { readBrain } = await import("./keys.server.ts");
  return readBrain(token);
});

export const potrdiNapravoVOmrezjuFn = createServerFn({ method: "POST" })
  .validator((data: { naslov?: unknown; model?: unknown }) => ({
    naslov: typeof data?.naslov === "string" ? data.naslov : "",
    model: typeof data?.model === "string" ? data.model : "",
  }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const token = await sessionToken();
    const { normirajNaslov } = await import("./lastni-streznik.ts");
    const n = normirajNaslov(data.naslov);
    if (!n.ok) throw new Error(n.razlog);
    if (!n.lokalen) throw new Error("Potrdite lahko samo napravo na tem računalniku ali v domačem omrežju (zasebni naslov).");
    const { shraniLastniStreznik } = await import("./keys.server.ts");
    const { potrdiMojoNapravo, preveriMojoNapravo } = await import("./moje-naprave.server.ts");
    await requireOwner(token, resolveDataDir());
    await preveriMojoNapravo(n.naslov, "potrdil");
    const brain = await shraniLastniStreznik({ naslov: n.naslov, model: data.model || undefined, uporabiZaPogovor: true }, token);
    await potrdiMojoNapravo(n.naslov, token);
    return { brain, naslov: n.naslov };
  });

/** Lasten strežnik s ključem: shrani samo naslov, model in ključ; naprave NE potrdi (klici ga ne dobijo) in izbire za pogovor ne spremeni. */
export const shraniStreznikSKljucemFn = createServerFn({ method: "POST" })
  .validator((data: { naslov?: unknown; model?: unknown; key?: unknown; zamenjaj?: unknown }) => ({
    naslov: typeof data?.naslov === "string" ? data.naslov : "",
    model: typeof data?.model === "string" ? data.model : "",
    key: typeof data?.key === "string" ? data.key : "",
    zamenjaj: data?.zamenjaj === true,
  }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { shraniStreznikSKljucem } = await import("./keys.server.ts");
    return shraniStreznikSKljucem(data, await sessionToken());
  });

// ---- NALOGA-86: slepa primerjava mozganov in razvrscanje poste (zamisli iz Odysseus, koda napisana na novo) ----------------

export const stanjePrimerjaveFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjePrimerjave } = await import("./primerjava-mozganov.server.ts");
  return stanjePrimerjave(await sessionToken());
});

/** Stikalo razvrscanja poste (samo lastnik; lastno branje, brez desifriranja kljucev mozganov). */
export const stanjeRazvrscanjaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  const { jeRazvrscanjeVklopljeno } = await import("./posta-pogovor.server.ts");
  return { vklop: await jeRazvrscanjeVklopljeno() };
});

export const nastaviPrimerjavoFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => ({ vklop: data?.vklop !== false }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviPrimerjavo } = await import("./primerjava-mozganov.server.ts");
    return nastaviPrimerjavo(data.vklop, await sessionToken());
  });

export const zacniPrimerjavoFn = createServerFn({ method: "POST" })
  .validator((data: { vprasanje?: unknown; a?: unknown; b?: unknown }) => ({
    vprasanje: typeof data?.vprasanje === "string" ? data.vprasanje : "",
    a: typeof data?.a === "string" ? data.a : "",
    b: typeof data?.b === "string" ? data.b : "",
  }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { zacniPrimerjavo } = await import("./primerjava-mozganov.server.ts");
    return zacniPrimerjavo(data, await sessionToken());
  });

export const glasujPrimerjavoFn = createServerFn({ method: "POST" })
  .validator((data: { id?: unknown; glas?: unknown }) => ({
    id: typeof data?.id === "string" ? data.id : "",
    glas: data?.glas === "1" || data?.glas === "2" || data?.glas === "enako" ? data.glas : "",
  }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { glasujPrimerjavo } = await import("./primerjava-mozganov.server.ts");
    return glasujPrimerjavo(data, await sessionToken());
  });

export const nastaviRazvrscanjePosteFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => ({ vklop: data?.vklop !== false }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviRazvrscanje } = await import("./posta-pogovor.server.ts");
    return nastaviRazvrscanje(data.vklop, await sessionToken());
  });

/** NALOGA-90: kartica »Kaj potrebuje tebe« na Domovu (samo stevila, samo lastnik, brez omrezja). */
export const kajPotrebujeTebeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { kajPotrebujeTebe } = await import("./kaj-potrebuje-tebe.server.ts");
  // samo branje cakajocih (stanjeAvtonomije zacne z requireOwner); uvoz avtonomije je dovoljen samo tu (avtonomija.test.ts)
  return kajPotrebujeTebe(await sessionToken(), undefined, new Date(), {
    avtonomija: async (root, token, zdaj) => ({ stevilo: (await stanjeAvtonomije(token, root, zdaj)).cakajoca.length, najstarejse: null }),
  });
});

export const stanjeKajPotrebujeFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  const { jeKajPotrebujeVklopljeno, jeOkoljeVklopljeno } = await import("./kaj-potrebuje-tebe.server.ts");
  return { vklop: await jeKajPotrebujeVklopljeno(), okolje: await jeOkoljeVklopljeno() };
});

/** F6 doctor: stikalo vrstice »Za upravljanje racunalnika manjka« (privzeto vklopljeno). */
export const nastaviOkoljeKajPotrebujeFn = createServerFn({ method: "POST" })
  .validator((data: { okolje?: unknown }) => ({ okolje: data?.okolje !== false }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviOkoljeKajPotrebuje } = await import("./kaj-potrebuje-tebe.server.ts");
    return nastaviOkoljeKajPotrebuje(data.okolje, await sessionToken());
  });

export const nastaviKajPotrebujeFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown }) => ({ vklop: data?.vklop !== false }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviKajPotrebuje } = await import("./kaj-potrebuje-tebe.server.ts");
    return nastaviKajPotrebuje(data.vklop, await sessionToken());
  });

/** 0.2.44 S1: lastnik sporoci, da Googla ne uporablja (brez prijave); branje in nastavitev. */
export const googleNeUporabljamFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  await requireOwner(await sessionToken(), resolveDataDir());
  const { googleNeUporabljam } = await import("./google-ne-uporabljam.server.ts");
  return { ne: await googleNeUporabljam() };
});

export const nastaviGoogleNeUporabljamFn = createServerFn({ method: "POST" })
  .validator((data: { ne?: unknown }) => ({ ne: data?.ne === true }))
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviGoogleNeUporabljam } = await import("./google-ne-uporabljam.server.ts");
    return nastaviGoogleNeUporabljam(data.ne, await sessionToken());
  });

/** Lastnik 1. 1. 2027: prijava Google s telefona samo za Linin glas (mozgani za klice so lahko drugi). Samo lastnik. */
export const glasSTelefonaFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjeGlasaSTelefona } = await import("./glas-s-telefona.server.ts");
  return stanjeGlasaSTelefona(await sessionToken());
});

export const nastaviGlasSTelefonaFn = createServerFn({ method: "POST" })
  .validator((data: { da?: unknown }) => data)
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nastaviGlasSTelefona } = await import("./glas-s-telefona.server.ts");
    return nastaviGlasSTelefona(data.da, await sessionToken());
  });

/** NALOGA-90: pregled »Stanje povezav« (deluje / nastavljeno / ni nastavljeno / napaka; brez kljucev, brez omrezja). */
export const stanjePovezavFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { stanjePovezav } = await import("./kaj-potrebuje-tebe.server.ts");
  return stanjePovezav(await sessionToken());
});
export const svetovalecMozganiFn = createServerFn({ method: "POST" })
  .validator((data: { vklop?: unknown } | undefined) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { svetovalecMozganiLastnik } = await import("./svetovalec-mozgani.server.ts");
    return svetovalecMozganiLastnik(await sessionToken(), { vklop: data?.vklop });
  });

// F3: vec pogovorov (nov pogovor, seznam, iskanje, branje, izbris arhiviranega)
export const novPogovorFn = createServerFn({ method: "POST" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { novPogovor } = await import("./pogovori-arhiv.server.ts");
  return novPogovor(await sessionToken());
});
export const seznamPogovorovFn = createServerFn({ method: "GET" }).handler(async () => {
  noStore();
  clearLegacyCookie();
  const { seznamPogovorov } = await import("./pogovori-arhiv.server.ts");
  return seznamPogovorov(await sessionToken());
});
export const isciPogovoreFn = createServerFn({ method: "POST" })
  .validator((data: { iskano?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { isciPogovore } = await import("./pogovori-arhiv.server.ts");
    return isciPogovore(await sessionToken(), data?.iskano);
  });
export const preberiArhiviranPogovorFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { preberiArhiviranPogovor } = await import("./pogovori-arhiv.server.ts");
    return preberiArhiviranPogovor(await sessionToken(), data?.id);
  });
export const izbrisiArhiviranPogovorFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { izbrisiArhiviranPogovor } = await import("./pogovori-arhiv.server.ts");
    return izbrisiArhiviranPogovor(await sessionToken(), data?.id);
  });
export const nadaljujArhiviranPogovorFn = createServerFn({ method: "POST" })
  .validator((data: { id?: string }) => data ?? {})
  .handler(async ({ data }) => {
    noStore();
    clearLegacyCookie();
    const { nadaljujArhiviranPogovor } = await import("./pogovori-arhiv.server.ts");
    return nadaljujArhiviranPogovor(await sessionToken(), data?.id);
  });
