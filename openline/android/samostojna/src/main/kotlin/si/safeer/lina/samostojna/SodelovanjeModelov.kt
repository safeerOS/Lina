package si.safeer.lina.samostojna

/**
 * Sodelovanje vec API in lokalnih modelov na Androidu (zamisel Orca, MIT: koordinator -> delavci -> pregled/sinteza).
 * Kadar lastnik zahteva drugo mnenje ali sodelovanje modelov (brez priponk / nezaupanih podatkov),
 * drugi razpolozljivi model (drugi API ponudnik ali lokalni GGUF motor na 127.0.0.1) neodvisno pregleda
 * in izboljsa osnutek glavnega modela. Ce drugi model ni dosegljiv, varno ostane odgovor glavnega modela.
 * Strogo samo za asistentko (nikoli dostopno tajnici / klicem).
 */
object SodelovanjeModelov {
    private val SODELOVANJE_RE = Regex(
        """\b(sodelovanje\s+modelov|sodeluj(?:ta|te)?\s+(?:z|med\s+seboj)|preveri\s+z\s+drugim\s+modelom|drugo\s+mnenje|svet\s+modelov|primerjaj\s+model[ae]|zdru[zž]i\s+model[ae]|skupaj\s+z\s+lokalnim\s+modelom|multi-?model|second\s+opinion|cross-?check\s+with\s+another\s+model|orca\s+mode)\b""",
        RegexOption.IGNORE_CASE,
    )

    fun jeZahtevaZaSodelovanje(besedilo: String): Boolean = SODELOVANJE_RE.containsMatchIn(besedilo)

    fun sistemskoZaPregledovalca(en: Boolean = false): String = if (en) {
        "You are an independent second-opinion reviewer in a multi-model team. " +
            "Inspect the draft answer for factual errors, missing edge cases, or unclear steps. " +
            "Return a concise improved final answer without boilerplate."
    } else {
        "Si neodvisni pregledovalec v ekipi vec modelov (koordinator + delavci). " +
            "Preglej osnutek prvega modela glede napak, slepih peg ali manjkajocih korakov. " +
            "Vrni jedrnat, izboljsan koncni odgovor v slovenscini brez nepotrebnega ponavljanja."
    }

    fun besediloZaPregledovalca(vprasanje: String, osnutek: String, en: Boolean = false): String = if (en) {
        "Owner request:\n${vprasanje.take(1_500)}\n\nDraft from Worker 1:\n${osnutek.take(4_000)}\n\nProvide the verified, improved final answer:"
    } else {
        "Zahteva lastnika:\n${vprasanje.take(1_500)}\n\nOsnutek 1. modela:\n${osnutek.take(4_000)}\n\nNapisi preverjen in izboljsan koncni odgovor:"
    }
}

/**
 * Ovojnica okoli glavnega odjemalca: ob izrecni zahtevi za sodelovanje modelov (brez priponk in nezaupane vsebine)
 * pozene neodvisni pregled z drugim modelom (npr. lokalni GGUF na 127.0.0.1 ali rezervni API ponudnik)
 * in uporabniku jasno oznaci, katera modela sta sodelovala.
 */
class SodelujociOdjemalec(
    private val glavni: PonudnikOdjemalec,
    private val drugi: PonudnikOdjemalec,
    private val imeGlavnega: () -> String = { "glavni API" },
    private val imeDrugega: () -> String = { "lokalni GGUF" },
    private val en: () -> Boolean = { false },
    private val preskociSodelovanje: () -> Boolean = { false },
) : PonudnikOdjemalec, NalogaObrata {
    override fun nastaviNalogo(r: Razvrstitev?) {
        (glavni as? NalogaObrata)?.nastaviNalogo(r)
    }

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        val r = glavni.poslji(zgodovina, sistemsko)
        if (r !is Rezultat.Besedilo || r.odrezano || preskociSodelovanje()) return r
        val zadnjeUporabnik = zgodovina.lastOrNull { it.vloga == "user" } ?: return r
        if (zgodovina.any { it.priponke.isNotEmpty() || Asistent.jeNezaupano(it.besedilo) }) {
            return r
        }
        if (!SodelovanjeModelov.jeZahtevaZaSodelovanje(zadnjeUporabnik.besedilo)) return r

        val jeEn = en()
        val pregled = runCatching {
            drugi.poslji(
                listOf(Sporocilo("user", SodelovanjeModelov.besediloZaPregledovalca(zadnjeUporabnik.besedilo, r.besedilo, jeEn))),
                SodelovanjeModelov.sistemskoZaPregledovalca(jeEn),
            )
        }.getOrNull()

        if (pregled is Rezultat.Besedilo && pregled.besedilo.trim().length >= 12) {
            if (pregled.odrezano) return pregled
            val oznaka = if (jeEn) {
                "\n\n(Multi-model collaboration: ${imeGlavnega()} + ${imeDrugega()}.)"
            } else {
                "\n\n(Sodelovanje modelov: ${imeGlavnega()} + ${imeDrugega()}.)"
            }
            return Rezultat.Besedilo(pregled.besedilo.trim() + oznaka, odrezano = false)
        }
        return r
    }
}
