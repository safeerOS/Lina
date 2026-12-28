package si.safeer.lina

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Vprasanja z racunalnika, nocni nacin in izmenjava po vrnitvi omrezja: ozicenje v Androidu (preizkus bere vir, v naboru ni Robolectrica). */
class VprasanjaRacunalnikaVirTest {
    private fun vir(pot: String): String = File("src/main/$pot").readText()
    private fun koda(ime: String) = vir("kotlin/si/safeer/lina/$ime")

    @Test fun oknoNiIzvozenoInNiVidnoNaZaklenjenemZaslonu() {
        val a = vir("AndroidManifest.xml").substringAfter("android:name=\".asistent.VprasanjeRacunalnikaActivity\"").substringBefore("/>")
        assertTrue(a, a.contains("android:exported=\"false\"") && a.contains("android:taskAffinity=\"\"") && a.contains("android:excludeFromRecents=\"true\""))
        assertFalse(a, a.contains("showWhenLocked"))
    }

    @Test fun obvestiloSamoOdpreOknoInNeNosiVsebine() {
        val o = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("private fun obvesti(").substringBefore("/** Odgovor na prikazano")
        assertTrue("Zavrni z obvestila", o.contains("R.string.pcq_deny") && o.contains("ZAVRNI_VPRASANJE") && o.contains("getBroadcast"))
        assertTrue("Dovoli samo odpre okno po odklepu", o.contains("poOdklepu(c.getString(R.string.pcq_allow), odpri)"))
        assertFalse("obvestilo ne dovoli", o.contains("odgovori(") || o.contains("dovoli = true") || o.contains("getService("))
        for (polje in listOf("v.predogled", "v.orodje", "v.nevarno")) assertFalse(polje, o.contains(polje))
        assertTrue(o.contains("VISIBILITY_PRIVATE") && o.contains("setOnlyAlertOnce(true)") && o.contains("setTimeoutAfter("))
        assertTrue(o.contains("VprasanjeRacunalnikaActivity::class.java"))
        val z = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("fun zavrniZObvestila(").substringBefore("\n}")
        assertTrue(z.contains("odgovori(context, o, false)"))
        assertFalse(z.contains("true"))
    }

