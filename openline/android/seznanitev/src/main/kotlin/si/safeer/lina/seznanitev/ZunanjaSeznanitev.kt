package si.safeer.lina.seznanitev

/**
 * Seznanitev iz zunanjega namena je ZAVRNJENA (0.2.38, varnostni popravek).
 *
 * Izvoženo DialerActivity lahko z eksplicitnim namenom pozove katerakoli nameščena aplikacija;
 * opozorilo v dialogu ni dovolj, ker uporabnik ne vidi pošiljatelja, odtisa pa ne more preveriti,
 * en dotik pa bi zamenjal celotno povezavo (ws_url, device_id, device_token, certSha256).
 * Edina legitimna pot je skener QR znotraj aplikacije (DialerActivity.scanPairingQr),
 * ki zunanjega namena sploh ne uporablja, zato zavrnitev ne zlomi nobenega dokumentiranega toka.
 * V manifestu ni filtra za httpgateway://, zato implicitni namen iz kamere ali brskalnika
 * Lino sploh ne doseže; vektor, ki ostaja, je eksplicitni namen — in ta se zavrne tu.
 *
 * Čista funkcija (brez Androida), da jo pokrije JVM-preizkus v tem modulu.
 * Pravilo razčlenjevanja je isto kot doslej v DialerActivity (GatewayPairing.parse):
 * veljavno vabilo starega formata httpgateway://pair se zavrne, vse drugo se prezre.
 */
enum class OdlocitevZunanjeSeznanitve { ZAVRNJENO, BREZ_VABILA }

object ZunanjaSeznanitev {
    fun razsodi(podatki: String?): OdlocitevZunanjeSeznanitve =
        if (podatki != null && QrSeznanitev.stariOpenLine(podatki.trim()) != null) {
            OdlocitevZunanjeSeznanitve.ZAVRNJENO
        } else {
            OdlocitevZunanjeSeznanitve.BREZ_VABILA
        }
}
