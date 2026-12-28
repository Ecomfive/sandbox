// La comprobación en vivo de la clave de Monday (28 dic 2026): con qué usuario se conecta el sistema y cuáles de los tableros registrados ve ese usuario.
// Es lo mismo para todas las personas, así que se guarda un minuto en memoria (`conTtl`); un error no se guarda. Solo lee: no cambia nada en Monday.

import { conTtl } from "@/lib/cache-ttl";
import { CONSULTA_TABLEROS_VISIBLES, CONSULTA_USUARIO, idsVisibles, leerUsuarioMonday, type UsuarioMonday } from "./conexion";
import { consultarMonday } from "./sincronizar";

export interface ConexionMonday {
  usuario: UsuarioMonday | null;
  /** Los tableros (de los pedidos) que Monday entrega a ese usuario; null si no se pudo comprobar. */
  visibles: string[] | null;
  error: string | null;
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : "No se pudo hablar con Monday.");

async function consultar(ids: string): Promise<ConexionMonday> {
  const lista = ids ? ids.split(",") : [];
  let usuario: UsuarioMonday | null = null;
  let visibles: string[] | null = null;
  let error: string | null = null;
  try {
    usuario = leerUsuarioMonday(await consultarMonday(CONSULTA_USUARIO, {}));
  } catch (e) {
    error = mensaje(e);
  }
  if (lista.length) {
    try {
      visibles = [...idsVisibles(await consultarMonday(CONSULTA_TABLEROS_VISIBLES, { ids: lista, limit: 100 }))];
    } catch (e) {
      error ??= mensaje(e);
    }
  }
  return { usuario, visibles, error };
}

/** `ids`: los de los tableros a comprobar, separados por comas y en orden (es la llave de lo guardado). */
export const comprobarConexionMonday = conTtl(60_000, (ids: string) => ids, consultar, { esValido: (r) => !r.error });
