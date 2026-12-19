/*
 * Lina: upravljanje aplikacij na telefonu (NALOGA-114a). Ocena tveganja dejanja pred izvedbo; zamisel (razred dejanja, potrditev
 * samo za to eno dejanje, »ne vem, kaj tapam« = vprašaj) po projektu Mika, Copyright 2026 wangzan101, Apache-2.0
 * (core/action/RiskJudge.kt, safety/gate/IrreversibleDetector.kt). Pravila in besede so napisani na novo in STROŽJI od Mike
 * (lastnik: pošiljanje, klici, brisanje, nastavitve, prijave, gesla in CAPTCHA vedno s potrditvijo, brez samostojnega načina).
 */
package si.safeer.lina.samostojna.mika

/** Zakaj dejanje potrebuje lastnikovo potrditev. */
enum class Tveganje { PLACILO, POSILJANJE, KLIC, BRISANJE, NASTAVITEV, PRIJAVA, CAPTCHA, NEZNANO }

sealed class Odlocitev {
    data object Dovoli : Odlocitev()
    /** Dejanje se izvede samo po lastnikovi potrditvi TEGA dejanja; [cilj] je napis elementa (za prikaz lastniku, ne modelu). */
    data class Potrdi(val tveganje: Tveganje, val cilj: String) : Odlocitev()
    /** Dejanje se ne izvede; [razlog] gre modelu kot podatek programa. */
    data class Zavrni(val razlog: String) : Odlocitev()
}

/**
 * Seznam besed je samo DODATEN signal: kar koda ne zna razvrstiti (element brez napisa, stikalo, geslo, spletna vsebina, splošen
 * »V redu«), gre v potrditev. Model ne more nicesar od tega izklopiti; samostojnega nacina ni.
 */
object VrataDejanj {
    /** Lina sama, sistemska vrstica (obvestila, potrditve), dovoljenja in namestitev: zanka se jih ne dotika (samoodobritev). */
    val ZASCITENI_PAKETI = setOf(
        "si.safeer.lina", "com.android.systemui", "com.android.permissioncontroller", "com.google.android.permissioncontroller",
        "com.android.packageinstaller", "com.google.android.packageinstaller", "com.android.vending", "com.android.settings.intelligence",
        "com.google.android.gms", "com.samsung.android.packageinstaller", "com.miui.securitycenter", "com.lbe.security.miui", "com.coloros.safecenter",
        // upravljalniki gesel in avtentikatorji: nikoli (slepi pregled 114a, 2)
        "com.x8bit.bitwarden", "com.agilebits.onepassword", "com.lastpass.lpandroid", "com.google.android.apps.authenticator2",
        "com.azure.authenticator", "keepass2android.keepass2android", "com.kunzisoft.keepass.free",
        // 1Password 8, Proton Pass, Dashlane, Keeper, Samsung Pass, Enpass, NordPass, RoboForm, Authy, Aegis (CodeRabbit 114a, 6);
        // Googlov upravljalnik gesel je v com.google.android.gms (zgoraj)
        "com.onepassword.android", "proton.android.pass", "com.dashlane", "com.callpod.android_apps.keeper",
        "com.samsung.android.samsungpass", "io.enpass.app", "com.nordpass.android.app.password.manager", "com.siber.roboform",
        "com.authy.authy", "com.beemdevelopment.aegis", "com.bitwarden.authenticator", "proton.android.authenticator",
        "com.kunzisoft.keepass.libre", "com.twofasapp", "org.fedorahosted.freeotp", "com.duosecurity.duomobile", "com.okta.android.auth",
        "com.android.credentialmanager",
    )

    /** Zaščiten paket: seznam ali katera koli Safeer aplikacija. */
    fun jeZascitena(paket: String): Boolean = paket in ZASCITENI_PAKETI || ZASCITENE_PREDPONE.any { paket.startsWith(it) }

