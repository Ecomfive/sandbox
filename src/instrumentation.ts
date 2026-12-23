import { instalarGuardiaExterna } from "@/lib/espacios/guardia-externa";

/** Corre una vez al arrancar el servidor, antes de cualquier página: ningún módulo alcanza a guardarse el `fetch` sin la guardia de los espacios. */
export function register() {
  instalarGuardiaExterna();
}
