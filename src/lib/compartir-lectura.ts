// Una misma lectura pesada, para todos los que la piden a la vez (17 dic 2026, pedido de Jhokser: que la velocidad no dependa de cuántas personas estén conectadas). Si diez
// asesoras tienen abierta la misma tienda y cada una pide la lista de chats sin responder, el servidor la calcula UNA vez (consultando iComfly una sola vez) y las diez reciben
// lo mismo: quien llega mientras se calcula espera el mismo cálculo (no empieza otro) y quien llega justo después recibe el resultado reciente. Solo para lo que es igual para todos
// los que comparten la clave: lo de cada persona (permisos, «puede escribir») se agrega fuera. Un error no se guarda. Memoria de cada instancia del servidor; sin base ni red, con prueba.

import { prefijoDelEspacio } from "@/lib/espacios/registro";

interface Entrada<T> {
  en: number;
  valor?: T;
  vuelo?: Promise<T>;
}

const ENTRADAS = new Map<string, Entrada<unknown>>();
/** Para que la memoria no crezca: de las claves más viejas se olvidan las que sobren. */
const MAX_CLAVES = 100;

/**
 * Devuelve el resultado de `calcular` para esa clave: el que está calculándose, el de hace menos de `vigenciaMs` o uno nuevo. Con `fresco` no se usa el guardado (por ejemplo, justo
 * después de que la persona cambió algo y necesita ver el resultado), pero si ya se está calculando uno, se espera ese: no se empieza otro igual.
 */
export async function compartida<T>(claveSuelta: string, vigenciaMs: number, calcular: () => Promise<T>, opciones: { fresco?: boolean; ahora?: () => number } = {}): Promise<T> {
  const ahora = opciones.ahora ?? Date.now;
  const clave = `${await prefijoDelEspacio()}${claveSuelta}`;
  const previa = ENTRADAS.get(clave) as Entrada<T> | undefined;
  if (previa?.vuelo) return previa.vuelo;
  if (previa && previa.valor !== undefined && !opciones.fresco && ahora() - previa.en < vigenciaMs) return previa.valor;
  const entrada: Entrada<T> = { en: ahora() };
  entrada.vuelo = calcular().then(
    (valor) => {
      entrada.valor = valor;
      entrada.en = ahora();
      entrada.vuelo = undefined;
      return valor;
    },
    (e: unknown) => {
      // Un fallo no se guarda ni se comparte con quien llegue después.
      if (ENTRADAS.get(clave) === entrada) ENTRADAS.delete(clave);
      throw e;
    },
  );
  ENTRADAS.set(clave, entrada as Entrada<unknown>);
  if (ENTRADAS.size > MAX_CLAVES) {
    const viejas = [...ENTRADAS].filter(([, v]) => !v.vuelo).sort((a, b) => a[1].en - b[1].en);
    for (const [k] of viejas.slice(0, ENTRADAS.size - MAX_CLAVES)) ENTRADAS.delete(k);
  }
  return entrada.vuelo;
}

/** Olvida lo guardado (las pruebas). */
export function olvidarCompartidas(): void {
  ENTRADAS.clear();
}

/**
 * Lo que se guarda en la base para compartir un resultado entre TODAS las copias del servidor (17 dic 2026): cuándo se calculó y el resultado. Con varias copias funcionando a
 * la vez (lo que pasa cuando hay mucha gente conectada), la memoria de cada una no se comparte; esto sí.
 */
export interface GuardadaEnBase<T> {
  en: number;
  datos: T;
}

/** El resultado guardado si es de hace menos de `vigenciaMs`; null si no hay, está mal formado o ya es viejo (también si «viene del futuro» por un reloj distinto). */
export function vigenteEnBase<T>(valor: unknown, ahora: number, vigenciaMs: number): T | null {
  if (!valor || typeof valor !== "object") return null;
  const v = valor as Partial<GuardadaEnBase<T>>;
  if (typeof v.en !== "number" || !Number.isFinite(v.en) || v.datos === undefined || v.datos === null) return null;
  const edad = ahora - v.en;
  if (edad < 0 || edad >= vigenciaMs) return null;
  return v.datos;
}
