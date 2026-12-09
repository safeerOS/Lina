import { sporociloNapake } from "@/lib/lina/besedila.ts";

/** Besedilo napake za uporabnika (skupno straneh Lina Desk). */
export function fault(cause: unknown): string {
  return sporociloNapake(cause);
}
