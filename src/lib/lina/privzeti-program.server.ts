/**
 * Privzeti program za lastnikov dokument na Lininem zaslonu (0.2.64, korak zanke »odpri branje|spreminjanje | <pot>«). Zaprt seznam vrst: skripte,
 * programi, vnosi .desktop, arhivi in spletne strani niso na njem. Program je samo iz sistemskih vnosov (drugih v peskovniku ni); privzetega
 * doloci mimeapps.list (lastnikov, nato sistemski), sicer prvi v mimeinfo.cache.
 */
import { constants } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { cisto } from "./odpri-program.server.ts";
import { prepovedanoOkno } from "./upravljanje-zaslona.server.ts";

/** vnos: celo besedilo .desktop; ce se med vprasanjem in zagonom spremeni, potrditev ne velja vec. */
export type PrivzetiProgram = { id: string; ime: string; vnos: string };
/** Preizkus: mape sistemskih vnosov, mape s seznami mimeapps.list po veljavi in imena namizja (x-cinnamon). */
export type OdvisnostiPrivzetega = { vnosi?: readonly string[]; seznami?: readonly string[]; namizja?: readonly string[] };

export const BESEDILA_ODPIRANJA = {
  sl: {
    vrsta: "te vrste datoteke Lina ne odpira (odpre besedilo, dokument, preglednico, predstavitev, PDF ali sliko; skript, programov in vnosov .desktop nikoli)",
    izvrsljiva: "po vsebini je to program ali skripta, ne dokument",
    niPrograma: "za to vrsto datoteke ni nameščenega programa",
    neSme: (ime: string) => `privzeti program za to vrsto datoteke je »${ime}«, ki ga Lina na svojem zaslonu ne odpre (terminal, zaseben program ali program, ki datoteke ne sprejme)`,
    mapa: "to je mapa; odprtemu programu jo da korak »datoteka«",
    spremenjen: "privzeti program za to vrsto datoteke se je po vprašanju spremenil",
    napaka: "datoteke ali seznama programov ni mogoče prebrati",
    zaslon: "Linin zaslon ni vklopljen.",
    zaganjalnik: "Manjka program gtk-launch. Namestite ga sami: sudo apt install libgtk-3-bin (Lina ne namešča paketov).",
  },
  en: {
    vrsta: "Lina does not open this type of file (she opens text, documents, spreadsheets, presentations, PDF and pictures; never scripts, programs or .desktop entries)",
    izvrsljiva: "by its content this is a program or a script, not a document",
    niPrograma: "there is no installed program for this type of file",
    neSme: (ime: string) => `the default program for this type of file is "${ime}", which Lina does not open on her screen (a terminal, a private program or a program that does not take files)`,
    mapa: "this is a folder; the step \"datoteka\" gives it to an open program",
    spremenjen: "the default program for this type of file changed after the question",
    napaka: "the file or the list of programs cannot be read",
    zaslon: "Lina's screen is not on.",
    zaganjalnik: "The program gtk-launch is missing. Install it yourself: sudo apt install libgtk-3-bin (Lina does not install packages).",
  },
} as const;

const ODF = "application/vnd.oasis.opendocument.", OOXML = "application/vnd.openxmlformats-officedocument.", MS = "application/vnd.ms-";
const VRSTE = new Map(Object.entries({
  txt: "text/plain", md: "text/markdown", csv: "text/csv", rtf: "application/rtf", pdf: "application/pdf",
  odt: `${ODF}text`, ods: `${ODF}spreadsheet`, odp: `${ODF}presentation`,
  docx: `${OOXML}wordprocessingml.document`, xlsx: `${OOXML}spreadsheetml.sheet`, pptx: `${OOXML}presentationml.presentation`,
  doc: "application/msword", xls: `${MS}excel`, ppt: `${MS}powerpoint`,
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
}));

/** Ime datoteke vrste, ki jo Lina odpira (»dopis.odt«). */
export const jeImeDokumenta = (ime: string): boolean => VRSTE.has(path.extname(ime).slice(1).toLowerCase());