    @Test fun oknoPonudiGumbaPoPravilihInPreveriOdklenjenost() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        assertTrue(a.contains("if (v.smeDovoliti) gradnja.setPositiveButton("))
        assertTrue(a.contains("if (v.smeZavrniti) gradnja.setNegativeButton("))
        assertTrue("berljiv ukaz je dodatek; predogled ostane cel", a.contains("VprasanjaLine.ukazIzPredogleda(v.predogled)") && a.contains("Del(v.predogled, koda = !v.zaRacunalnik && zaslon == null)"))
        assertFalse(a.contains("Always allow") || a.contains("Approve automatically"))
        assertTrue(a.contains("ZAMIK_GUMBA_MS") && a.contains(".pokaziVarno()"))
        assertTrue("odklenjenost ob kliku", a.substringAfter("private fun odgovori(").trimStart().substringBefore("val app").contains("if (!odklenjena())"))
    }

    /** Isti stavek kot na racunalniku (vaZeliZagnati); ukaz in cel predogled sta locena dela istega drsnega besedila, predogled zadnji. */
    @Test fun ukazImaStavekInLocenPredogled() {
        val p = koda("asistent/VprasanjeRacunalnikaActivity.kt").substringAfter("private fun pokazi(").substringBefore("private fun naloziSliko(")
        assertTrue("ime orodja ostane v obeh primerih", p.contains("Del(getString(if (ukaz != null) R.string.pcq_wants_run else R.string.assistant_approval_tool, v.orodje))"))
        assertTrue(p.contains("ukaz?.let { Del(it, koda = true) }") && p.contains("if (del.koda) typeface = Typeface.MONOSPACE") && p.contains("text = if (del.koda) VprasanjaLine.poVrsti(del.besedilo) else del.besedilo"))
        assertTrue("mapa takoj pod ukazom", p.indexOf("ukaz?.let { Del(it") in 0 until p.indexOf("ukaz?.let { VprasanjaLine.mapaUkaza(v.predogled) }?.let { Del(getString(R.string.docs_folder_fmt, it)) }"))
        val deli = p.substringAfter("val deli = listOfNotNull(").substringBefore("\n        )")
        assertTrue("oznaka, nato predogled, nato nic", deli.trim().endsWith("Del(v.predogled, koda = !v.zaRacunalnik && zaslon == null),") && deli.indexOf("assistant_approval_preview") in 0 until deli.indexOf("Del(v.predogled"))
        for (x in listOf("maxLines", "movementMethod", "ellipsize")) assertFalse(x, p.contains(x))
        assertEquals("en sam drsni del", 1, Regex("ScrollView\\(").findAll(p).count())
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) {
            val s = Regex("<string name=\"pcq_wants_run\">([^<]*)</string>").findAll(vir("res/values$j/strings.xml")).map { it.groupValues[1] }.toList()
            assertTrue("$j $s", s.size == 1 && s[0].contains("(%1\$s)"))
        }
    }

    @Test fun vprasanjeJeVezanoNaRacunalnikInPoteklegaNeOdda() {
        val o = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue(o.contains("private fun kljuc(odtis: String, id: String) = \"\$odtis|\$id\""))
        assertFalse("mapa samo po id-ju", o.contains("odprta[v.id]") || o.contains("putExtra(EXTRA_ID, v.id)") || o.contains("umakni(app, id)"))
        val p = o.substringAfter("private fun poizvedi(")
        assertTrue("obvestilo odstranjenega racunalnika", p.indexOf("obvescena += prikazana(app)") in 0 until p.indexOf("racunalniki.isEmpty()"))
        assertTrue("poteklo se ne javlja znova", o.contains("caka.filterNot { VprasanjaLine.jePoteklo(it, zdaj) }"))
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt").substringAfter("private fun odgovori(")
        assertTrue(a.indexOf("jePoteklo(") in 0 until a.indexOf("VprasanjaRacunalnika.odgovori("))
    }

    /** Vprasanje je skrito samo, dokler ga telefon kaze sam: zaprt ali znova ustvarjen zaslon, konec spremljanja in druga odobritev ga sprostijo. */
    @Test fun svojaOdobritevSkrijeVprasanjeSamoDoklerJeNaZaslonu() {
        val k = koda("asistent/AsistentKontroler.kt")
        assertTrue(k.contains("private fun pokazi(o: DogodekLine.Odobritev?) { odprta = o; VprasanjaRacunalnika.svojaOdobritev(context, o?.zahtevaId) }"))
        assertTrue(k.substringAfter("is DogodekLine.Odobritev -> {").substringBefore("is DogodekLine.Izid ->").contains("pokazi(d)"))
        assertTrue("zaslon je unicen", k.substringAfter("fun zapri() {").substringBefore("poizvedovalec?.interrupt()").contains("VprasanjaRacunalnika.svojaOdobritev(context, null)"))
        // odprta = null brez sprostitve sme biti samo, dokler je odgovor na poti
        assertEquals(1, Regex("\\bodprta = null\\b").findAll(k.replace("Odobritev? = null; private set", "")).count())
        assertTrue(k.substringAfter("fun odgovori(dovoli: Boolean)").substringBefore("Thread {").contains("odprta = null"))
        assertTrue("besedilo te in starejse Line", k.contains("b.startsWith(\"Odgovor sprejet\")") && k.contains("\"Potrditev sprejeta\""))
        val s = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("fun svojaOdobritev(").substringBefore("private fun prikazana(")
        assertTrue(s.contains("svoja = zahtevaId") && s.contains("if (prejsnja != null) osvezi(context) {}"))
    }

    /** »Dovoljeno« samo po potrjenem zapisu na racunalniku (VprasanjaLineTest); sicer besedilo, da dejanje ni izvedeno. */
    @Test fun dovoljenoSamoPoPotrditviRacunalnika() {
        assertTrue(koda("asistent/VprasanjaRacunalnika.kt").contains("NapravaKljuc::podpisiOdgovorVprasanja, NapravaKljuc::podpisiStanjeVprasanj)"))
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        assertTrue(a.contains("IzidOdgovoraVprasanja.SPREJETO -> if (dovoli) R.string.pcq_allowed else R.string.pcq_denied"))
        assertTrue(a.contains("IzidOdgovoraVprasanja.NEIZVEDENO -> R.string.pcq_not_recorded"))
        // izid ni znan: ne »ni uspelo« ne »poskusite znova«; vprasanje, ki ni vec odprto, se umakne takoj
        assertTrue(a.contains("IzidOdgovoraVprasanja.NEZNANO -> R.string.pcq_sent_unknown"))
        assertTrue(a.contains("if (izid == IzidOdgovoraVprasanja.NEZNANO) VprasanjaRacunalnika.osvezi(app) {}"))
        assertEquals(1, a.split("pcq_allowed").size - 1)
    }

    @Test fun brezSeznanitveNiOmrezja() {
        val p = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("private fun poizvedi(")
        assertTrue(p.indexOf("racunalniki.isEmpty()") in 0 until p.indexOf("NapravaKljuc.id()"))
        assertTrue(p.indexOf("racunalniki.isEmpty()") < p.indexOf("PovezavaLine.ustvari("))
        assertTrue(koda("transport/GatewayConnectionService.kt").contains("VprasanjaRacunalnika.zazeni(applicationContext)"))
    }

    /* Delo na Lininem zaslonu (lastnik 22. 12. 2026): potrdi, ustavi, dopolni in spremeni s telefona. */

    @Test fun obvestiloDelaJeBrezVsebineZaslonaInUstaviDeluTudiNaZaklenjenemTelefonu() {
        val v = koda("asistent/VprasanjaRacunalnika.kt")
        val o = v.substringAfter("private fun obvestiDelo(").substringBefore("private fun kanalDela(")
        assertTrue("vidno na zaklenjenem zaslonu", o.contains("VISIBILITY_PUBLIC") && o.contains("setOnlyAlertOnce(true)") && o.contains("setOngoing(true)") && o.contains("setTimeoutAfter("))
        val b = v.substringAfter("private fun besediloDela(").substringBefore("/** Za odklenjeno aplikacijo")
        for (x in listOf(o, b)) for (polje in listOf(".opis", ".naloga", "opisDela(")) assertFalse(polje, x.contains(polje))
        assertEquals("obvestilo dobi samo stalno besedilo", 0, Regex("obvestiDelo\\([^)]*(opisDela|zaslon\\.opis)").findAll(v).count())
        assertTrue("obvestilo vprasanja ne izgine pred 30-minutnim rokom zanke", v.substringAfter("private fun obvesti(").substringBefore("fun naslov(").contains("coerceIn(60_000L, 35 * 60_000L)"))
        // Ustavi: takoj in brez odklepa; Dopolni in Spremeni samo v Lininem oknu po odklepu
        assertEquals(3, Regex("\\.addAction\\(").findAll(o).count())
        assertTrue(o.contains(".addAction(gumbUstavi(app, c, kljuc))"))
        val g = v.substringAfter("private fun gumbUstavi(").substringBefore("/** Izid »Ustavi«")
        assertTrue(g.contains("PendingIntent.getBroadcast(") && g.contains("setAction(USTAVI_DELO).putExtra(EXTRA_DELO, kljuc)") && g.contains("FLAG_IMMUTABLE") && !g.contains("setAuthenticationRequired"))
        assertEquals(2, Regex("poOdklepu\\(").findAll(o).count())
        assertTrue(v.substringAfter("private fun poOdklepu(").substringBefore("private fun odpriDelo(").contains("setAuthenticationRequired(true)"))
        val u = v.substringAfter("fun ustaviDelo(").substringBefore("fun posljiDelu(")
        assertFalse("ustavitev ne caka na odklep", u.contains("isKeyguardLocked") || u.contains("odklenjena"))
        // »Lina je ustavljena« samo za nalogo iz obvestila in sele po potrditvi racunalnika (ZaslonLineTest); druga dobi svoj »Ustavi«
        assertTrue(u.contains("ZaslonLine.ustavi(pov, id, kljuc.substringAfter('|'), podpisi)") && u.contains("obvestiUstavitev(app, odtis, u)"))
        assertTrue("obvestilo naslednje naloge ostane", u.contains("if ((u.ustavljeno || u.druga != null) && zasloni[odtis]?.kljuc == kljuc) zasloni.remove(odtis)") && u.contains("if (tece == null) umakniDelo(app, odtis)"))
        assertTrue("sveze stanje takoj", u.contains("takojPoizvedi(app)"))
        val i = v.substringAfter("private fun obvestiUstavitev(").substringBefore("private fun poOdklepu(")
        assertTrue(i.contains("izidUstavitve(u)") && i.contains("u.druga?.let { addAction(gumbUstavi(app, c, kljuc(odtis, it.koda))) }") && !i.contains("naloga"))
        assertTrue(koda("asistent/VprasanjeRacunalnikaActivity.kt").contains("if (u.ustavljeno) R.string.zas_stopped else if (u.druga != null) R.string.zas_other else R.string.zas_stop_failed"))
        assertTrue(v.substringAfter("class VprasanjaPrejemnik").contains("intent.action == VprasanjaRacunalnika.USTAVI_DELO"))
    }

    @Test fun dovoliDopolniInSpremeniSeleNaOdklenjenemTelefonu() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        for (f in listOf("private fun odgovori(", "private fun dovoliZaslonu(", "private fun vnesi(")) {
            assertTrue(f, a.substringAfter(f).substringAfter("{\n").trimStart().startsWith("if (!odklenjena())"))
        }
        for (f in listOf("dovoliSamoPrvi", "dovoliSliko")) assertTrue(f, a.contains(Regex("private fun $f\\(o: VprasanjaRacunalnika\\.Odprto\\) = dovoliZaslonu\\(o, R\\.string\\.\\w+, VprasanjaRacunalnika::$f\\)")))
        val p = a.substringAfter("private fun vnesi(").substringAfter("poslji.setOnClickListener {")
        assertTrue("odklenjenost tudi ob posiljanju", p.indexOf("if (!odklenjena())") in 0 until p.indexOf("posljiDelu("))
        assertTrue("popravek besedila med posiljanjem ne omogoci drugega", a.contains("poslji.isEnabled = !posiljam && ZaslonLine.smePoslati("))
        assertTrue("predolgo besedilo se ne odreze", a.contains("ZaslonLine.smePoslati(ukaz,") && !a.contains("LengthFilter"))
        assertTrue("besedilo prezivi zasuk", a.substringAfter("fun onSaveInstanceState(").contains("putString(BESEDILO, it.polje.text.toString())"))
    }

    /** Pregled 22. 12. 2026: racunalnik odgovor zapise, preden ga vzame zanka; okno ga lahko prehiti. */
    @Test fun izidOdgovoraZLininegaZaslonaPoveZanka() {
        val v = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue(v.substringAfter("fun odgovori(context: Context").trimStart().substringBefore("val app").contains("if (o.vprasanje.koda != null) return odgovoriZaslonu("))
        val z = v.substringAfter("private fun odgovoriZaslonu(").substringBefore("private val podpisi")
        assertTrue(z.contains("if (zapis == IzidOdgovoraVprasanja.SPREJETO) ZaslonLine.potrdi(pov, id, o.vprasanje, podpisi) else zapis"))
        assertTrue("po odgovoru takoj sveze stanje", v.substringAfter("private fun <T : Any> vDelo(").substringBefore("private fun takojPoizvedi(").contains("takojPoizvedi(app)"))
    }

    /** Pregled 22. 12. 2026: »Ustavi« v oknih »Lina caka na vas« in »Naj Lina nadaljuje?« ni odgovor, ki ga okno na racunalniku lahko prehiti. */
    @Test fun ustaviVOknuVprasanjaJeUstavitevTeNaloge() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        assertTrue(a.contains("if (zaslon?.zavrniUstavi == true) ustaviDelo(delo) else odgovori(o, false)"))
        assertTrue("delo tega vprasanja, ne novejse", a.contains("takeIf { it.zaslon.koda == v.koda }") && a.contains("ukaziDela(delo, zUstavi = !zaslon.zavrniUstavi, prvi)"))
        assertEquals("»Lina je ustavljena« samo iz izida ustavitve", 1, Regex("R\\.string\\.zas_stopped\\b").findAll(a).count())
    }

    /** Vodja 22. 12. 2026: naprava, ki ne pokaze VSEH korakov nacrta, »dovoli« ne ponudi; gumb dela sele, ko je bil viden cel seznam. */
    @Test fun dovoliSeleKoJeVidenKonecBesedila() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        val p = a.substringAfter("private fun pokazi(").substringBefore("private fun naloziSliko(")
        assertFalse("besedilo je v svojem drsnem delu, ne v setMessage", p.contains("setMessage("))
        // »Dovoli« in »Samo prvi korak« odklene ista pot, pri odrezanem vprasanju ni nobenega
        assertTrue(p.contains("if (zaslon?.samoPrvi == true && v.smeDovoliti) gumb(R.string.zas_allow_first)"))
        assertTrue(p.contains("listOfNotNull(d.getButton(AlertDialog.BUTTON_POSITIVE)?.takeIf { v.smeDovoliti || slika != null }, prvi)") && p.contains("dovoljenja.forEach { it.isEnabled = false }"))
        assertTrue(p.contains("koJePrebrano(besedilo, konec, namig) { dovoljenja.forEach { it.isEnabled = true } }"))
        assertEquals("edina pot do omogocenega dovoljenja", 1, Regex("isEnabled = true").findAll(a).count())
        val k = koda("asistent/BranjeVprasanja.kt").substringAfter("internal fun koJePrebrano(")
        assertTrue("neizrisano okno ni videno", k.indexOf("if (!besedilo.isLaidOut)") in 0 until k.indexOf("if (viden() || bralnik() && konec.isAccessibilityFocused) { prebrano(); return }"))
        // bralnik zaslona: vidnost ni dokaz, dokaz je njegov fokus na oznaki konca
        assertTrue(k.contains("fun viden() = !bralnik() && !besedilo.canScrollVertically(1)"))
        assertTrue(k.contains("if (eventType == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED) prebrano()") && k.contains("konec.accessibilityDelegate ="))
        // vrata se ne zataknejo: obrat brez pomika, bralnik vklopljen ob odprtem oknu, nizko okno z veliko pisavo
        val v = k.substringAfter("fun preveri() {").substringBefore("\n    }")
        assertTrue(v.contains("if (viden()) prebrano()") && v.contains("else if (bralnik()) konec.visibility = View.VISIBLE") && v.contains("namig.visibility = View.GONE"))
        assertTrue(k.contains("besedilo.setOnScrollChangeListener { _, _, _, _, _ -> preveri() }") && k.contains("besedilo.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> besedilo.post { preveri() } }"))
        assertEquals("do »prebrano« vodijo samo vidnost (ob odprtju, po pomiku ali novem razporedu) in fokus", 3, Regex("(?<!fun )prebrano\\(\\)").findAll(k).count())
        assertTrue(p.contains("setText(R.string.zas_end)") && p.contains("if (bralnik(context)) View.VISIBLE else View.GONE") && p.indexOf("addView(TextView(context") in 0 until p.indexOf("addView(konec)"))
    }

    /** Odobritev lastne naloge: okno ima isto pravilo branja; kartica pod njim ima »Dovoli« tik pod koncem istega besedila, brez svojega drsnika. */
    @Test fun oknoLastneNalogeDovoliSelePoKoncuBesedila() {
        val p = koda("DialerActivity.kt").substringAfter("val besediloOkna = buildString {").substringBefore("zadnjaOdobritevId = null\n        }")
        assertTrue("besedilo je v svojem drsnem delu", p.contains(".setView(vsebina)") && !p.contains("setMessage("))
        assertTrue(p.contains("addView(vrstica(besediloOkna, R.style.Gw_Body)); addView(konec)") && p.contains("addView(namig)"))
        assertTrue(p.contains("besedilo.postDelayed({ koJePrebrano(besedilo, konec, namig) { g.isEnabled = true } }, ZAMIK_GUMBA_MS)"))
        assertTrue(p.indexOf("g.isEnabled = false") in 0 until p.indexOf("g.isEnabled = true"))
        assertEquals("edina pot do omogocenega »Dovoli«", 1, Regex("isEnabled = true").findAll(p).count())
        assertTrue(koda("DialerActivity.kt").contains("val predogled = VprasanjaLine.poVrsti(o.predogled)"))
        // z bralnikom zaslona vidnost ni dokaz: »Dovoli« na kartici isto okno odpre znova
        assertTrue(koda("DialerActivity.kt").substringAfter("R.id.assistantAllowButton).setOnClickListener {").substringBefore("\n        }")
            .contains("if (bralnik(this)) { zadnjaOdobritevId = null; renderAssistant() } else asistent.odgovori(dovoli = true)"))
        val k = vir("res/layout/activity_dialer.xml").substringAfter("android:id=\"@+id/assistantApproval\"").substringBefore("android:id=\"@+id/assistantChoices\"")
        val red = listOf("Tool", "Preview", "Description").map { k.indexOf("android:id=\"@+id/assistantApproval$it\"") } + k.indexOf("android:id=\"@+id/assistantAllowButton\"")
        assertTrue("$red", red.first() >= 0 && red == red.sorted())
        for (x in listOf("ScrollView", "maxLines", "ellipsize", "maxHeight")) assertFalse(x, k.contains(x))
    }

    /** L1b (lastnik 22. 12. 2026): slika okna v odklenjeni Lini, samo v pomnilniku, brez posnetkov; dovoli se sele po njej. */
    @Test fun slikaOknaSamoVPomnilnikuInDovoliSelePoNjej() {
        val a = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        val p = a.substringAfter("private fun pokazi(").substringBefore("private fun naloziSliko(")
        assertTrue(p.contains("if (slika != null) gradnja.setPositiveButton(da) { _, _ -> dovoliSliko(o) }"))
        assertTrue("besedilo, slika, konec", p.indexOf("addView(TextView(context") in 0 until p.indexOf("if (slika != null) addView(slika)") && p.indexOf("addView(slika)") < p.indexOf("addView(konec)"))
        assertTrue("pogoj za Dovoli se zacne sele s prikazano sliko", p.contains("if (slika == null) odkleni() else naloziSliko(o, d, slika, napisSlike) { odkleni() }"))
        assertEquals(3, Regex("\\bodkleni\\b").findAll(p).count())
        val n = a.substringAfter("private fun naloziSliko(").substringBefore("private fun povecajSliko(")
        assertTrue("brez posnetka zaslona, preden slika pride", n.indexOf("addFlags(WindowManager.LayoutParams.FLAG_SECURE)") in 0 until n.indexOf("VprasanjaRacunalnika.slika("))
        assertTrue(n.contains("listOfNotNull(window, d.window)"))
        assertTrue("izid nalaganja velja za to okno", p.indexOf("okno = d") in 0 until p.indexOf("naloziSliko(") && n.contains("fun velja() = okno === d && !isFinishing && !isDestroyed") && n.contains("if (!velja()) return"))
        assertTrue("zaklenjen telefon slike ne zahteva", n.indexOf("if (!odklenjena()) { prikazi(null); return }") in 0 until n.indexOf("VprasanjaRacunalnika.slika("))
        assertTrue("brez slike samo Zavrni", n.contains("if (bmp == null) { d.getButton(AlertDialog.BUTTON_POSITIVE)?.visibility = View.GONE; return }") && n.contains("napis.setText(if (bmp == null) R.string.zas_picture_failed else R.string.zas_picture_zoom)"))
        // pocasna mobilna povezava: lastnik vidi, da prenos tece; zaprto okno ga prekine (sicer bi racunalnik mesto drzal do konca prenosa)
        val np = n.substringAfter("napredek = {").substringBefore("}) { s ->")
        assertTrue(np.contains("R.string.zas_picture_progress") && np.contains("if (zdaj > desetin)") && np.trim().endsWith("velja()") && !np.contains("potem"))
        val r = koda("asistent/VprasanjaRacunalnika.kt").substringAfter("fun slika(context: Context").substringBefore("fun dovoliSliko(")
        assertTrue("zasedeno poskusa, dokler racunalnik ne sprosti zastalega prenosa (60 s) ali okna ni vec", r.contains("for (poskus in 0 until 45)") &&
            r.contains("if (poskus > 0) { Thread.sleep(1_500L); if (!napredek(0, -1)) break }") && r.contains("if (s != SlikaOkna.Zasedeno) break"))
        assertTrue("odtis prejete slike TEGA vprasanja", r.contains("prejetaSlika = o.vprasanje.id to NamestitevApk.odtis(it.bajti)") && koda("asistent/VprasanjaRacunalnika.kt").contains("prejetaSlika.takeIf { it.first == o.vprasanje.id }?.second ?: return"))
        assertTrue(n.indexOf("setImageBitmap(bmp)") in 0 until n.indexOf("potem()"))
        assertEquals(1, Regex("\\bpotem\\(\\)").findAll(n).count())
        val c = a.substringAfter("private fun povecajSliko(").substringBefore("private fun zapriOkno(")
        assertTrue(c.contains("FLAG_SECURE") && c.contains("SlikaOknaPogled(context, bmp)"))
        assertTrue("zaprto okno zapre tudi povecavo", a.substringAfter("private fun zapriOkno()").substringBefore("\n    }").contains("povecava?.dismiss()") && a.substringAfter("override fun onDestroy()").trimStart(' ', '{', '\n').startsWith("zapriOkno()"))
        // nikoli na disk, v obvestilo ali dnevnik
        val vse = listOf("asistent/VprasanjeRacunalnikaActivity.kt", "asistent/VprasanjaRacunalnika.kt", "asistent/SlikaOknaPogled.kt").joinToString("") { koda(it) }
        for (x in listOf("cacheDir", "filesDir", "openFileOutput", "MediaStore", ".compress(", "setLargeIcon", "BigPictureStyle", "Log.")) assertFalse(x, vse.contains(x))
        assertTrue(vir("AndroidManifest.xml").substringAfter("android:name=\".asistent.VprasanjeRacunalnikaActivity\"").substringBefore("/>").contains("android:excludeFromRecents=\"true\""))
        assertTrue(koda("asistent/HttpPovezavaZLino.kt").contains("get(\"agent-vprasanje/slika\", ZaslonLine.NAJVEC_SLIKE_B, napredek)"))
    }

    @Test fun karticaDelaJeVAplikacijiSTremiVelikimiGumbi() {
        val k = koda("asistent/OdprtaVprasanjaPogled.kt")
        for (x in listOf("R.string.zas_stop", "R.string.zas_add", "R.string.zas_change", "dp(48)", "isAccessibilityHeading = true", "ACCESSIBILITY_LIVE_REGION_POLITE")) assertTrue(x, k.contains(x))
        assertTrue("nova poizvedba sele po koncani", k.substringAfter("fun osvezi()").substringBefore("private fun pozneje()").contains("pokazi(); pozneje()"))
        assertTrue("»Ustavljam« ostane, dokler racunalnik ne odgovori", k.substringAfter("private fun pokaziDela()").contains("if (VprasanjaRacunalnika.seUstavlja(d.kljuc)) a.getString(R.string.zas_stopping)"))
        assertTrue(k.contains("findViewById<LinearLayout>(R.id.tabComputer).addView(dela, 0"))
        assertFalse(k.substringAfter("private fun pokaziDela()").contains("postDelayed("))
    }

    @Test fun obvestiloOKoncuNeNosiVsebineInNePodvojiZaslonaAliUstavitve() {
        val r = koda("asistent/VprasanjaRacunalnika.kt")
        val o = r.substringAfter("private fun obvestiKonec(").substringBefore("/** Naslov po vrsti vprasanja")
        assertTrue(o.contains("PendingIntent.FLAG_IMMUTABLE"))
        // kaj je na obvestilu in kdaj gre ven, preizkusi KonecNalogeTest; da ustavitev utisa samo svojo nalogo, UstavitevNalogeTest
        assertTrue("po ustavitvi s telefona ni obvestila o koncu", r.contains("@Synchronized\n    fun lastnikUstavlja("))
        val h = koda("asistent/HttpPovezavaZLino.kt")
        val u = h.substringAfter("private fun ustavitev(").substringBefore("\n    }")
        assertTrue("pred oddajo, da ga hkratna poizvedba ne prehiti", u.indexOf("VprasanjaRacunalnika.lastnikUstavlja(naslov.odtis, ") in 0 until u.indexOf("post(pot"))
        for (pot in listOf("ustavi", "ustavi-vse", "agent-naloga/preklici")) {
            assertTrue(pot, h.contains("ustavitev(\"$pot\", telo)"))
            assertFalse(pot, h.contains("post(\"$pot\""))
        }
        val z = r.substringAfter("private fun odgovoriZaslonu(").substringBefore("\n    }")
        assertTrue("zavrnjen korak nalogo konca: pred oddajo in samo ob zavrnitvi", z.indexOf("if (!dovoli) lastnikUstavlja(o.racunalnik.odtis, \"zaslon-\${o.vprasanje.koda}\")") in 0 until z.indexOf("VprasanjaLine.odgovori("))
        assertTrue("odstranjen racunalnik", r.contains("tekoce.keys.retainAll(seznanjeni)"))
    }

    @Test fun razlogCakanjaJeVJezikuTelefonaNeznanaKodaOstane() {
        val k = koda("asistent/AgentiNalogePogled.kt")
        assertTrue(k.contains("(AgentiLine.cakanje(n)?.let { a.getString(besediloCakanja(it)) } ?: n.razlog?.let { a.getString(R.string.builds_reason, it) })"))
    }

    /** Delo v Zedu je samo prikaz: brez gumbov, ukazov in obvestila; kartica pove, kje se delo ustavi, da ga »Ustavi vse« ne bi obljubljal. */
    @Test fun karticaZedaJeSamoPrikaz() {
        val k = koda("asistent/OdprtaVprasanjaPogled.kt")
        val kartica = k.substringAfter("private fun karticaZeda(").substringBefore("private fun kartica(")
        val vse = k.substringAfter("private fun pokaziZed()").substringBefore("private fun kartica(")
        for (x in listOf("Button(", "setOnClickListener", "startActivity", "zas_stop", "zas_add", "zas_change", "postDelayed(")) assertFalse(x, vse.contains(x))
        assertTrue(kartica.contains("R.string.zas_zed_title") && kartica.contains("R.string.zas_zed_note"))
        assertEquals("bralnik prebere samo zadnji korak", 1, Regex("ACCESSIBILITY_LIVE_REGION_POLITE").findAll(kartica).count())
        assertTrue("cakanje na dovoljenje je v jeziku telefona", vse.contains("if (d.delo.caka) a.getString(R.string.zas_zed_waiting)"))
        assertTrue("enako besedilo se ne zapise znova", vse.contains("if (text.toString() != b) text = b"))
        val pozneje = k.substringAfter("private fun pozneje()").substringBefore("fun pokazi()")
        assertTrue("odprt zavihek odkrije delo, ki se zacne pozneje", pozneje.contains("dela.postDelayed(znova, if (koraki.isEmpty() && vZedu.isEmpty()) RAZMIK_BREZ_DELA_MS else RAZMIK_MS)"))
        assertTrue("skrit zavihek ne poizveduje", k.contains("private val znova = Runnable { if (dela.isShown && dela.windowVisibility == View.VISIBLE) osvezi() }"))
        assertTrue(k.substringAfter("fun pokazi()").substringBefore("private fun pokaziDela()").contains("pokaziZed()"))
        val r = koda("asistent/VprasanjaRacunalnika.kt")
        assertTrue("ugasnjen racunalnik", r.substringAfter("fun vsaDelaZeda()").substringBefore("sortedBy").contains("elapsedRealtime() - it.prebrano < VprasanjaLine.RAZMIK_DELA_MS"))
        assertTrue("odstranjen racunalnik", r.contains("zed.keys.retainAll(seznanjeni)"))
        val obvestila = r.substringAfter("private fun obvesti(").substringBefore("fun naslov(") + r.substringAfter("private fun obvestiDelo(").substringBefore("private fun poOdklepu(")
        assertFalse("brez obvestila", obvestila.contains("zed", ignoreCase = true))
    }

    @Test fun besedilaDelaSoEnkratVVsehJezikihZIstimiMesti() {
        fun nizi(j: String) = Regex("<string name=\"(zas_\\w+)\">([^<]*)</string>").findAll(vir("res/values$j/strings_zaslon.xml")).map { it.groupValues[1] to it.groupValues[2] }.toList()
        val en = nizi("")
        assertTrue(en.size >= 30)
        val mesta = { b: String -> Regex("%\\d\\$[ds]").findAll(b).map { it.value }.toSet() }
        for (j in listOf("-sl", "-de", "-es", "-fr", "-it")) {
            val x = nizi(j)
            assertEquals(j, en.map { it.first }, x.map { it.first })
            for ((e, p) in en.zip(x)) {
                assertEquals("$j ${e.first}", mesta(e.second), mesta(p.second))
                assertTrue("$j ${e.first}", p.second.isNotBlank() && !Regex("(?<!\\\\)'").containsMatchIn(p.second))
            }
        }
        val raba = listOf("asistent/VprasanjaRacunalnika.kt", "asistent/VprasanjeRacunalnikaActivity.kt", "asistent/OdprtaVprasanjaPogled.kt").joinToString("") { koda(it) }
        for ((k, _) in en) assertTrue("neuporabljeno besedilo $k", raba.contains("R.string.$k"))
    }

    @Test fun casovnikInOdlocitevUporabitaIstiCasZvonjenja() {
        val s = koda("telecom/GatewayInCallService.kt")
        assertEquals(2, Regex("casZvonjenjaMs\\(minutaDneva\\(\\)\\)").findAll(s).count())
        assertFalse(s.contains("ringTimeoutSec"))
    }

    /** Uporabnik ni odgovoril: »Ta odgovor ne velja« bi ga zavedel. Prevode preveri besedilaDelaSoEnkratVVsehJezikihZIstimiMesti. */
    @Test fun oknoKiGaZapreDrugOdgovorNeGovoriOUporabnikovem() {
        val k = koda("asistent/VprasanjeRacunalnikaActivity.kt")
        assertTrue(k.substringAfter("fun zapri(id: String)").substringBefore("\n").contains("a.sporoci(R.string.zas_question_closed); a.finish()"))
        assertEquals(1, Regex("zas_question_closed").findAll(k).count())
        assertEquals("odgovor, ki ne velja, ima svoje besedilo", 3, Regex("zas_answered").findAll(k).count())
        for (j in listOf("", "-sl", "-de", "-es", "-fr", "-it")) assertEquals(j, 1, Regex("name=\"zas_question_closed\"").findAll(vir("res/values$j/strings_zaslon.xml")).count())
    }

    @Test fun vrnitevOmrezjaSproziIzmenjavo() {
        val o = koda("transport/GatewayRuntime.kt").substringAfter("override fun onAvailable(").substringBefore("override fun onLost(")
        assertTrue(o.contains("SinhronizacijaZLino.poVrnitviOmrezja(context)"))
        val p = koda("asistent/SinhronizacijaZLino.kt").substringAfter("fun poVrnitviOmrezja(").substringBefore("internal fun zamikPoOmrezju")
        assertTrue("dva dogodka zapored sta ena izmenjava", p.indexOf("removeCallbacks") in 0 until p.indexOf("postDelayed"))
        assertTrue(p.contains("zazeni(app)"))
    }
}
