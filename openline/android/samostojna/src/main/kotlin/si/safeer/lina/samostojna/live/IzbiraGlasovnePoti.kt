package si.safeer.lina.samostojna.live

import si.safeer.lina.samostojna.prehod.ZvocniMost

enum class GlasovnaPot { GEMINI, OPENAI }

/**
 * Vrstni red pri dvigu (lastnik 8. 12. 2026: »Naj zvoni in ce ima uporabnik vnesen drugi api lahko uporabi model drugega api«):
 * Gemini Live (kljuc Gemini ali Vertex, pot zunaj premora) -> OpenAI Realtime (shranjen kljuc OpenAI) -> null = Lina ne dvigne, zvoni uporabniku.
 */
fun izberiGlasovnoPot(gemini: Boolean, openAi: Boolean): GlasovnaPot? = when {
    gemini -> GlasovnaPot.GEMINI
    openAi -> GlasovnaPot.OPENAI
    else -> null
}

/** Lokalni prehod ima en most; ta ga za vsak klic preusmeri na izbrano glasovno pot. */
class PreklopniMost(@Volatile var cilj: ZvocniMost) : ZvocniMost {
    override fun vKlic(okvir: ByteArray) = cilj.vKlic(okvir)
    override fun nastaviIzhod(posljiOkvir: (ByteArray) -> Unit) = cilj.nastaviIzhod(posljiOkvir)
    override fun pocisti() = cilj.pocisti()
    override fun konecKlica() = cilj.konecKlica()
    override fun zadrzi() = cilj.zadrzi()
    override fun nadaljuj(posljiOkvir: (ByteArray) -> Unit) = cilj.nadaljuj(posljiOkvir)
}
