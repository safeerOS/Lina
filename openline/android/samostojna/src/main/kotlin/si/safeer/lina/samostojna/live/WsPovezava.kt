package si.safeer.lina.samostojna.live

interface WsPovezava {
    fun posiljiBesedilo(besedilo: String)
    fun zapri(koda: Int, razlog: String)
    /** Ob koncu klica: kar je klicatelj rekel in v zapis se ni prislo (samo [BesedilniPogovor]; prepis zamuja za govorom). */
    fun zadnjeBesede(): String = ""
}

interface WsPoslusalec {
    fun onOpen(povezava: WsPovezava)
    fun onText(besedilo: String)
    fun onError(napaka: Throwable)
    fun onClose(koda: Int, razlog: String)
}

interface WsFabrika {
    fun odpri(url: String, glave: Map<String, String>, poslusalec: WsPoslusalec): WsPovezava
}
