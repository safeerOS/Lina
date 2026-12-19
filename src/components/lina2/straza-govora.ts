/** Rod govora: utisanje med sintezo razveljavi govor, ki prispe pozneje (Ustavi in ostani ustavljen, 0.2.46). */
export function strazaGovora() {
  let rod = 0;
  return { zacni: () => ++rod, prekini: () => { rod++; }, velja: (r: number) => r === rod };
}
