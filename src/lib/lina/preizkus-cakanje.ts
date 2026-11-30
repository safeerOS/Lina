// NALOGA-109: en rok za cakanje na pogoj v preizkusih (pomozne funkcije cakaj/caka/pocakaj). Pogoj je stanje, ki ga koda zapise
// (dogodek); rok samo ustavi visenje, ni trditev o hitrosti. Zakaj 30 s: v polnem naboru pri obremenitvi 6,6 je 4 s rok padel na
// preizkusu, ki sam traja 0,2 s (naloga-92-prepis #5); rok mora biti dalec nad najpocasnejsim pravim cakanjem in hkrati koncen,
// da preizkus ne visi brez izida. Kratek izrecen rok v klicu ostane samo, kadar je cas sam trditev (»v <= 2 s«, »takoj«) ali ko
// klic neuspeh pricakuje (.catch). Pogoj mora biti TRAJNO stanje (koncna faza), ne prehodno (seznam, ki ga konec naloge izbrise).
export const ROK_CAKANJA_PREIZKUSA_MS = 30_000;
