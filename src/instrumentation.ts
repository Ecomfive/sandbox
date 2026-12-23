/**
 * Corre una vez al arrancar el servidor, antes de cualquier página: ningún módulo alcanza a guardarse el `fetch` sin la guardia de los espacios.
 * Next también arranca el middleware en su entorno reducido (Edge), que no tiene `node:crypto`: ahí no se carga (importarla arriba tumbaba la app entera al abrir). El middleware
 * solo habla con nuestra propia base para la sesión.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { instalarGuardiaExterna } = await import("@/lib/espacios/guardia-externa");
    instalarGuardiaExterna();
  }
}
