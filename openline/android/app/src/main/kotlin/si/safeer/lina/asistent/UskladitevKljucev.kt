package si.safeer.lina.asistent

import android.content.Context
import android.telecom.TelecomManager
import org.json.JSONObject
import si.safeer.lina.podpis.NalogaLine
import si.safeer.lina.podpis.NapravaKljuc
import si.safeer.lina.podpis.OdgovorLine
import si.safeer.lina.samostojna.KljucGemini
import si.safeer.lina.samostojna.KljuciMozganov
import si.safeer.lina.samostojna.Ponudnik
import si.safeer.lina.samostojna.PrenosPoPoti
import si.safeer.lina.samostojna.ShrambaUskladitve
import si.safeer.lina.samostojna.SinhronKljucev
import si.safeer.lina.samostojna.SlotiKljucev
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Kljuci za mozgane na vseh seznanjenih napravah (NALOGA-35) na telefonu: stanje uskladitve je en AES-GCM zapis v AndroidKeyStore
 * (KeystoreShranjevalnik.zaKljuceMozganov), sloti so obstojeca mesta kljucev ponudnikov (Keystore); za Google Cloud je mesto
 * prijava (osvezitveni zeton v Keystore + projekt v GoogleShramba), lastnik 7. 12. 2026. Izmenjava z Lino na racunalniku
 * po POST /kljuci s podpisom naprave; doma ali prek Global Linka (IzbirnaPovezava). Logika je v modulu samostojna (SinhronKljucev).
 */
object UskladitevKljucev {
    private val teka = AtomicBoolean(false)
    private val cakajo = java.util.concurrent.ConcurrentLinkedQueue<() -> Unit>()

    fun shramba(context: Context): ShrambaUskladitve {
        val k = KeystoreShranjevalnik.zaKljuceMozganov(context.applicationContext)
        return ShrambaUskladitve(k) { k.imaZapis() }
    }

    /** Vrednost in »neberljiv« iz ISTEGA branja slota (sicer bi prehodna napaka Keystore med dvema branjema postala izbris). */
    fun sloti(context: Context): SlotiKljucev = object : SlotiKljucev {
        private val c = context.applicationContext
        @Volatile private var zadnjiNeznani: Set<String>? = null
        override fun preberi(): Map<String, String> {
            val vrednosti = HashMap<String, String>()
            val neznani = HashSet<String>()
            for (id in KljuciMozganov.PONUDNIKI) {
                val s = SkupniKljuci.shrambaZaPonudnika(c, Ponudnik.izId(id))
                val surovo = s.preberi()?.izpostavi()
                val v = if (id == Ponudnik.VERTEX.id && surovo != null) {
                    // prijava Google: zapis je projekt + shranjena prijava. Brez izbranega projekta (prijava se tece) ali v obliki,
                    // ki je uskladitev ne sprejme, je mesto NEZNANO - nikoli prazno (prazno mesto bi prevzelo prijavo druge naprave).
                    val projekt = GoogleShramba(c).projekt()
                    var sestavljeno = if (projekt == null) null else KljuciMozganov.sestaviVertex(projekt, surovo)
                    if (sestavljeno == null && projekt != null) {
                        // pregled 867517b9, 3: prijava z racunalnika je na telefonu brez client_secret; uskladitev vidi zapis, iz katerega je
                        // nastala, odjava (grob) tega zapisa pa mesto izprazni kot pri polni prijavi
                        val st = shramba(c).preberi()?.stanje
                        if (st != null && KljuciMozganov.vertexBrezSkrivnostiOdjavljen(st.zapisi, st.aktivni, surovo)) {
                            GoogleShramba(c).shraniProjekt(null); s.izbrisi(); continue
                        }
                        sestavljeno = st?.let { KljuciMozganov.vertexBrezSkrivnosti(it.zapisi, projekt, surovo) }
                    }
                    if (sestavljeno == null) { neznani.add(id); continue }
                    sestavljeno
                } else surovo
                if (v != null) vrednosti[id] = v else if ((s as? KeystoreShranjevalnik)?.imaZapis() == true) neznani.add(id)
            }
            zadnjiNeznani = neznani
            return vrednosti
        }
        override fun neznani(): Set<String> = zadnjiNeznani ?: preberi().let { zadnjiNeznani.orEmpty() }
        override fun zapisi(ponudnik: String, vrednost: String?) {
            val s = SkupniKljuci.shrambaZaPonudnika(c, Ponudnik.izId(ponudnik))
            if (ponudnik == Ponudnik.VERTEX.id) {
                val g = GoogleShramba(c)
                if (vrednost == null) { s.izbrisi(); g.shraniProjekt(null); return }
                val (projekt, shranjeno) = KljuciMozganov.razberiVertex(vrednost) ?: return
                // najprej projekt izprazni (kot prijava v NastavitveKljuciPogled), nato zeton in projekt: ob padcu procesa vmes je mesto
                // NEZNANO (brez projekta) in se ne objavi - nikoli nov zeton s starim projektom (razsodba 3)
                // telefon je javni odjemalec: client_secret prijave z racunalnika se ne shrani (pregled 867517b9, 3); preberi() mesto
                // poveze nazaj z zapisom; osvezitev brez skrivnosti, ki je Google ne sprejme, vodi v »prijavi se na telefonu«
                g.shraniProjekt(null); s.shrani(KljucGemini(si.safeer.lina.samostojna.GoogleOAuth.brezSkrivnosti(shranjeno))); g.shraniProjekt(projekt)
                return
            }
            if (vrednost == null) s.izbrisi() else s.shrani(KljucGemini(vrednost))
        }
    }

