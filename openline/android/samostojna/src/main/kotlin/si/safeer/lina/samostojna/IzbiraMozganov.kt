package si.safeer.lina.samostojna

/**
 * NALOGA-42 (lastnik 29. 11. 2026: »Imam vnešenih več api lina naj lahko preklaplja med njimi glede na zahtevnost naloge«).
 * Dvojnik racunalniskega izbira-mozganov.ts: ista pravila razvrstitve, ocene modela, vrstnega reda in nadomestka; skupni vektorji
 * v IzbiraMozganovTest. Razvrstitev odloca samo lastnikovo besedilo in vrsta naloge (nikoli zgodovina, priponke ali izid orodij).
 * Klici (tajnica) teh pravil ne uporabljajo.
 */
enum class Stopnja(val id: String) { PREPROSTO("preprosto"), SREDNJE("srednje"), ZAHTEVNO("zahtevno") }

data class Razvrstitev(val stopnja: Stopnja, val razlog: String)

data class Ocena(val moc: Int, val cena: Int)

data class KandidatMozganov(val ponudnik: String, val model: String, val oznaka: String = "") {
    val id: String get() = "$ponudnik|$model"
}

object IzbiraMozganov {
    const val KRATKO = 120
    const val KRATEK_POVZETEK = 1500
    const val DOLGO = 6000

    private fun beseda(vzorec: String) = Regex("(?<![\\p{L}\\p{N}])(?:$vzorec)", RegexOption.IGNORE_CASE)

    private val ZAHTEVNO = beseda(
        "programir|sprogramir|kod[aoie]\\b|izvorn|funkcij|skript|hrošč|razhrošč|bug|debug|popravi napak|napak[ao]? v (kodi|programu|aplikaciji)|" +
            "varnostn|ranljiv|refaktor|arhitektur|implementir|načrt (večjega|projekta|celotnega|dela|aplikacije)|" +
            "typescript|javascript|python|kotlin|sql\\b|regex|code\\b|refactor|security|vulnerab|architect|implement",
    )
    private val SREDNJE = beseda(
        "napiši|sestavi|pripravi|razišči|raziskaj|primerjaj|analiz|oceni|predlagaj|načrtuj|korak|e-?pošt|e-?mail|pismo|članek|poročil|objav|" +
            "write|draft|research|compare|analy|plan\\b|steps|report|article|letter",
    )
    private val POZDRAV = Regex(
        "^(živjo|zdravo|hej|hvala|lp|dober dan|dobro jutro|dober večer|ok|okej|hi|hello|hey|thanks|thank you|good morning)\\b[\\s!.,?]*$",
        RegexOption.IGNORE_CASE,
    )
    private val MILIJARDE = Regex("(?:^|[-/.:])(\\d+(?:\\.\\d+)?)b(?:$|[-/.:])")
    private val PREVOD_POVZETEK =beseda("prevedi|prevod|povzemi|povzetek|translate|summari[sz]e|summary")

    fun razvrsti(besedilo: String, orodja: Boolean = false): Razvrstitev {
        val t = besedilo.trim()
        if (orodja) return Razvrstitev(Stopnja.ZAHTEVNO, "orodja")
        if (ZAHTEVNO.containsMatchIn(t)) return Razvrstitev(Stopnja.ZAHTEVNO, "kljucne-besede")
        if (t.length > DOLGO) return Razvrstitev(Stopnja.ZAHTEVNO, "dolzina")
        if (POZDRAV.containsMatchIn(t)) return Razvrstitev(Stopnja.PREPROSTO, "pozdrav")
        if (PREVOD_POVZETEK.containsMatchIn(t)) {
            return if (t.length <= KRATEK_POVZETEK) Razvrstitev(Stopnja.PREPROSTO, "prevod-povzetek") else Razvrstitev(Stopnja.SREDNJE, "dolzina")
        }
        if (SREDNJE.containsMatchIn(t)) return Razvrstitev(Stopnja.SREDNJE, "kljucne-besede")
        if (t.length <= KRATKO) return Razvrstitev(Stopnja.PREPROSTO, "kratko")
        return Razvrstitev(Stopnja.SREDNJE, "privzeto")
    }

