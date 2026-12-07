// `cache()` de React solo recuerda mientras se dibuja una página: en una ruta cada llamada a `getUsuarioActual` volvía a preguntarle a Supabase por la
// sesión, el perfil y los permisos (tres veces al abrir un pedido). Aquí se recuerda lo que dure UNA petición de solo lectura (`/api/lecturas`, donde la
// sesión no cambia). Cada petición tiene su propia memoria: nada pasa de una persona a otra, y fuera de `conMemoDeLectura` no se guarda nada.

import { AsyncLocalStorage } from "node:async_hooks";

const memoria = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

/** Corre una petición de solo lectura con su propia memoria. */
export const conMemoDeLectura = <T>(tarea: () => Promise<T>): Promise<T> => memoria.run(new Map(), tarea);

/** Dentro de una petición de lectura, `tarea` corre una sola vez por `clave`; fuera, siempre. */
export function unaVezPorLectura<T>(clave: string, tarea: () => Promise<T>): Promise<T> {
  const guardado = memoria.getStore();
  if (!guardado) return tarea();
  let valor = guardado.get(clave) as Promise<T> | undefined;
  if (!valor) {
    valor = tarea();
    guardado.set(clave, valor);
  }
  return valor;
}
