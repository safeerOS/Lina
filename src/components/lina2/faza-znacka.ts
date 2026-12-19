/** C5 (pregled svetovalca): faza naloge kot ton značke - »dela« utripa, »čaka tebe« je rumena, napaka rdeča, končano kljukica. */
export type TonFaze = "dela" | "caka" | "napaka" | "koncano" | "mirno";

export function tonFaze(faza: string): TonFaze {
  if (faza === "tece") return "dela";
  if (faza === "caka-potrditev" || faza === "caka-lastnika" || faza === "caka-pomocnika") return "caka";
  if (faza === "napaka") return "napaka";
  if (faza === "koncano") return "koncano";
  return "mirno";
}