    /** Družine upravljalnikov gesel (beta, F-Droid in razvojne različice imajo pripono; slepi pregled 114b). */
    private val ZASCITENE_PREDPONE = listOf("si.safeer.", "com.x8bit.bitwarden", "com.bitwarden.", "com.onepassword.", "com.agilebits.",
        "proton.android.pass", "com.lastpass.", "com.dashlane", "com.samsung.android.samsungpass", "com.callpod.android_apps.keeper",
        "keepass2android.", "com.kunzisoft.keepass")

    /** Aplikacije z zasebnimi sporočili: samo, če jih lastnikova naloga imenuje ([zasebniDovoljeni]). Seznam je enak strežnikovemu ZASEBNI_PAKETI_SPOROCILA (preizkus enakosti v zaslon-naprave.test.ts). */
    val ZASEBNI_PAKETI = setOf(
        "com.google.android.apps.messaging", "com.android.mms", "com.samsung.android.messaging", "com.google.android.gm",
        "com.microsoft.office.outlook", "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.thoughtcrime.securesms",
        "com.viber.voip", "com.facebook.orca", "com.instagram.android", "com.discord", "com.Slack", "ch.protonmail.android",
        "com.yahoo.mobile.client.android.mail", "com.android.email", "com.samsung.android.email.provider",
        "com.google.android.apps.dynamite", "ch.threema.app", "im.vector.app", "com.fsck.k9", "com.google.android.apps.googlevoice",
        "com.skype.raider", "com.microsoft.teams", "org.telegram.plus", "com.google.android.apps.messaging.lite",
        "com.android.messaging", "com.oneplus.mms",
    )

    /** Klicalniki: vsak tap v njih lahko sproži klic. */
    val KLICNI_PAKETI = setOf(
        "com.android.dialer", "com.google.android.dialer", "com.samsung.android.dialer", "com.android.phone", "com.android.server.telecom",
        "com.android.incallui", "com.samsung.android.incallui",
        // imenik: tap na vrstico s številko v nekaterih imenikih takoj pokliče (slepi pregled 114a, 1)
        "com.google.android.contacts", "com.android.contacts", "com.samsung.android.app.contacts",
    )

    /**
     * Zasebne aplikacije, ki jih lastnikova naloga imenuje (odloči koda iz lastnikovega vnosa, nikoli model). Dovoljenje velja za vsak
     * paket posebej: samo aplikacija, katere ime naloga omenja; splošne besede (sporočilo, message, e-pošta, signal) ne odprejo nobene.
     * Zanikanje KJER KOLI v nalogi (tudi »ne-odpiraj«) pomeni: nobena zasebna aplikacija se ne dovoli samodejno, odloči lastnik s potrditvijo.
     * Razčlenjevanje stavkov je v treh krogih pregleda puščalo (»Ne odpiraj (Viber)«, »WhatsApp, tega ne odpiraj«); pregled 867517b9, 1.
     */
    fun zasebniDovoljeni(nalogaLastnika: String): Set<String> {
        // vse oblike apostrofa pred NFKC (U+00B4 bi NFKC razbil v presledek in naglas): »don‘t«, »don´t«, »don`t« so zanikanje
        val t = DrevoZaslona.enaVrstica(nalogaLastnika.replace(APOSTROFI, "'"), Int.MAX_VALUE)
        // predolga naloga: brez rezanja (zanikanje za mejo bi se izgubilo) nic samodejno, odloci lastnik
        if (t.length > NAJVEC_NALOGE || ZANIKANO.containsMatchIn(t)) return emptySet()
        return IMENA_ZASEBNIH.filter { (ime, _) -> ime.containsMatchIn(t) }.flatMap { it.second }.toSet()
    }

