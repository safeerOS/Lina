package si.safeer.lina.samostojna

/**
 * A1 (člen 1: nobena naloga tiho zavržena): odgovor, ki se konča s ponudbo »zazeni nalogo: cilj« (ali angleško »run task: cilj«),
 * dobi gumb. Ukaz je vrnjen natanko tak, kot ga strežnik razume; ponudba sredi besedila gumba ne sproži.
 */
private val PONUDBA_NALOGE = Regex("""[»"]\s*((?:zazeni nalogo|run task):\s*[^«"\n]{3,400}?)\s*[«"]\s*\)?\s*$""", RegexOption.IGNORE_CASE)

fun ukazIzPonudbeNaloge(besedilo: String): String? =
    PONUDBA_NALOGE.find(java.text.Normalizer.normalize(besedilo, java.text.Normalizer.Form.NFC))?.groupValues?.get(1)?.trim()