/** Po vsebini; bit x ne pove nicesar (disk FAT ali NTFS ga da vsem datotekam). */
async function jeIzvrsljiva(pot: string): Promise<boolean> {
  const h = await odpriBrezPovezave(pot, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const b = Buffer.alloc(64), { bytesRead } = await h.read(b, 0, 64, 0), z = b.toString("latin1", 0, bytesRead);
    return z.startsWith("#!") || z.startsWith("\x7fELF") || (z.startsWith("MZ") && z.includes("\0"));
  } finally {
    await h.close();
  }
}

/** Vnosi za vrsto v odseku datoteke mimeapps.list ali mimeinfo.cache, po vrsti. */
function izOdseka(besedilo: string, odsek: string, vrsta: string): string[] {
  const vrstice = (besedilo.split(/^\[/m).find((d) => d.startsWith(`${odsek}]`)) ?? "").split("\n");
  const v = vrstice.find((x) => x.slice(0, x.indexOf("=")).trim() === vrsta);
  return v ? v.slice(v.indexOf("=") + 1).split(";").map((x) => x.trim()) : [];
}

export async function privzetiProgram(pot: string, jezik: "sl" | "en" = "sl", odv: OdvisnostiPrivzetega = {}): Promise<PrivzetiProgram | { razlog: string }> {
  const b = BESEDILA_ODPIRANJA[jezik];
  const vrsta = VRSTE.get(path.extname(pot).slice(1).toLowerCase());
  if (!vrsta) return { razlog: b.vrsta };
  if (await jeIzvrsljiva(pot)) return { razlog: b.izvrsljiva };
  const vnosi = odv.vnosi ?? ["/usr/local/share/applications", "/usr/share/applications"];
  const seznami = odv.seznami ?? [process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "/etc/xdg", path.join(homedir(), ".local/share/applications"), ...vnosi];
  const namizja = odv.namizja ?? (process.env.XDG_CURRENT_DESKTOP ?? "").toLowerCase().split(":").filter((x) => /^[\w-]+$/.test(x));
  const beri = (p: string) => readFile(p, "utf8").catch(() => "");
  const izbrani = await Promise.all(seznami.flatMap((m) => [...namizja.map((n) => `${n}-mimeapps.list`), "mimeapps.list"].map((i) => beri(path.join(m, i)))));
  const zadnji = await Promise.all(vnosi.map((m) => beri(path.join(m, "mimeinfo.cache"))));
  // besedilne vrste brez svojega programa odpre program za besedilo (kot v namizju)
  for (const v of vrsta.startsWith("text/") ? [vrsta, "text/plain"] : [vrsta]) {
    const idji = [...["Default Applications", "Added Associations"].flatMap((o) => izbrani.flatMap((s) => izOdseka(s, o, v))), ...zadnji.flatMap((s) => izOdseka(s, "MIME Cache", v))];
    for (const id of idji) {
      if (!/^\w[\w.-]*\.desktop$/.test(id)) continue;
      let vnos = "";
      for (const m of vnosi) vnos ||= await beri(path.join(m, id));
      const odsek = vnos.split(/^\[/m).find((d) => d.startsWith("Desktop Entry]")) ?? "";
      const polje = (k: string) => odsek.split("\n").find((x) => x.startsWith(`${k}=`))?.slice(k.length + 1).trim() ?? "";
      if (!odsek || polje("Hidden") === "true") continue; // ni namescen
      const ime = cisto(polje(`Name[${jezik}]`) || polje("Name"), 60), golId = id.slice(0, -".desktop".length);
      // prvi namesceni JE privzeti: ce ga Lina ne sme odpreti, drugega ne izbere sama
      if (!ime || polje("Type") !== "Application" || polje("Terminal") === "true" || /\bTerminalEmulator\b/.test(polje("Categories")) || !/%[fFuU]/.test(polje("Exec")) || prepovedanoOkno(golId, polje("Name"))) return { razlog: b.neSme(ime || golId) };
      return { id: golId, ime, vnos };
    }
  }
  return { razlog: b.niPrograma };
}