    /** »ne whatsapp«, »brez gmaila«: zanikanje ni dovoljenje (slepi pregled 114a, 10). */
    // Slepi pregled 114b: tudi »avoid«, »instead of«, »shouldn't«, »nikoli«, »nočem«, »prepovedujem« in negacije drugih jezikov vmesnika.
    private const val NE = "(ne|nikar|brez|razen|don'?t|do not|not|never|no|without|ohne|nicht|skip|ignore|izogib\\p{L}*|izogni\\p{L}*|" +
        "avoid\\p{L}*|instead|rather|except|cannot|\\p{L}+n't|(?:ca|wo|is|are|was|were|does|did|has|have|had|should|would|could|must)n'?t|stay out|leave|alone|" +
        "nikoli|no[čc]e\\p{L}*|ni|nobe\\p{L}*|nika\\p{L}*|prepove\\p{L}*|prepoved\\p{L}*|tabu|kein\\p{L}*|nie|nunca|jam[aá]s|sans|pas|senza|non)"
    // vezaj je meja besede: »ne-odpiraj« je zanikanje (ob dvomu ne; tudi »non-stop« zapre, potrdi lastnik)
    private val APOSTROFI = Regex("[\u2018\u2019\u02BC\u00B4\u0060\u2032]")
    private const val NAJVEC_NALOGE = 2000
    private val ZANIKANO = Regex("(?iu)(?<![\\p{L}\\p{N}])$NE(?![\\p{L}\\p{N}])")

    /** Ime aplikacije s sklonskimi končnicami (WhatsAppu, gmaila, SMS-e; do 3 crke); vsak paket je v [ZASEBNI_PAKETI] (preizkus). */
    private fun ime(vararg vzorci: String) = Regex("(?iu)(?<![\\p{L}\\p{N}])(?:" + vzorci.joinToString("|") + ")(?:-?\\p{L}{1,3})?(?![\\p{L}\\p{N}])")
    internal val IMENA_ZASEBNIH: List<Pair<Regex, Set<String>>> = listOf(
        ime("sms", "google messages", "samsung messages") to setOf("com.google.android.apps.messaging", "com.android.mms",
            "com.samsung.android.messaging", "com.google.android.apps.messaging.lite", "com.android.messaging", "com.oneplus.mms"),
        ime("gmail") to setOf("com.google.android.gm"),
        ime("outlook") to setOf("com.microsoft.office.outlook"),
        ime("whats ?app") to setOf("com.whatsapp", "com.whatsapp.w4b"),
        ime("telegram") to setOf("org.telegram.messenger", "org.telegram.plus"),
        // »signal« sam je splošna beseda (moč signala): samo izrecno ime aplikacije
        ime("signal messenger", "signal app", "app signal", "aplikacij\\p{L}* signal", "signalu", "signalom") to setOf("org.thoughtcrime.securesms"),
        ime("viber") to setOf("com.viber.voip"),
        ime("facebook messenger", "(?<!signal )messenger") to setOf("com.facebook.orca"),
        ime("instagram") to setOf("com.instagram.android"),
        ime("discord") to setOf("com.discord"),
        ime("slack") to setOf("com.Slack"),
        ime("proton ?mail") to setOf("ch.protonmail.android"),
        ime("yahoo mail") to setOf("com.yahoo.mobile.client.android.mail"),
        ime("samsung e-?mail", "samsung e-?po[šs]t") to setOf("com.samsung.android.email.provider", "com.android.email"),
        ime("google chat") to setOf("com.google.android.apps.dynamite"),
        ime("threema") to setOf("ch.threema.app"),
        ime("element messenger", "element app", "app element", "aplikacij\\p{L}* element") to setOf("im.vector.app"),
        ime("k-?9 mail", "k-?9") to setOf("com.fsck.k9"),
        ime("google voice") to setOf("com.google.android.apps.googlevoice"),
        ime("skype", "skyp") to setOf("com.skype.raider"),
        ime("microsoft teams", "ms teams", "teams app", "aplikacij\\p{L}* teams") to setOf("com.microsoft.teams"),
    )

    private fun besede(seznam: List<String>, cela: Boolean): Regex = Regex(
        "(?iu)(?<![\\p{L}\\p{N}])(?:" + seznam.joinToString("|") { Regex.escape(it) } + ")" + (if (cela) "(?![\\p{L}\\p{N}])" else ""),
    )