    /** V ozadju; ob tekoci izmenjavi ne zacne druge, [poKoncu] pa se izvede ob koncu tekoce (seznam se osvezi). */
    fun zazeni(context: Context, poKoncu: (() -> Unit)? = null) {
        val app = context.applicationContext
        poKoncu?.let(cakajo::add)
        if (!teka.compareAndSet(false, true)) return
        Thread({
            try { runCatching { izvedi(app) } } finally {
                teka.set(false)
                while (true) (cakajo.poll() ?: break).let { runCatching { it() } }
            }
        }, "lina-kljuci").start()
    }

    /** Koliko izmenjav je spremenilo kljuc ali prijavo; »Mozgani in kljuci« ob novi izmerijo glas znova. */
    val sprememb = java.util.concurrent.atomic.AtomicInteger()

    /** Kljuc ali prijava z druge naprave (ali odjava tam) velja takoj: sprejem klicev na telefonu se zazene ali ustavi, zdravje se izmeri. */
    internal fun inUporabi(context: Context, izmenjaj: () -> Unit) {
        val prej = sloti(context).preberi()
        runCatching(izmenjaj) // napaka po zapisu kljuca (npr. stanje se ne shrani) ucinka ne ustavi
        if (sloti(context).preberi() == prej) return
        sprememb.incrementAndGet()
        si.safeer.lina.transport.GatewayRuntime.checkLokalniPrehod()
        si.safeer.lina.shell.TajnicaZdravje.izmeri(context)
    }

    // naloga 38 (CodeRabbit): izmenjava z VSEMI racunalniki (Antigravity 8ec20da) je bila povrnjena - ShrambaUskladitve hrani en
    // javniRacunalnika in eno stanje poslanih, zato bi zanka cez vec racunalnikov z isto shrambo prepisovala kljuc racunalnika in
    // potrditve; vec racunalnikov sele s shrambo na racunalnik (porocilo 38)
    internal fun izvedi(context: Context) {
        if (AsistentShramba.beri(context) == null) return
        // kot SinhronizacijaZLino: nikoli med klicem (oddaljen izbris ne izprazni slota sredi klica)
        if (runCatching { context.getSystemService(TelecomManager::class.java)?.isInCall == true }.getOrDefault(false)) return
        val id = runCatching { NapravaKljuc.id() }.getOrNull() ?: return
        val pov = PovezavaLine.ustvari(context, si.safeer.lina.samostojna.SkupniPrenosi.za(null)) ?: return
        try {
            inUporabi(context) {
                SinhronKljucev.izmenjaj(shramba(context), sloti(context), id, System::currentTimeMillis) { vsebina ->
                    val cas = System.currentTimeMillis()
                    val enkratni = NalogaLine.nakljucno(32)
                    val podpis = runCatching { NapravaKljuc.podpisiKljuce(vsebina, cas, enkratni) }.getOrNull()
                    if (podpis == null) null else {
                        val telo = JSONObject().put("posiljatelj", id).put("vsebina", vsebina).put("cas", cas)
                            .put("enkratni", enkratni).put("podpis", podpis).toString()
                        (pov.kljuci(telo) as? OdgovorLine.Ok)?.telo
                    }
                }
            }
        } finally {
            pov.zapri()
        }
    }
}
