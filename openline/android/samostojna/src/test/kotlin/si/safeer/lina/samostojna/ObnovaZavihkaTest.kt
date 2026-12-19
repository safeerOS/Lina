package si.safeer.lina.samostojna

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull

class ObnovaZavihkaTest {
    @Test fun obnovljiviZavihki() {
        for (z in listOf("KLICI", "LINA", "ZAPISKI", "POVZETEK", "RACUNALNIK")) assertEquals(z, ObnovaZavihka.izNiza(z))
    }

    @Test fun neznanoNastavitveInPrazno() {
        for (z in listOf(null, "", "NASTAVITVE", "TELEFON", "DOMOV", "nekaj", "lina")) assertNull(ObnovaZavihka.izNiza(z))
    }
}