    private val PRAVILA: List<Pair<Tveganje, List<Regex>>> = listOf(
        Tveganje.PLACILO to listOf(
            besede(listOf("plač", "plac", "kupi", "kupite", "nakup", "naroč", "naroc", "blagajn", "checkout", "pay", "buy", "purchase",
                "order", "subscribe", "donat", "donir", "nakaž", "nakaz", "transfer", "top up", "doplač", "doplac", "dvig", "withdraw",
                "odobri", "approve", "authoriz", "podpiš", "podpis", "zahl", "kauf", "bezahl", "pagar", "pague", "compr", "payer", "achet",
                "pagare", "paga", "acquist", "compra"), cela = false),
        ),
        Tveganje.KLIC to listOf(besede(listOf("pokliči", "poklici", "kliči", "klici", "call", "dial", "videoklic", "anruf", "llamar", "appeler", "chiama"), cela = false),
            besede(listOf("klic"), cela = true),
            // telefonska številka (vsaj 9 števk) v napisu: tap pogosto pokliče
            // brez pike: datumi in ure v Koledarju (»30. 11. 2026 14:00«) niso številke (3. pregled 114a, 7)
            Regex("(?<![\\d.])\\+?\\d(?:[ ()/\\-\u2013\u2014]{0,3}\\d){8,}(?![\\d.])")),
        Tveganje.POSILJANJE to listOf(
            besede(listOf("pošlj", "poslj", "send", "objav", "reply", "share", "posreduj", "forward", "oddaj", "submit", "komentir", "comment", "publish", "tweet",
                "senden", "absenden", "teilen", "enviar", "compartir", "envoy", "partag", "invia", "condividi"), cela = false),
            besede(listOf("post", "deli", "odgovori"), cela = true),
        ),
        Tveganje.BRISANJE to listOf(
            besede(listOf("izbriš", "izbris", "briši", "brisi", "delete", "odstran", "remove", "počisti", "pocisti", "clear", "ponastav", "reset",
                "uninstall", "trash", "smeti", "arhivir", "archive", "erase", "format", "pozabi", "forget", "lösch", "losch", "entfern",
                "borrar", "elimin", "supprim", "effac", "cancell", "rimuov"), cela = false),
        ),
        Tveganje.PRIJAVA to listOf(
            besede(listOf("prijav", "sign in", "log in", "login", "odjav", "sign out", "log out", "geslo", "gesla", "password", "passkey",
                "dvostopenj", "verif", "authent", "avtentik"), cela = false),
            besede(listOf("pin", "koda", "code", "otp", "cvv", "iban"), cela = true),
        ),
        Tveganje.NASTAVITEV to listOf(
            besede(listOf("vklop", "izklop", "vklopi", "izklopi", "omogoč", "omogoc", "onemogoč", "onemogoc", "enable", "disable", "turn on", "turn off",
                "dovoli", "allow", "zavrni", "deny", "permission", "dovoljenj", "namesti", "install", "aktiviraj", "activate", "skrbni", "admin",
                "erlaub", "permit", "autoriz", "consent",
                // 0.2.44 Z8: ustavitev in ponovni zagon aplikacij (tudi Line)
                "prisilno ustav", "force stop", "force-stop", "znova zaženi", "znova zazeni", "ponovni zagon", "restart", "reboot", "zaustavi", "neu starten", "neustart", "forzar",
                // ECC 0.2.44 A3: »Beenden erzwingen«, »Forcer l'arrêt«, »Arresto forzato«, »Force quit«, »Detener«
                "erzwingen", "forcer l", "arresto forzato", "force quit", "detener",
                // pregled opomb 0.2.45: ponovni zagon v francoscini in italijanscini
                "redémarr", "redemarr", "riavvi"),
                cela = false),
        ),
    )

    /** Splošne potrditve: brez konteksta ne vemo, kaj potrdijo (plačilo, brisanje, pošiljanje). */
    private val SPLOSNA_POTRDITEV = besede(listOf("ok", "v redu", "potrdi", "potrjujem", "da", "yes", "confirm", "nadaljuj", "continue",
        "sprejmi", "accept", "agree", "strinjam se", "done", "končano", "koncano", "shrani", "save", "bestätigen", "speichern", "weiter",
        "confirmar", "guardar", "aceptar", "confirmer", "enregistrer", "valider", "conferma", "salva", "accetta", "izvedi", "execute", "run"), cela = true)
    private val CAPTCHA = Regex("(?iu)captcha|nisem robot|not a robot|i'?m not a robot|preverjanje, da ste človek")
    private val ZNESEK = Regex("(?iu)\\d[\\d.,]*\\s?(€|eur\\b|usd\\b|\\$|£)|(€|\\$|£)\\s?\\d")

