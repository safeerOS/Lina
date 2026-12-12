import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

/**
 * Govor na tem računalniku (lastnik 11. 12. 2026): Whisper (prepoznava) in Piper (glas) v ločenem programu iz lastne mape, zunaj
 * paketa Line (Piper je GPL). Zvok gre samo po cevi, na disk se ne zapiše.
 */
export const MAPA_GLASU = () => process.env.LINA_GLAS?.trim() || path.join(homedir(), ".local/share/lina/glas");
const python = () => path.join(MAPA_GLASU(), "venv/bin/python");
const glas = () => path.join(MAPA_GLASU(), "sl_SI-artur-medium.onnx");

export const lokalniGlasNaVoljo = () => existsSync(python()) && existsSync(glas());

const SKRIPTA = `
import sys, json, base64
import numpy as np, whisper
from piper_tts import PiperVoice
stt = whisper.load_model("small")
tts = PiperVoice.load(sys.argv[1])
print(json.dumps({"id": 0}), flush=True)
for vrstica in sys.stdin:
    z = json.loads(vrstica)
    try:
        if "pcm" in z:
            a = np.frombuffer(base64.b64decode(z["pcm"]), np.int16).astype(np.float32) / 32768
            o = {"besedilo": stt.transcribe(a, language="sl", fp16=False, condition_on_previous_text=False)["text"].strip()}
        else:
            kosi = list(tts.synthesize(z["besedilo"]))
            a = np.concatenate([k.audio_float_array for k in kosi])
            n = int(len(a) * 16000 / kosi[0].sample_rate)
            a = np.interp(np.linspace(0, len(a), n, endpoint=False), np.arange(len(a)), a)
            o = {"pcm": base64.b64encode((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes()).decode()}
    except Exception as e:
        o = {"napaka": type(e).__name__}
    print(json.dumps({"id": z["id"], **o}), flush=True)
`;

type Odgovor = { id: number; besedilo?: string; pcm?: string; napaka?: string };
let delavec: ChildProcessWithoutNullStreams | null = null;
let stevec = 0;
const cakajoci = new Map<number, (o: Odgovor) => void>();

/** Podproces Python ne dobi kljucev API in zetonov Line (neodvisni pregled 12. 12., 2.5): samo nujno okolje za venv in knjiznice. */
const OKOLJE_GLASU = /^(PATH|HOME|USER|LOGNAME|LANG|LANGUAGE|LC_[A-Z_]+|TMPDIR|TZ|LINA_GLAS|VIRTUAL_ENV|PYTHON[A-Z_]*|LD_LIBRARY_PATH|CUDA[A-Z_]*|HF_[A-Z_]+|XDG_[A-Z_]+|OMP_[A-Z_]+|MKL_[A-Z_]+|NUMBA_[A-Z_]+|TORCH[A-Z_]*|SYSTEMROOT|TEMP|TMP)$/;

function zazeniDelavca(): ChildProcessWithoutNullStreams {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => OKOLJE_GLASU.test(k)));
  const d = spawn(python(), ["-u", "-c", SKRIPTA, glas()], { cwd: MAPA_GLASU(), env, stdio: ["pipe", "pipe", "pipe"] });
  d.stderr.resume();
  createInterface({ input: d.stdout }).on("line", (v) => {
    try {
      const o = JSON.parse(v) as Odgovor;
      cakajoci.get(o.id)?.(o);
    } catch {
      /* vrstica knjižnice, ne odgovor */
    }
  });
  const konec = () => {
    if (delavec === d) delavec = null;
    for (const f of cakajoci.values()) f({ id: -1, napaka: "delavec" });
  };
  d.on("error", konec);
  d.on("exit", konec);
  d.stdin.on("error", konec);
  return d;
}

function vprasaj(z: Record<string, string>): Promise<Odgovor> {
  const d = (delavec ??= zazeniDelavca());
  const id = ++stevec;
  return new Promise<Odgovor>((resi, zavrni) => {
    const casovnik = setTimeout(() => {
      d.kill("SIGKILL");
      if (delavec === d) delavec = null;
      cakajoci.get(id)?.({ id, napaka: "rok" });
    }, 60_000);
    casovnik.unref?.();
    cakajoci.set(id, (o) => {
      cakajoci.delete(id);
      clearTimeout(casovnik);
      if (o.napaka) zavrni(new Error(`govor: ${o.napaka}`));
      else resi(o);
    });
    d.stdin.write(`${JSON.stringify({ id, ...z })}\n`);
  });
}

export const prepisiLokalno = async (pcm16k: Buffer): Promise<string> => (await vprasaj({ pcm: pcm16k.toString("base64") })).besedilo ?? "";
export const govoriLokalno = async (besedilo: string): Promise<Buffer> => !/[\p{L}\p{N}]/u.test(besedilo) ? Buffer.alloc(0) : Buffer.from((await vprasaj({ besedilo })).pcm ?? "", "base64");
