// App de deliverys › modo práctica (31 dic 2026, pedido de María José): hasta el domingo 3 de enero de 2027 los deliverys entran solo a conocerla y siguen
// marcando en Monday. Todo se puede tocar, pero nada se guarda ni cambia Monday. El lunes 4, cuando Despacho empieza en el sistema, se apaga solo. El usuario
// de prueba no está en práctica: sus pedidos son inventados. Puro, con prueba.

import { REPARTIDOR_PRUEBA } from "./etiquetas";
import { diaLargo, nombreRepartidor } from "./panel-repartidor";

/** El primer día en que lo que marcan los deliverys se guarda (Panamá). */
export const APP_REAL_DESDE = "2027-01-04";

export const esCuentaPrueba = (cuenta: { courier: string }): boolean => nombreRepartidor(cuenta.courier) === REPARTIDOR_PRUEBA;

/** Sin lo de la cuenta de prueba: para lo que cuenta dinero o mueve paquetes de verdad (Cobros de tiendas, Reprogramados, paquetes perdidos). */
export const sinPrueba = <T extends { courier?: unknown }>(filas: readonly T[]): T[] => filas.filter((f) => nombreRepartidor(f.courier as string | null) !== REPARTIDOR_PRUEBA);

/**
 * Lo que suma el resumen de Envíos Delivery (31 dic 2026): con todos los repartidores, sin los pedidos de prueba, y cuántos se dejaron fuera; con un
 * repartidor elegido (también el de prueba), todo lo suyo.
 */
export function paraResumen<T extends { courier?: unknown }>(filas: readonly T[], conTodos: boolean): { filas: T[]; dePrueba: number } {
  if (!conTodos) return { filas: [...filas], dePrueba: 0 };
  const reales = sinPrueba(filas);
  return { filas: reales, dePrueba: filas.length - reales.length };
}

export const enPractica = (cuenta: { courier: string }, hoy: string): boolean => hoy < APP_REAL_DESDE && !esCuentaPrueba(cuenta);

export const AVISO_PRACTICA = "Modo práctica: no se guardó nada. Márcalo en Monday, como siempre.";

export const TEXTO_PRACTICA = `Hasta el ${diaLargo(APP_REAL_DESDE).toLowerCase()} nada de lo que toques se guarda ni cambia Monday. Sigue marcando en Monday.`;
