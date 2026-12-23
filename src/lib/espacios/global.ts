// Lo que comparten TODAS las copias de estos módulos dentro del mismo servidor. Next arma un paquete por ruta y otro para `instrumentation.ts`: una variable normal
// tendría un valor distinto en cada uno, y el espacio puesto en un sitio no se vería en el otro. Sin importar nada de Next (también entra en componentes del navegador).
import type { AsyncLocalStorage } from "node:async_hooks";

interface Compartido {
  resolver?: () => Promise<string | null>;
  forzado?: AsyncLocalStorage<string>;
  fetchOriginal?: typeof fetch;
}
const LLAVE = Symbol.for("ecomfive.espacios");
export const compartido = ((globalThis as Record<symbol, unknown>)[LLAVE] ??= {}) as Compartido;
