// Envíos Delivery › Cuentas de repartidores con permiso propio (31 dic 2026, pedido de María José: Yiletsi es Despacho, trabaja directo con los deliverys
// y tiene que crear y corregir sus cuentas sin depender de un administrador). Puro, con prueba.
//
// Quien edita `despacho-ciudad-cuentas` crea cuentas, da una clave nueva, edita el nombre, el correo y el repartidor, y desactiva o reactiva. «Cobro en la app»
// (QR, cuentas y MiPOS) y los mensajes de contacto siguen siendo solo de administradores. Las cuentas de los deliverys solo entran a su panel: nunca al sistema.

export const MODULO_CUENTAS_REPARTIDOR = "despacho-ciudad-cuentas";

/** ¿Puede manejar las cuentas de los deliverys? Un administrador siempre; los demás, con el módulo en edición. */
export function gestionaCuentasRepartidor(u: { modulos: readonly string[]; modulosSoloLectura: readonly string[] }, esAdmin: boolean): boolean {
  return esAdmin || (u.modulos.includes(MODULO_CUENTAS_REPARTIDOR) && !u.modulosSoloLectura.includes(MODULO_CUENTAS_REPARTIDOR));
}