    /** Relativna moc in cena (1..4, brezplacni cena 0); vir in omejitev kot v izbira-mozganov.ts (red iz imena, ne cenik). */
    fun oceni(ponudnik: String, model: String): Ocena {
        val m = model.lowercase()
        if (jeBrezplacenModel(model)) return Ocena(1, 0)
        if (Regex("opus|(^|[-/.])pro($|[-/.])|ultra|-max($|-)").containsMatchIn(m)) return Ocena(4, 4)
        if (Regex("(^|[-/.:])(lite|mini|nano|haiku|small|fast)($|[-/.:])").containsMatchIn(m)) return Ocena(1, 1)
        // NALOGA-48/52 (kot racunalnik 17fab8c): stevilo parametrov je sibek kazalnik (Chinchilla); sibek je samo model < 15B.
        val milijard = MILIJARDE.find(m)?.groupValues?.get(1)?.toDoubleOrNull()
        if (milijard != null && milijard < 15) return Ocena(1, 1)
        if (m.contains("flash")) return Ocena(2, 1)
        if (m.contains("sonnet")) return Ocena(3, 3)
        if (ponudnik == "omniroute" && m == "auto") return Ocena(2, 1)
        return Ocena(2, 2)
    }

    /** preprosto = najcenejsi, zahtevno = najmocnejsi, srednje = najcenejsi z mocjo vsaj 2; [prvi] = lastnikova izbira na zacetek. */
    fun vrstniRed(stopnja: Stopnja, kandidati: List<KandidatMozganov>, prvi: String? = null): List<KandidatMozganov> {
        val z = kandidati.mapIndexed { i, k -> Triple(k, i, oceni(k.ponudnik, k.model)) }
        val primerjaj = Comparator<Triple<KandidatMozganov, Int, Ocena>> { a, b ->
            val r = when (stopnja) {
                Stopnja.PREPROSTO -> compareValuesBy(a, b, { it.third.cena }, { it.third.moc }, { it.second })
                Stopnja.ZAHTEVNO -> compareValuesBy(a, b, { -it.third.moc }, { it.third.cena }, { it.second })
                Stopnja.SREDNJE -> compareValuesBy(a, b, { if (it.third.moc >= 2) 0 else 1 }, { it.third.cena }, { -it.third.moc }, { it.second })
            }
            r
        }
        val red = z.sortedWith(primerjaj).map { it.first }.toMutableList()
        val j = if (prvi != null) red.indexOfFirst { it.id == prvi } else -1
        if (j > 0) red.add(0, red.removeAt(j))
        return red
    }

    /** Nadomestki samo iste ali vecje moci kot prvi (nikoli tiho nizje). */
    fun nadomestki(red: List<KandidatMozganov>): List<KandidatMozganov> {
        if (red.isEmpty()) return emptyList()
        val moc = oceni(red[0].ponudnik, red[0].model).moc
        return red.drop(1).filter { oceni(it.ponudnik, it.model).moc >= moc }
    }

    /** 429, porabljena kvota/dobroimetje, 5xx ali casovna omejitev. */
    fun jePrehodna(status: Int?, casovnaOmejitev: Boolean = false): Boolean =
        casovnaOmejitev || status == 429 || status == 402 || (status != null && status in 500..599)
}

/**
 * Odjemalec asistentke, ki za vsak obrat izbere mozgane po zahtevnosti zadnjega lastnikovega sporocila (vloga "user") in ob
 * prehodni napaki (429, kvota, 5xx, brez povezave/rok) poskusi naslednjega iste ali vecje moci. Nic ne shrani. Ko enako mocnih ni
 * vec, vrne napako z vprasanjem (nikoli tiho sibkejsega). [prvi] = lastnikova izbira prvega modela po stopnjah.
 */
class UsmerjeniOdjemalec(
    private val kandidati: List<Pair<KandidatMozganov, PonudnikOdjemalec>>,
    private val prvi: Map<Stopnja, String> = emptyMap(),
) : PonudnikOdjemalec {
    /** Kdo je odgovoril na zadnji obrat in zakaj (za oznako ob odgovoru). */
    var zadnja: Pair<KandidatMozganov, Razvrstitev>? = null
        private set

    override fun poslji(zgodovina: List<Sporocilo>, sistemsko: String): Rezultat {
        if (kandidati.isEmpty()) return Rezultat.Napaka(null, "Manjka kljuc")
        val r = IzbiraMozganov.razvrsti(zgodovina.lastOrNull { it.vloga == "user" }?.besedilo ?: "")
        val red = IzbiraMozganov.vrstniRed(r.stopnja, kandidati.map { it.first }, prvi[r.stopnja])
        for (k in listOf(red[0]) + IzbiraMozganov.nadomestki(red)) {
            val izid = kandidati.first { it.first === k }.second.poslji(zgodovina, sistemsko)
            val prehodna = izid is Rezultat.Napaka && IzbiraMozganov.jePrehodna(izid.koda, izid.koda == null && izid.sporocilo == "Brez povezave")
            if (!prehodna) {
                zadnja = k to r
                return izid
            }
        }
        return Rezultat.Napaka(null, "Možgani za to nalogo (${r.stopnja.id}) so zdaj nedosegljivi. Šibkejšega modela nisem uporabila sama; poskusite čez trenutek.")
    }
}
