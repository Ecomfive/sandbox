/** El Espacio 1: todo lo que existía antes de los espacios (migración 1200). Su id es fijo. */
export const ESPACIO_1_ID = "00000000-0000-4000-8000-000000000001";

/** Cookie con el espacio que la persona eligió en el selector. Solo la lee el servidor, y NUNCA se cree sin comprobar que la persona es miembro. */
export const ESPACIO_COOKIE = "espacio_actual";

export const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Está encendido el aislamiento por espacio en el servidor? Con `MULTIESPACIO_ACTIVO=1` toda consulta a una tabla con datos propios lleva el espacio de la
 * petición. Apagado (por defecto) la app trabaja solo en el Espacio 1: con la migración 1281 lo hace cumplir la base, y quien es de otro espacio no entra.
 */
export function aislamientoActivo(env: Record<string, string | undefined> = process.env): boolean {
  return env.MULTIESPACIO_ACTIVO === "1";
}

/**
 * ¿Se pueden crear espacios nuevos desde la pantalla? Solo cuando el aislamiento ya pasó las pruebas y se enciende `MULTIESPACIO_CREAR=1`: un espacio nuevo
 * con el aislamiento apagado vería los datos del Espacio 1.
 */
export function creacionActiva(env: Record<string, string | undefined> = process.env): boolean {
  return aislamientoActivo(env) && env.MULTIESPACIO_CREAR === "1";
}
