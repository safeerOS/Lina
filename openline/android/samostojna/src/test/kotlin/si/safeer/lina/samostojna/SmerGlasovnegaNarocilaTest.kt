package si.safeer.lina.samostojna

import kotlin.test.Test
import kotlin.test.assertEquals

/** Lastnik 20. 12. 2026: »poslušaj na telefonu«, glasovni ukaz gre racunalniku; konec poslusanja zmaga nad poznim prepisom. */
class SmerGlasovnegaNarocilaTest {
    @Test fun stikaloPosljeGlasovnoNarociloRacunalniku() {
        assertEquals(SmerNarocila.RACUNALNIK, smerGlasovnegaNarocila(stikalo = true, seznanjen = true))
    }

    @Test fun brezStikalaOstaneNaTelefonu() {
        assertEquals(SmerNarocila.TELEFON, smerGlasovnegaNarocila(stikalo = false, seznanjen = true))
    }

    @Test fun brezSeznanjenegaRacunalnikaNeGreNikamorDrugam() {
        // stikalo je ostalo vklopljeno, racunalnik pa je bil vmes pozabljen: narocilo ne sme v prazno
        assertEquals(SmerNarocila.TELEFON, smerGlasovnegaNarocila(stikalo = true, seznanjen = false))
    }

    @Test fun prepisTekocegaPoslusanjaGreVZanko() {
        assertEquals(KamSPrepisom.ZANKA, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 3, neprekinjeno = true, prepis = "Kakšno bo vreme?"))
        assertEquals(KamSPrepisom.ZANKA, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 3, neprekinjeno = true, prepis = ""))
    }

    @Test fun konecPoslusanjaZmagaNadPoznimPrepisom() {
        // lastnik je tapnil »Nehaj poslušati« med prepisovanjem: izrek se ne poslje (gre v polje), prazen ne javi napake
        assertEquals(KamSPrepisom.POLJE, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 3, neprekinjeno = false, prepis = "Pošlji mail Marku"))
        assertEquals(KamSPrepisom.ZAVRZI, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 3, neprekinjeno = false, prepis = ""))
    }

    @Test fun izrekPrejsnjegaPoslusanjaSeNePosljeVNovem() {
        // konec in takoj nov vklop: prepis starega izreka ne sme postati narocilo novega poslusanja (prej: poslan)
        assertEquals(KamSPrepisom.POLJE, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 4, neprekinjeno = true, prepis = "Pošlji mail Marku"))
        assertEquals(KamSPrepisom.ZAVRZI, kamSPrepisom(sejaIzreka = 3, sejaZdaj = 4, neprekinjeno = true, prepis = ""))
    }

    @Test fun narekZDotikomGreVPoljeTudiCeSeVmesVklopiPoslusanje() {
        assertEquals(KamSPrepisom.POLJE, kamSPrepisom(sejaIzreka = null, sejaZdaj = 0, neprekinjeno = false, prepis = "Dober dan"))
        assertEquals(KamSPrepisom.POLJE, kamSPrepisom(sejaIzreka = null, sejaZdaj = 1, neprekinjeno = true, prepis = "Dober dan"))
        assertEquals(KamSPrepisom.NAPAKA, kamSPrepisom(sejaIzreka = null, sejaZdaj = 0, neprekinjeno = false, prepis = ""))
    }
}
