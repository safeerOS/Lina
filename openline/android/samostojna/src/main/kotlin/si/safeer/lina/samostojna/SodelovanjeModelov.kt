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
        "Owner request:\n${vprasanje.take(OptimizacijaVnosa.NAJVEC_VNOSA)}\n\nDraft from Worker 1:\n${osnutek.take(4_000)}\n\nProvide the verified, improved final answer:"
    } else {
        "Zahteva lastnika:\n${vprasanje.take(OptimizacijaVnosa.NAJVEC_VNOSA)}\n\nOsnutek 1. modela:\n${osnutek.take(4_000)}\n\nNapisi preverjen in izboljsan koncni odgovor:"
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
    private val samodejnoVklopljeno: () -> Boolean = { false },
    private val drugiZunanji: () -> Pair<String, PonudnikOdjemalec>? = { null },
    private val oznaka: (String, String) -> String = { prvi, drugi -> "(Sodelovanje modelov: $prvi + $drugi.)" },
) : PonudnikOdjemalec, NalogaObrata {
    private val ZAHTEVNA_NALOGA_RE = Regex(
        """\b(na[cč]rt|arhitektur|primerjaj|analiziraj|preveri\s+kodo|popravi\s+napak|optimiziraj|strategij|architecture|compare|analyze|review\s+code|optimize)""", // brez koncnega \b: koreni naj ujamejo sklone
        RegexOption.IGNORE_CASE,
    )

    override fun nastaviNalogo(r: Razvrstitev?) {
        (glavni as? NalogaObrata)?.nastaviNalogo(r)
    }

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        val r = glavni.poslji(zgodovina, sistemsko)
        // svetovalca z racunalnika noben drug model ne zamenja: oznaka mora ostati resnicna
        if (r !is Rezultat.Besedilo || r.odrezano || r.samoIzPogovora) return r
        val zadnjeUporabnik = zgodovina.lastOrNull { it.vloga == "user" } ?: return r
        if (zgodovina.any { it.priponke.isNotEmpty() || Asistent.jeNezaupano(it.besedilo) }) {
            return r
        }
        val izrecno = SodelovanjeModelov.jeZahtevaZaSodelovanje(zadnjeUporabnik.besedilo)
        // Zelo dolg vnos samodejno ne gre drugemu modelu (lokalni model ga morda ne sprejme celega, njegov odgovor pa bi zamenjal glavnega).
        val samodejnoZahtevno = samodejnoVklopljeno() && zadnjeUporabnik.besedilo.length <= OptimizacijaVnosa.NAJVEC_STAREGA &&
            (zadnjeUporabnik.besedilo.length >= 120 || ZAHTEVNA_NALOGA_RE.containsMatchIn(zadnjeUporabnik.besedilo))
        if (!izrecno && !samodejnoZahtevno) return r

        // Izbira 2. modela (online + lokalno): ce je na voljo drug vnesen zunanji API ponudnik, sodeluje z njim tudi online;
        // ce je uporabnik izrecno zahteval lokalni model ali ni 2. API-ja (in 1. odgovor ni ze prisel iz lokalnega), uporabi lokalni GGUF.
        val zeliLokalno = Regex("""\blokalni|\bgguf\b""", RegexOption.IGNORE_CASE).containsMatchIn(zadnjeUporabnik.besedilo)
        val zunanji = if (!zeliLokalno) runCatching { drugiZunanji() }.getOrNull() else null
        val (imePregledovalca, pregledovalec) = when {
            zunanji != null -> zunanji
            !preskociSodelovanje() -> imeDrugega() to drugi
            else -> return r
        }

        val jeEn = en()
        // zakaj svetovalec ni odgovoril: drugi model tega ne dobi in ne more izpustiti
        val uvod = r.uvod.orEmpty()
        val pregled = runCatching {
            pregledovalec.poslji(
                listOf(Sporocilo("user", SodelovanjeModelov.besediloZaPregledovalca(zadnjeUporabnik.besedilo, r.besedilo.removePrefix(uvod), jeEn))),
                SodelovanjeModelov.sistemskoZaPregledovalca(jeEn),
            )
        }.getOrNull()

        if (pregled is Rezultat.Besedilo && pregled.besedilo.trim().length >= 12) {
            if (pregled.odrezano) return pregled.copy(besedilo = uvod + pregled.besedilo, uvod = r.uvod)
            return Rezultat.Besedilo(uvod + pregled.besedilo.trim() + "\n\n" + oznaka(imeGlavnega(), imePregledovalca), odrezano = false, uvod = r.uvod)
        }
        return r
    }
}