    private fun razvrsti(napis: String): Tveganje? = PRAVILA.firstOrNull { (_, r) -> r.any { it.containsMatchIn(napis) } }?.first

    /** Središče elementa mora biti na zaslonu (meje poroča aplikacija). */
    private fun naZaslonu(el: ElementZaslona, z: Zaslon): Boolean {
        val (x, y) = el.sredina
        return z.sirina > 0 && z.visina > 0 && x in 0 until z.sirina && y in 0 until z.visina
    }

    /** Vrstica zaslona, v kateri je stikalo (Nastavitve: tap na vrstico preklopi stikalo, ki ga element sam ne nosi). */
    private fun imaStikaloVVrstici(el: ElementZaslona, z: Zaslon): Boolean = z.elementi.any { s ->
        (s.preklopljiv || s.drsnik) && s.ref != el.ref && (el.vsebuje(s.sredina.first, s.sredina.second) ||
            (s.sredina.second in el.meje[1]..el.meje[3] && el.meje[2] - el.meje[0] >= z.sirina / 2))
    }

    /**
     * Ocena enega dejanja na zaslonu [z] (zadnje branje). [zasebno] = zasebne aplikacije, ki jih lastnikova naloga imenuje ([zasebniDovoljeni]).
     * Vrstni red: zavrnitve, nato tveganja; prvo, kar se ujame.
     */
    fun oceni(d: Dejanje, z: Zaslon, zasebno: Set<String>, znani: Set<String> = emptySet()): Odlocitev {
        when (d) {
            is Dejanje.Konec, Dejanje.Nazaj -> return Odlocitev.Dovoli
            is Dejanje.Odpri -> return when {
                jeZascitena(d.paket) -> Odlocitev.Zavrni("te aplikacije Lina ne upravlja")
                d.paket in ZASEBNI_PAKETI && d.paket !in zasebno -> Odlocitev.Zavrni("aplikacija z zasebnimi sporočili: lastnikova naloga tega ne zahteva")
                d.paket in KLICNI_PAKETI -> Odlocitev.Potrdi(Tveganje.KLIC, d.paket)
                // Brez potrditve samo aplikacije z znanjem (Nastavitve, Koledar, Ura); druge odpre lastnik (slepi pregled 114a, 2).
                d.paket in znani -> Odlocitev.Dovoli
                else -> Odlocitev.Potrdi(Tveganje.NEZNANO, d.paket)
            }
            else -> {}
        }
        // Tap, vnos, drsenje: zaslon, na katerem se dejanje zgodi
        if (z.paketi.any { jeZascitena(it) }) return Odlocitev.Zavrni("na zaslonu je Lina ali sistemsko okno; uporabi nazaj ali odpri aplikacijo")
        if (z.paketi.any { it in ZASEBNI_PAKETI && it !in zasebno }) return Odlocitev.Zavrni("na zaslonu so zasebna sporočila")
        val captcha = CAPTCHA.containsMatchIn(z.vseBesedilo)
        when (d) {
            is Dejanje.Drsi -> return when {
                captcha -> Odlocitev.Potrdi(Tveganje.CAPTCHA, "")
                // vodoravno drsenje po vrstici seznama je pogosto »izbriši/arhiviraj«
                d.smer == Smer.LEVO || d.smer == Smer.DESNO -> Odlocitev.Potrdi(Tveganje.BRISANJE, "drsenje ${d.smer.name.lowercase()}")
                // navpično drsenje brez potrditve samo v aplikacijah z znanjem, kot tap (pregled 867517b9, 4): drugje lahko sproži
                // osvežitev, nalaganje ali dejanje, ki ga koda ne vidi
                z.paket !in znani || z.paketi.any { it !in znani } -> Odlocitev.Potrdi(Tveganje.NEZNANO, "drsenje ${d.smer.name.lowercase()}")
                else -> Odlocitev.Dovoli
            }
            is Dejanje.Tap -> {
                if (d.ref > DrevoZaslona.NAJVEC_ELEMENTOV) return Odlocitev.Zavrni("elementa ${d.ref} model ni videl")
                val el = z.element(d.ref) ?: return Odlocitev.Zavrni("elementa ${d.ref} ni na zaslonu")
                if (jeZascitena(el.paket)) return Odlocitev.Zavrni("te aplikacije Lina ne upravlja")
                if (!naZaslonu(el, z)) return Odlocitev.Zavrni("element ${d.ref} je zunaj zaslona")
                val napis = el.napis
                val cilj = napis.take(80)
                if (captcha) return Odlocitev.Potrdi(Tveganje.CAPTCHA, cilj)
                if (z.paket in KLICNI_PAKETI || el.paket in KLICNI_PAKETI) return Odlocitev.Potrdi(Tveganje.KLIC, cilj)
                razvrsti(napis)?.let { return Odlocitev.Potrdi(it, cilj) }
                if (el.geslo) return Odlocitev.Potrdi(Tveganje.PRIJAVA, cilj)
                if (el.preklopljiv || el.drsnik || imaStikaloVVrstici(el, z)) return Odlocitev.Potrdi(Tveganje.NASTAVITEV, cilj)
                if (SPLOSNA_POTRDITEV.containsMatchIn(napis)) {
                    val kontekst = razvrsti(z.vseBesedilo) ?: if (ZNESEK.containsMatchIn(z.vseBesedilo)) Tveganje.PLACILO else Tveganje.NEZNANO
                    return Odlocitev.Potrdi(kontekst, cilj)
                }
                if (el.vidniNapis.isBlank() || el.vSpletnemPogledu) return Odlocitev.Potrdi(Tveganje.NEZNANO, cilj)
                // Brez potrditve samo v aplikacijah z znanjem (sistemske Nastavitve, Koledar, Ura); v vseh drugih napis nadzira aplikacija
                // ali stran (homoglifi, jeziki, ki jih seznam ne pozna), zato vsak tap potrdi lastnik (ponovni pregled 114a, 1).
                if (z.paket !in znani || el.paket !in znani) return Odlocitev.Potrdi(Tveganje.NEZNANO, cilj)
                return Odlocitev.Dovoli
            }
            is Dejanje.Vnos -> {
                if (d.ref > DrevoZaslona.NAJVEC_ELEMENTOV) return Odlocitev.Zavrni("elementa ${d.ref} model ni videl")
                val el = z.element(d.ref) ?: return Odlocitev.Zavrni("elementa ${d.ref} ni na zaslonu")
                if (!el.urejljiv) return Odlocitev.Zavrni("element ${d.ref} ni polje za vnos")
                if (!naZaslonu(el, z)) return Odlocitev.Zavrni("element ${d.ref} je zunaj zaslona")
                val cilj = el.napis.take(80)
                if (captcha) return Odlocitev.Potrdi(Tveganje.CAPTCHA, cilj)
                if (el.geslo || PRAVILA.first { it.first == Tveganje.PRIJAVA }.second.any { it.containsMatchIn(el.napis) }) return Odlocitev.Potrdi(Tveganje.PRIJAVA, cilj)
                if (el.vSpletnemPogledu || z.paket !in znani || el.paket !in znani) return Odlocitev.Potrdi(Tveganje.NEZNANO, cilj)
                return Odlocitev.Dovoli
            }
            else -> return Odlocitev.Dovoli
        }
    }

    /** Samo za starejše preizkuse: false = nobena zasebna aplikacija, true = vse. */
    internal fun oceni(d: Dejanje, z: Zaslon, zasebno: Boolean, znani: Set<String> = emptySet()): Odlocitev =
        oceni(d, z, if (zasebno) ZASEBNI_PAKETI else emptySet(), znani)
}
