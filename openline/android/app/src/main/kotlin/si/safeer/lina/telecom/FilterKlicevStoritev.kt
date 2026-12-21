package si.safeer.lina.telecom

import android.telecom.Call
import android.telecom.CallScreeningService

/**
 * Zavrnitev pred zvonjenjem: Android privzeti telefonski aplikaciji (vloga, ki jo Lina ze ima) klic pokaze, preden zazvoni. Posebna vloga za
 * filtriranje ali novo dovoljenje nista potrebna. Ce Android storitve ne poklice, isto odlocitev sprejme GatewayInCallService med zvonjenjem.
 */
class FilterKlicevStoritev : CallScreeningService() {
    override fun onScreenCall(d: Call.Details) {
        val stevilka = d.handle?.schemeSpecificPart.orEmpty()
        val razlog = if (d.callDirection != Call.Details.DIRECTION_INCOMING) null
        else NezeleniTelefon.odlocitev(this, stevilka, NezeleniTelefon.povratniVSili(d))
        if (razlog == null) {
            respondToCall(d, CallResponse.Builder().build())
            return
        }
        // sistemski dnevnik klicev klic obdrzi; obvestila o zgresenem klicu ni
        respondToCall(d, CallResponse.Builder().setDisallowCall(true).setRejectCall(true).setSkipCallLog(false).setSkipNotification(true).build())
        NezeleniTelefon.zapisi(this, stevilka, razlog)
    }
}
